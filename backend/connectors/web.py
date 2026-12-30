"""Read a single public article as plain text, without cookies or subrequests."""

import socket
from ipaddress import IPv6Address, ip_address
from time import monotonic
from urllib.parse import urljoin

import httpx
from fastapi import HTTPException
from lxml import etree, html

MAX_BYTES = 2 * 1024 * 1024


def web_url(value: str) -> httpx.URL:
    try:
        url = httpx.URL(value.strip()).copy_with(fragment=None)
        host = url.host
    except (httpx.InvalidURL, ValueError) as exc:
        raise HTTPException(422, "web_url") from exc
    if (
        url.scheme not in ("https", "http")
        or not host
        or url.userinfo
        or url.port is not None
        or "\\" in value
        or "%" in host
        or len(str(url)) > 2048
    ):
        raise HTTPException(422, "web_url")
    return url.copy_with(raw_path=url.raw_path)


def public_address(url: httpx.URL) -> str:
    records = socket.getaddrinfo(url.raw_host, None, type=socket.SOCK_STREAM)
    addresses = [ip_address(record[4][0]) for record in records]
    if not addresses or any(
        not ip.is_global
        or ip.is_multicast
        or ip.is_reserved
        or (isinstance(ip, IPv6Address) and (ip.is_site_local or ip.ipv4_mapped))
        for ip in addresses
    ):
        raise HTTPException(422, "web_url")
    return str(min(addresses, key=lambda ip: ip.version))


def article(data: bytes, charset: str | None, url: httpx.URL):
    try:
        root = html.document_fromstring(
            data,
            parser=html.HTMLParser(
                encoding=charset or "utf-8", no_network=True, remove_comments=True
            ),
        )
    except (etree.ParserError, LookupError, ValueError) as exc:
        raise HTTPException(422, "web_empty") from exc

    for node in root.xpath(
        "//script|//style|//noscript|//template|//svg|//iframe|//nav|//aside|"
        "//footer|//form|//button|//*[@hidden or @aria-hidden='true']"
    ):
        if node is root:
            raise HTTPException(422, "web_empty")
        node.drop_tree()
    blocks = root.xpath("//article") or root.xpath("//main|//*[@role='main']")
    body = (
        max(blocks, key=lambda node: len(node.text_content())) if blocks else root.body
    )
    if body is None:
        raise HTTPException(422, "web_empty")
    title = (
        root.findtext(".//title", "").strip()
        or body.xpath("string(.//h1)").strip()
        or url.host
    )
    # Keep inline runs together and separate paragraphs, lists and table rows.
    parts = []
    for event, node in etree.iterwalk(body, events=("start", "end")):
        if node is body and event == "end":
            break  # The selected element's tail is outside the article.
        if node.tag in {
            "p",
            "br",
            "li",
            "div",
            "section",
            "tr",
            "pre",
            "blockquote",
            "h1",
            "h2",
            "h3",
            "h4",
            "h5",
            "h6",
            "dt",
            "dd",
        }:
            parts.append("\n")
        elif node.tag in {"th", "td"} and event == "start":
            parts.append(" ")
        value = node.text if event == "start" else node.tail
        if value:
            parts.append(value if node.tag == "pre" else value.replace("\n", " "))
    lines = []
    for line in "".join(parts).splitlines():
        line = " ".join(line.split())
        if line and (not lines or lines[-1] != line):
            lines.append(line)
    text = "\n".join(lines)
    if not text:
        raise HTTPException(422, "web_empty")
    return {"title": " ".join(title.split())[:80], "url": str(url), "text": text}


def preview(value: str):
    deadline = monotonic() + 15
    try:
        for _ in range(5):
            url = web_url(value)
            address = public_address(url)
            if monotonic() > deadline:
                raise HTTPException(504, "web_unavailable")
            # Pin the checked IP for this hop. Keep the original name for both
            # the HTTP Host header and TLS certificate validation. Never reuse
            # credentials, cookies, proxy settings or connections across hops.
            with httpx.Client(trust_env=False) as client, client.stream(
                "GET",
                url.copy_with(host=address),
                headers={
                    "Host": url.netloc.decode("ascii"),
                    "Accept": "text/html, text/plain",
                    "Accept-Encoding": "identity",
                },
                extensions={"sni_hostname": url.raw_host.decode("ascii")},
                timeout=5,
            ) as response:
                if response.has_redirect_location:
                    value = urljoin(str(url), response.headers["location"])
                    if url.scheme == "https" and not value.lower().startswith(
                        "https://"
                    ):
                        raise HTTPException(422, "web_url")
                    continue
                response.raise_for_status()
                mime = (
                    response.headers.get("content-type", "")
                    .split(";")[0]
                    .strip()
                    .lower()
                )
                if mime not in ("text/html", "text/plain", "application/xhtml+xml") or (
                    response.headers.get("content-encoding", "identity").lower()
                    != "identity"
                ):
                    raise HTTPException(422, "web_format")
                data = bytearray()
                for chunk in response.iter_raw():
                    if monotonic() > deadline:
                        raise HTTPException(504, "web_unavailable")
                    if len(data) + len(chunk) > MAX_BYTES:
                        raise HTTPException(422, "web_large")
                    data.extend(chunk)
                if mime == "text/plain":
                    text = data.decode(
                        response.charset_encoding or "utf-8", "replace"
                    ).strip()
                    if not text or "\x00" in text:
                        raise HTTPException(422, "web_empty")
                    return {"title": url.host[:80], "url": str(url), "text": text}
                return article(bytes(data), response.charset_encoding, url)
    except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError, LookupError) as exc:
        raise HTTPException(422, "web_unavailable") from exc
    raise HTTPException(422, "web_unavailable")
