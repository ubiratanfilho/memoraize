import json
import re
from html import unescape
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import httpx
from fastapi import HTTPException

from backend.auth import Member
from backend.connectors import Page

from .connection import MCP, REST, VERSION, credentials, refresh
from .pages import (
    ID_PATTERN,
    link,
    mcp_material,
    mcp_passages,
    notion_emoji,
    page_id,
    parse_tool_result,
    plain,
    rest_search_result,
    search_result,
    title_of,
)


class Notion:
    def __init__(self, user: Member):
        self.user = user
        self.kind, token = credentials(user)
        self.token = token["access_token"]
        self.session = None

    def call(self, method, path, **kwargs):
        headers = {"Authorization": "Bearer " + self.token}
        if self.kind == "mcp":
            base = MCP
            headers.update(
                {
                    "Accept": "application/json, text/event-stream",
                    "MCP-Protocol-Version": "2025-06-18",
                }
            )
            if self.session:
                headers["Mcp-Session-Id"] = self.session
        else:
            base = REST
            headers["Notion-Version"] = VERSION
        try:
            response = httpx.request(
                method, base + path, headers=headers, timeout=22, **kwargs
            )
            if response.status_code == 401:
                self.token = refresh(self.user, self.token)
                headers["Authorization"] = "Bearer " + self.token
                response = httpx.request(
                    method, base + path, headers=headers, timeout=22, **kwargs
                )
            if response.status_code in (401, 403, 404):
                raise HTTPException(403, "notion_access")
            if response.status_code == 429:
                raise HTTPException(429, "notion_limit")
            response.raise_for_status()
            if self.kind != "mcp":
                return response.json()
            if response.headers.get("mcp-session-id"):
                self.session = response.headers["mcp-session-id"]
            if not response.content:
                return {}
            if "text/event-stream" in response.headers.get("content-type", ""):
                lines = [
                    line[5:].strip()
                    for line in response.text.splitlines()
                    if line.startswith("data:")
                ]
                data = next(
                    (
                        json.loads(line)
                        for line in reversed(lines)
                        if line and line.startswith("{")
                    ),
                    {},
                )
            else:
                data = response.json()
            if data.get("error"):
                raise HTTPException(502, "notion_unavailable")
            result = data.get("result", {})
            if result.get("isError"):
                description = str(result).lower()
                if "file_too_large" in description:
                    raise HTTPException(422, "images_large")
                if any(
                    term in description
                    for term in (
                        "object_not_found",
                        "unauthorized",
                        "does not exist",
                        "not have access",
                    )
                ):
                    raise HTTPException(403, "notion_access")
                raise HTTPException(502, "notion_unavailable")
            return result
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(502, "notion_unavailable") from exc

    def tool(self, name, args):
        if name not in (
            "notion-search",
            "notion-fetch",
            "notion-query-data-sources",
            "notion-list-pages",
            "notion-get-file-content",
        ):
            raise ValueError("Only read-only tools may be used")
        if not self.session:
            self.call(
                "POST",
                "/mcp",
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-06-18",
                        "capabilities": {},
                        "clientInfo": {"name": "Memoraize", "version": "0.1.0"},
                    },
                },
            )
            self.call(
                "POST",
                "/mcp",
                json={"jsonrpc": "2.0", "method": "notifications/initialized"},
            )
        result = self.call(
            "POST",
            "/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": name, "arguments": args},
            },
        )
        if name == "notion-get-file-content":
            for part in result.get("content", []):
                if part.get("type") == "image":
                    return "data:" + part["mimeType"] + ";base64," + part["data"]
            raise HTTPException(422, "notion_image")
        return parse_tool_result(result)

    def browse(self, section, cursor):
        if self.kind == "mcp":
            params = {"source": section, "limit": 30}
            if cursor:
                params["cursor"] = cursor
            data = self.tool("notion-list-pages", params)
            if "results" not in data:
                raise HTTPException(502, "notion_unavailable")
            pages = [
                search_result(item)
                for item in data["results"]
                if item.get("type") in ("page", "database")
            ]
            return {"pages": pages, "next_cursor": data.get("nextCursor")}
        params = {"page_size": 30}
        if cursor:
            params["start_cursor"] = cursor
        data = self.call("POST", "/search", json=params)
        return {
            "pages": [
                rest_search_result(item)
                for item in data["results"]
                if item["object"] in ("page", "data_source")
            ],
            "next_cursor": data["next_cursor"],
        }

    def views(self, database):
        data = self.tool("notion-fetch", {"id": database})
        views = []
        for tag, body in re.findall(
            r"<view\s([^>]+)>(.*?)</view>", data.get("text", ""), re.DOTALL
        ):
            url = re.search(r'\burl="view://(' + ID_PATTERN.pattern + r')"', tag)
            if not url:
                continue
            view = UUID(url[1])
            attr = re.search(r'\bname="([^"]*)"', tag)
            name = unescape(attr[1]).strip() if attr else ""
            if not name and body.lstrip().startswith("{"):
                try:
                    name = json.loads(body).get("name") or ""
                except json.JSONDecodeError:
                    pass
            views.append(
                {
                    "id": str(view),
                    "title": name.strip() or "Untitled view",
                    "url": link(database) + "?v=" + view.hex,
                    "kind": "view",
                }
            )
        if not views:
            raise HTTPException(422, "notion_view")
        return {
            "pages": views,
            "next_cursor": None,
            "parent_title": data.get("title"),
        }

    def children(self, parent, cursor):
        if self.kind == "mcp":
            page = self.tool("notion-fetch", {"id": parent})
            _, children, opening_icon = mcp_material(page.get("text", ""), parent)
            return {
                "pages": children,
                "next_cursor": None,
                "parent_emoji": notion_emoji(page.get("icon"))
                or notion_emoji(opening_icon),
            }
        params = {"page_size": 100}
        if cursor:
            params["start_cursor"] = cursor
        data = self.call("GET", f"/blocks/{parent}/children", params=params)
        return {
            "pages": [
                search_result(
                    {
                        "id": item["id"],
                        "title": item[item["type"]]["title"],
                        "type": "page" if item["type"] == "child_page" else "database",
                    }
                )
                for item in data["results"]
                if item["type"] in ("child_page", "child_database")
            ],
            "next_cursor": data["next_cursor"],
        }

    def mcp_view(self, database, view, cursor):
        # Only pass normalized IDs to Notion. Ignore tracking parameters and
        # never issue a request to a host taken from a pasted link.
        args = {
            "mode": "view",
            "view_url": link(database) + "?v=" + view.hex,
            "filter_properties": ["title"],
            "page_size": 50,
        }
        if cursor:
            args["start_cursor"] = cursor
        data = self.tool("notion-query-data-sources", {"data": args})
        # A text-only MCP notice is not an empty view.
        if "results" not in data:
            raise HTTPException(502, "notion_view")
        pages = []
        for row in data["results"]:
            # Notion returns the title under its display name in this database.
            title = next((v for k, v in row.items() if k != "url"), "")
            if title and not isinstance(title, str):
                raise HTTPException(502, "notion_view")
            pages.append(search_result({"url": row["url"], "title": title}))
        return {"pages": pages, "next_cursor": data.get("next_cursor")}

    def rest_view(self, view, cursor):
        # REST view results contain page IDs only. Keep each batch small,
        # retrieve only the title and reuse Notion's cached view query.
        path = f"/views/{view}/queries"
        if cursor:
            query_id, _, start = cursor.partition(":")
            if not ID_PATTERN.fullmatch(query_id) or not start:
                raise HTTPException(422, "notion_url")
            data = self.call(
                "GET",
                path + "/" + query_id,
                params={"start_cursor": start, "page_size": 6},
            )
        else:
            data = self.call("POST", path, json={"page_size": 6})
            query_id = data["id"]
        pages = []
        for ref in data["results"]:
            uid = ref["id"]
            item = self.call(
                "GET", "/pages/" + uid, params={"filter_properties": "title"}
            )
            pages.append(search_result({"id": uid, "title": title_of(item)}))
        next_cursor = query_id + ":" + data["next_cursor"] if data["has_more"] else None
        return {"pages": pages, "next_cursor": next_cursor}

    def search(self, query, cursor, database=False):
        if database and self.kind == "mcp":
            return self.views(page_id(query))
        view = parse_qs(urlsplit(query).query, keep_blank_values=True).get("v")
        if view:
            if not ID_PATTERN.fullmatch(view[0]):
                raise HTTPException(422, "notion_url")
            database = page_id(query)
            view_id = UUID(view[0])
            if self.kind == "mcp":
                return self.mcp_view(database, view_id, cursor)
            return self.rest_view(view_id, cursor)
        if cursor:
            raise HTTPException(422, "notion_url")
        return {"pages": self.find_pages(query), "next_cursor": None}

    def find_pages(self, query):
        match = ID_PATTERN.search(query)
        if self.kind == "mcp":
            args = {
                "query": query,
                "page_size": 40,
                "max_highlight_length": 0,
            }
            if match:
                key = page_id(query)
                args.update(query="", page_url=link(key))
            data = self.tool("notion-search", args)
            rows = [
                search_result(item)
                for item in data.get("results", [])
                if (item.get("id") or item.get("url"))
                and item.get("type", "page") in ("page", "database")
            ]
            if match and all(item["id"] != key for item in rows):
                rows.insert(
                    0,
                    {
                        "id": key,
                        "title": "Linked page",
                        "url": link(key),
                        "kind": "page",
                    },
                )
            return rows
        if not match:
            data = self.call("POST", "/search", json={"query": query, "page_size": 60})
            return [
                rest_search_result(item)
                for item in data["results"]
                if item["object"] in ("page", "data_source")
            ]
        uid = page_id(query)
        try:
            item = self.call("GET", "/pages/" + uid)
            return [
                {"id": uid, "title": title_of(item), "url": link(uid), "kind": "page"}
            ]
        except HTTPException as exc:
            if exc.status_code != 403:
                raise
        try:
            db = self.call("GET", "/databases/" + uid)
            sources = [s["id"] for s in db["data_sources"]]
        except HTTPException as exc:
            if exc.status_code != 403:
                raise
            sources = [uid]
        result = []
        for source in sources[:10]:
            content = self.call(
                "POST", f"/data_sources/{source}/query", json={"page_size": 100}
            )
            for item in content["results"]:
                if item["object"] == "page":
                    result.append(
                        {
                            "id": item["id"],
                            "title": title_of(item),
                            "url": link(item["id"]),
                            "kind": "page",
                        }
                    )
        return result

    def read(self, value: str) -> Page:
        uid = page_id(value)
        if self.kind == "mcp":
            data = self.tool("notion-fetch", {"id": uid})
            text = data.get("text", "")
            kind = data.get("type") or data.get("metadata", {}).get("type")
            if kind in ("database", "data_source") or (
                not kind and "<database " in text[:200]
            ):
                raise HTTPException(422, "notion_pick_pages")
            text, entries, _ = mcp_material(text, uid)
            title = data.get("title") or "Notion"
            return Page(
                title[:180],
                mcp_passages(text, uid),
                link(uid),
                [entry for entry in entries if entry["kind"] == "page"],
            )
        meta = self.call("GET", "/pages/" + uid)
        if meta.get("in_trash") or meta.get("archived"):
            raise HTTPException(403, "notion_access")
        result = []
        subpages = []

        def children(block_id, depth):
            if depth > 6 or len(result) > 500:
                raise HTTPException(422, "source_large")
            cursor = None
            while True:
                params = {"page_size": 100}
                if cursor:
                    params["start_cursor"] = cursor
                data = self.call("GET", f"/blocks/{block_id}/children", params=params)
                for block in data["results"]:
                    kind = block["type"]
                    if kind == "child_page":
                        subpages.append(
                            search_result(
                                {"id": block["id"], "title": block[kind]["title"]}
                            )
                        )
                        continue
                    if kind in (
                        "to_do",
                        "child_database",
                        "link_to_page",
                        "bookmark",
                        "synced_block",
                    ):
                        continue
                    text = plain(block.get(kind, {}).get("rich_text", []))
                    if text:
                        result.append(
                            {
                                "id": block["id"],
                                "text": text,
                                "url": link(uid) + "#" + block["id"].replace("-", ""),
                            }
                        )
                    if block.get("has_children"):
                        children(block["id"], depth + 1)
                if not data.get("has_more"):
                    break
                cursor = data["next_cursor"]

        children(uid, 0)
        return Page(title_of(meta)[:180], result, link(uid), subpages)
