import json
import re
from html import unescape
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import HTTPException

ID_PATTERN = re.compile(
    r"[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}", re.IGNORECASE
)


def page_id(value: str) -> str:
    matches = ID_PATTERN.findall(urlsplit(value.strip()).path)
    if not matches:
        raise HTTPException(422, "notion_url")
    return str(UUID(matches[-1]))


def link(page: str):
    return "https://www.notion.so/" + page.replace("-", "")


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
