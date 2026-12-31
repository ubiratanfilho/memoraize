import base64

from fastapi import HTTPException

from .client import Notion

MAX_IMAGES = 12
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_TOTAL_BYTES = 16 * 1024 * 1024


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
