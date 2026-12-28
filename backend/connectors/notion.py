"""Read-only access to selected Notion material through OAuth or an integration."""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
from dataclasses import dataclass, field
from html import unescape
from time import time
from typing import Literal
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import Field

from backend.auth import DB, Member, User, current_member, decrypt, digest, encrypt
from backend.models import Key, Payload

router = APIRouter(prefix="/api/notion")
REST = "https://api.notion.com/v1"
MCP = "https://mcp.notion.com"
VERSION = "2026-12-01"
MAX_IMAGES = 12
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_TOTAL_BYTES = 16 * 1024 * 1024
ID_PATTERN = re.compile(
    r"[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}", re.IGNORECASE
)


class PageSearch(Payload):
    query: str = Field(min_length=1, max_length=650)
    cursor: str | None = Field(default=None, min_length=1, max_length=2048)
    database: bool = False


def page_id(value: str) -> str:
    matches = ID_PATTERN.findall(urlsplit(value.strip()).path)
    if not matches:
        raise HTTPException(422, "notion_url")
    return str(UUID(matches[-1]))


def link(page: str):
    return "https://www.notion.so/" + page.replace("-", "")


def origin(request: Request) -> str:
    if os.getenv("APP_ORIGIN"):
        return os.environ["APP_ORIGIN"].rstrip("/")
    if os.getenv("VERCEL_PROJECT_PRODUCTION_URL"):
        return "https://" + os.environ["VERCEL_PROJECT_PRODUCTION_URL"]
    return str(request.base_url).rstrip("/")


def request_json(method: str, url: str, **kwargs):
    try:
        response = httpx.request(method, url, timeout=18, **kwargs)
        if response.status_code in (401, 403, 404):
            raise HTTPException(403, "notion_access")
        if response.status_code == 429:
            raise HTTPException(429, "notion_limit")
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "notion_unavailable") from exc


def store_connection(user: Member, kind: str, token: dict):
    if not token.get("access_token"):
        raise HTTPException(502, "notion_unavailable")
    label = token.get("workspace_name") or "Notion"
    with user.db.transaction():
        user.lock()
        user.db.execute(
            """INSERT INTO connections(member,workspace,credentials,kind)
            VALUES (%s,%s,%s,%s) ON CONFLICT(member) DO UPDATE SET
            workspace=excluded.workspace, credentials=excluded.credentials,kind=excluded.kind,
            created_at=now()""",
            (user.id, label, encrypt(token), kind),
        )
        user.db.execute(
            """UPDATE sources SET changed=true WHERE member=%s AND provider='notion'""",
            (user.id,),
        )


@router.post("/connect")
def start(request: Request, user: User):
    callback = origin(request) + "/api/notion/callback"
    state = secrets.token_urlsafe(32)
    meta = {"redirect_uri": callback}
    if os.getenv("NOTION_CLIENT_ID") and os.getenv("NOTION_CLIENT_SECRET"):
        meta["kind"] = "rest"
        url = (
            REST
            + "/oauth/authorize?"
            + urlencode(
                {
                    "client_id": os.environ["NOTION_CLIENT_ID"],
                    "owner": "user",
                    "response_type": "code",
                    "redirect_uri": callback,
                    "state": state,
                }
            )
        )
    else:
        verifier = secrets.token_urlsafe(48)
        challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
            .decode()
            .rstrip("=")
        )
        client = request_json(
            "POST",
            MCP + "/register",
            json={
                "client_name": "Memoraize",
                "redirect_uris": [callback],
                "grant_types": ["authorization_code", "refresh_token"],
                "response_types": ["code"],
                "token_endpoint_auth_method": "none",
            },
        )
        if not client.get("client_id"):
            raise HTTPException(502, "notion_unavailable")
        meta.update(kind="mcp", client_id=client["client_id"], verifier=verifier)
        url = (
            MCP
            + "/authorize?"
            + urlencode(
                {
                    "client_id": client["client_id"],
                    "response_type": "code",
                    "state": state,
                    "redirect_uri": callback,
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                    "resource": MCP + "/mcp",
                    "scope": "default",
                }
            )
        )
    user.db.execute(
        "DELETE FROM oauth_states WHERE member=%s OR expires_at<=now()", (user.id,)
    )
    user.db.execute(
        """INSERT INTO oauth_states(digest,member,verifier,expires_at)
           VALUES (%s,%s,%s,now()+interval '15 minutes')""",
        (digest(state), user.id, encrypt(meta)),
    )
    return {"url": url}


def exchange(kind: str, params: dict):
    if kind == "mcp":
        return request_json(
            "POST", MCP + "/token", data={**params, "resource": MCP + "/mcp"}
        )
    return request_json(
        "POST",
        REST + "/oauth/token",
        auth=(os.environ["NOTION_CLIENT_ID"], os.environ["NOTION_CLIENT_SECRET"]),
        headers={"Notion-Version": VERSION},
        json=params,
    )


@router.get("/callback")
def finish(request: Request, db: DB, state: str = "", code: str = ""):
    failed = "/?notion=error#/sources"
    user = current_member(db, request)
    if not user or not code or not state:
        return RedirectResponse(failed, 303)
    saved = db.execute(
        """DELETE FROM oauth_states WHERE digest=%s AND member=%s
        AND expires_at>now() RETURNING verifier""",
        (digest(state), user.id),
    ).fetchone()
    if not saved:
        return RedirectResponse(failed, 303)
    info = decrypt(saved["verifier"])
    params = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": info["redirect_uri"],
    }
    if info["kind"] == "mcp":
        params.update(client_id=info["client_id"], code_verifier=info["verifier"])
    try:
        token = exchange(info["kind"], params)
        if info["kind"] == "mcp":
            token["client_id"] = info["client_id"]
        store_connection(user, info["kind"], token)
    except HTTPException:
        return RedirectResponse(failed, 303)
    return RedirectResponse("/?notion=ok#/sources", 303)


@router.put("/token")
def connect_token(body: Key, user: User):
    token = body.value.strip()
    if not token.isascii() or not token or any(ch.isspace() for ch in token):
        raise HTTPException(422, "notion_access")
    bot = request_json(
        "GET",
        REST + "/users/me",
        headers={
            "Authorization": "Bearer " + token,
            "Notion-Version": VERSION,
        },
    )
    store_connection(
        user,
        "internal",
        {
            "access_token": token,
            "workspace_name": (bot.get("bot") or {}).get("workspace_name"),
        },
    )
    return {"ok": True}


@router.delete("/connection")
def disconnect(user: User):
    with user.db.transaction():
        user.lock()
        user.db.execute("DELETE FROM connections WHERE member=%s", (user.id,))
        user.db.execute("DELETE FROM oauth_states WHERE member=%s", (user.id,))
        user.db.execute(
            """UPDATE sources SET status='revoked',changed=false
            WHERE member=%s AND provider='notion'""",
            (user.id,),
        )
    return {"ok": True}


def credentials(user):
    saved = user.db.execute(
        "SELECT credentials,kind FROM connections WHERE member=%s", (user.id,)
    ).fetchone()
    if not saved:
        raise HTTPException(409, "notion_disconnected")
    return saved["kind"], decrypt(saved["credentials"])


def refresh(user: Member, previous: str):
    with user.db.transaction():
        user.lock()
        kind, token = credentials(user)
        if token["access_token"] != previous:
            return token["access_token"]
        if not token.get("refresh_token"):
            raise HTTPException(403, "notion_access")
        params = {
            "grant_type": "refresh_token",
            "refresh_token": token["refresh_token"],
        }
        if kind == "mcp":
            params["client_id"] = token["client_id"]
        new = exchange(kind, params)
        if not new.get("access_token"):
            raise HTTPException(403, "notion_access")
        token.update(new)
        user.db.execute(
            "UPDATE connections SET credentials=%s WHERE member=%s",
            (encrypt(token), user.id),
        )
        return new["access_token"]


@dataclass
class Page:
    title: str
    passages: list[dict]
    url: str
    children: list[dict] = field(default_factory=list)


def plain(rich_text):
    return "".join(part.get("plain_text", "") for part in rich_text).strip()


def title_of(obj):
    for value in obj.get("properties", {}).values():
        if value.get("type") == "title":
            return plain(value["title"]) or "Untitled"
    return plain(obj.get("title", [])) or "Untitled"


def notion_emoji(icon):
    if isinstance(icon, dict):
        icon = icon.get("emoji")
    if isinstance(icon, str) and len(icon) <= 32 and not icon.isascii():
        return icon


def search_result(item):
    uid = page_id(item.get("id") or item.get("url", ""))
    result = {
        "id": uid,
        "title": item.get("title") or "Untitled",
        "url": link(uid),
        "kind": item.get("type", "page"),
    }
    if emoji := notion_emoji(item.get("icon")):
        result["emoji"] = emoji
    return result


def outside_code(lines):
    """Mask fenced examples without moving the offsets used to remove child links."""
    fence = None
    for line in lines:
        delimiter = re.match(r"^(`{3,}|~{3,})", line)
        if delimiter:
            if not fence:
                fence = delimiter[1]
            elif delimiter[1].startswith(fence):
                fence = None
        yield " " * len(line) if fence or delimiter else line


def mcp_material(text, parent):
    content = re.search(r"<content(?:\s[^>]*)?>(.*?)</content>", text, re.DOTALL)
    lines = [line.strip() for line in (content[1] if content else text).splitlines()]
    body = "\n".join(lines)
    pages = {}
    parts = []
    last = 0
    for child in re.finditer(
        r"^<(page|database)\s([^>\n]+)>([^<]*)</\1>$",
        "\n".join(outside_code(lines)),
        re.MULTILINE,
    ):
        kind, attributes, title = child.groups()
        url = re.search(r'\burl="([^"]+)"', attributes)
        if not url or not ID_PATTERN.search(urlsplit(url[1]).path):
            continue
        icon = re.search(r'\bicon="([^"]+)"', attributes)
        node = search_result(
            {
                "url": url[1],
                "title": unescape(title).strip(),
                "type": kind,
                "icon": unescape(icon[1]) if icon else None,
            }
        )
        if node["id"] != parent:
            pages[node["id"]] = node
        parts.append(body[last : child.start()])
        last = child.end()
    parts.append(body[last:])
    opening = re.search(
        r'<page\s[^>]*\bicon="([^"]+)"[^>]*>',
        text[: content.start()] if content else "",
    )
    return (
        "".join(parts),
        list(pages.values()),
        unescape(opening[1]) if opening else None,
    )


def display_excerpt(reference: str | None, text: str | None) -> str | None:
    # Stored passages and excerpts must match exactly for revisions and citations.
    if text and reference and reference.startswith("img"):
        return text.replace("Imagem ", "Image ", 1)
    return text


def mcp_passages(text, uid):
    """Keep image locations next to the text without storing files or signed URLs."""
    passages = []
    lines = 0
    images = set()
    material = [line.strip() for line in text.splitlines()]
    for line, exposed in zip(material, outside_code(material)):
        if exposed.startswith(("<image ", "![")):
            tag = re.fullmatch(
                r'<image\s[^>]*?\bsource="([^"]+)"[^>]*?(?:/>|>(.*?)</image>)',
                line,
            )
            markdown = re.fullmatch(r"!\[([^\]]*)\]\((.+)\)", line)
            if tag or markdown:
                ref, caption = (
                    (tag[1], tag[2] or "") if tag else (markdown[2], markdown[1])
                )
                ref = unescape(ref)
                # Only the read-only MCP file tool resolves references. Exclude
                # external images, page icons, cover art and repeated blocks.
                match = re.fullmatch(
                    rf"notion-file-block://({ID_PATTERN.pattern})/{ID_PATTERN.pattern}(?:\?[^\s<>]*)?",
                    ref,
                    re.IGNORECASE,
                )
                if match and ref not in images:
                    images.add(ref)
                    number = len(images)
                    passages.append(
                        {
                            "id": f"img{number}",
                            "text": f"Imagem {number}"
                            + (" · " + unescape(caption) if caption else ""),
                            "image": ref,
                            "url": link(uid) + "#" + UUID(match[1]).hex,
                        }
                    )
                continue
        if line and not re.match(r"^(?:<[^>]+>|- \[[ xX]\]|https?://)", line):
            lines += 1
            passages.append({"id": f"p{lines}", "text": line})
    if all(re.match(r"^(?:#{1,6}\s|[-*_]{3,}$)", p["text"]) for p in passages):
        return []
    return passages


def rest_search_result(item):
    return search_result(
        {
            "id": item["id"],
            "type": item["object"],
            "title": title_of(item),
            "icon": item.get("icon"),
        }
    )


def parse_tool_result(value):
    if "structuredContent" in value:
        return value["structuredContent"]
    chunks = [
        c.get("text", "") for c in value.get("content", []) if c.get("type") == "text"
    ]
    text = "\n".join(chunks)
    try:
        obj = json.loads(text)
        return obj if isinstance(obj, dict) else {"results": obj}
    except ValueError:
        return {"text": text}


def image_size(url: str) -> int:
    # Only forward bounded inline images whose bytes match the declared format.
    header, _, data = url.partition(",")
    signatures = {
        "data:image/png;base64": b"\x89PNG\r\n\x1a\n",
        "data:image/jpeg;base64": b"\xff\xd8\xff",
        "data:image/webp;base64": b"RIFF",
    }
    signature = signatures.get(header)
    if not signature or len(data) > 4 * ((MAX_IMAGE_BYTES + 2) // 3):
        raise ValueError("Unsupported image or file larger than 5 MiB")
    raw = base64.b64decode(data, validate=True)
    if (
        not raw.startswith(signature)
        or len(raw) > MAX_IMAGE_BYTES
        or (signature == b"RIFF" and raw[8:12] != b"WEBP")
    ):
        raise ValueError("Invalid image")
    return len(raw)


def load_images(user, source):
    blocks = [p for p in source["passages"] if "image" in p]
    if not blocks or source["provider"] != "notion":
        return {}
    if len(blocks) > MAX_IMAGES:
        raise HTTPException(422, "images_large")
    notion = Notion(user)
    if notion.kind != "mcp":
        raise HTTPException(409, "source_changed")
    images = {}
    total = 0
    for block in blocks:
        try:
            url = notion.tool("notion-get-file-content", {"file": block["image"]})
            total += image_size(url)
        except ValueError as exc:
            raise HTTPException(422, "notion_image") from exc
        if total > MAX_TOTAL_BYTES:
            raise HTTPException(422, "images_large")
        images[block["id"]] = url
    return images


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


def text_passages(text: str):
    return [
        {"id": f"p{number}", "text": line.strip()}
        for number, line in enumerate(text.splitlines(), 1)
        if line.strip()
    ]


@router.post("/search")
def search(body: PageSearch, user: User):
    query = body.query.strip()
    if not query:
        raise HTTPException(422, "invalid_fields")
    return Notion(user).search(query, body.cursor, body.database)


@router.get("/browse")
def browse(
    user: User,
    section: Literal["recent", "favorites", "private", "shared"] = "private",
    cursor: str | None = Query(default=None, min_length=1, max_length=2048),
):
    return Notion(user).browse(section, cursor)


@router.get("/children/{parent}")
def children(
    parent: UUID,
    user: User,
    cursor: str | None = Query(default=None, min_length=1, max_length=2048),
):
    return Notion(user).children(str(parent), cursor)


@router.post("/webhook/setup")
def begin_webhook(request: Request, user: User):
    if os.getenv("NOTION_WEBHOOK_SECRET"):
        return {"configured": True}
    with user.db.transaction():
        user.lock()
        kind, token = credentials(user)
        if kind == "mcp":
            raise HTTPException(409, "webhook_disabled")
        nonce = secrets.token_urlsafe(32)
        token["verification"] = {"digest": digest(nonce), "expires": time() + 900}
        user.db.execute(
            "UPDATE connections SET credentials=%s WHERE member=%s",
            (encrypt(token), user.id),
        )
    return {"url": origin(request) + "/api/notion/webhook?setup=" + nonce}


@router.post("/webhook/verify")
def take_webhook_code(user: User):
    with user.db.transaction():
        user.lock()
        _, token = credentials(user)
        pending = token.pop("verification", None)
        if not pending or pending["expires"] < time() or "value" not in pending:
            raise HTTPException(409, "webhook_waiting")
        token["webhook_secret"] = pending["value"]
        user.db.execute(
            "UPDATE connections SET credentials=%s WHERE member=%s",
            (encrypt(token), user.id),
        )
    return {"code": pending["value"]}


def receive_verification(db, setup, code):
    # This installation has one account. Only its active, short-lived setup
    # link may accept a challenge. A challenge cannot authorize a page event.
    with db.transaction():
        row = db.execute(
            "SELECT credentials FROM connections WHERE member=1 FOR UPDATE"
        ).fetchone()
        if not row:
            raise HTTPException(404, "webhook_disabled")
        token = decrypt(row["credentials"])
        pending = token.get("verification")
        if (
            not pending
            or pending["expires"] < time()
            or "value" in pending
            or not hmac.compare_digest(pending["digest"], digest(setup))
            or not isinstance(code, str)
            or not 1 <= len(code) <= 512
        ):
            raise HTTPException(403, "invalid_signature")
        pending["value"] = code
        db.execute(
            "UPDATE connections SET credentials=%s WHERE member=1", (encrypt(token),)
        )


@router.post("/webhook")
async def webhook(request: Request, db: DB, setup: str = ""):
    raw = await request.body()
    if setup and not request.headers.get("X-Notion-Signature"):
        try:
            data = json.loads(raw)
        except ValueError as exc:
            raise HTTPException(400, "invalid_request") from exc
        if not isinstance(data, dict) or set(data) != {"verification_token"}:
            raise HTTPException(403, "invalid_signature")
        receive_verification(db, setup, data["verification_token"])
        return {"ok": True}
    secret = os.getenv("NOTION_WEBHOOK_SECRET")
    if not secret:
        row = db.execute(
            "SELECT credentials FROM connections WHERE member=1"
        ).fetchone()
        if row:
            secret = decrypt(row["credentials"]).get("webhook_secret")
    if not secret:
        raise HTTPException(404, "webhook_disabled")
    expected = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, request.headers.get("X-Notion-Signature", "")):
        raise HTTPException(403, "invalid_signature")
    payload = json.loads(raw)
    entity = payload.get("entity", {})
    if entity.get("type") == "page":
        db.execute(
            """UPDATE sources SET changed=true WHERE external_id=%s AND provider='notion' AND status<>'revoked'""",
            (page_id(entity["id"]),),
        )
    return {"ok": True}
