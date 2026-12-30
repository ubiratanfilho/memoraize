import socket

import httpx
import pytest
from test_sources import confirmation, inbox, resolve
from test_study import get_attempt, rate, reveal

from backend import ai
from backend.connectors import web

PREVIEW = "/api/sources/web/preview"


@pytest.fixture
def public_site(monkeypatch):
    requests = []
    replies = []

    def resolve_host(host, port, type):
        ip = "10.0.0.7" if host == b"internal.example" else "93.184.216.34"
        return [(socket.AF_INET, type, 6, "", (ip, 0))]

    def send(self, request):
        requests.append(request)
        status, headers, body = replies.pop(0)
        return httpx.Response(status, headers=headers, stream=httpx.ByteStream(body))

    monkeypatch.setattr(socket, "getaddrinfo", resolve_host)
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", send)
    return requests, replies


def test_preview_is_private_and_does_not_import(logged, public_site):
    requests, replies = public_site
    replies.extend(
        [
            (301, {"location": "/a", "set-cookie": "test=1"}, b""),
            (302, {"location": "https://docs.example/guide#top"}, b""),
            (
                200,
                {"content-type": "text/html; charset=utf-8"},
                """<html><title>Guia</title><nav>Ignore this</nav>
                <article><h1>Estatística</h1><p>One <b>sample</b> &amp; two groups.</p>
                <script>ignore()</script><aside>Ads</aside><p hidden>Hidden</p>
                <a href="/private">Learn more</a><img src="/image"></article>
                <footer>Subscribe</footer></html>""".encode(),
            ),
        ]
    )
    preview = logged.post(PREVIEW, json={"url": "https://public.example"}).json()
    assert preview == {
        "title": "Guia",
        "text": "Estatística\nOne sample & two groups.\nLearn more",
        "url": "https://docs.example/guide",
    }
    assert [r.url.path for r in requests] == ["/", "/a", "/guide"]
    assert [r.headers["host"] for r in requests] == [
        "public.example",
        "public.example",
        "docs.example",
    ]
    for request in requests:
        assert request.url.host == "93.184.216.34"
        assert request.extensions["sni_hostname"] == request.headers["host"]
        assert (
            "cookie" not in request.headers and "authorization" not in request.headers
        )
    assert not logged.get("/api/sources").json()["sources"]


def test_article_uses_its_own_heading_and_excludes_text_outside_it():
    url = httpx.URL("https://docs.example/lesson")
    article = web.article(
        b"<h1>Site</h1><article><h1><em>Model</em> selection</h1>"
        b"<p>Compare holdout scores.</p></article>Sign up!",
        None,
        url,
    )
    assert article["title"] == "Model selection"
    assert article["text"] == "Model selection\nCompare holdout scores."


def test_web_requires_login(client, public_site):
    requests, _ = public_site
    assert (
        client.post(PREVIEW, json={"url": "https://public.example"}).status_code == 401
    )
    assert not requests


def test_web_refuses_private_network_redirect_and_unsupported_urls(logged, public_site):
    requests, replies = public_site
    for target in [
        "file:///local",
        "http://user:pass@docs.example",
        "https://docs.example:8081/",
        "https://internal.example",
        "https://xn--.example",
        "https://example.org\\@docs.example",
    ]:
        assert logged.post(PREVIEW, json={"url": target}).json()["detail"] == "web_url"
    assert not requests
    replies.append((302, {"location": "https://internal.example"}, b""))
    assert logged.post(PREVIEW, json={"url": "https://public.example"}).json() == {
        "detail": "web_url"
    }
    assert len(requests) == 1


@pytest.mark.parametrize(
    "ip",
    [
        "127.0.0.1",
        "169.254.169.254",
        "192.168.0.1",
        "100.64.0.1",
        "224.0.0.1",
        "::1",
        "fc00::1",
        "fe80::1",
        "fec0::1",
        "ff02::1",
        "::ffff:127.0.0.1",
        "64:ff9b::a01:1",
    ],
)
def test_mixed_dns_results_never_connect(ip, monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *a, **k: [
            (socket.AF_INET, 1, 6, "", ("93.184.216.34", 0)),
            (socket.AF_INET6 if ":" in ip else socket.AF_INET, 1, 6, "", (ip, 0)),
        ],
    )
    with pytest.raises(web.HTTPException) as error:
        web.public_address(httpx.URL("https://docs.example"))
    assert error.value.detail == "web_url"


def test_web_bounds_and_recovery(logged, public_site):
    requests, replies = public_site
    url = {"url": "https://public.example"}
    for headers, body, error in [
        ({"content-type": "application/pdf"}, b"PDF", "web_format"),
        ({"content-type": "text/html", "content-encoding": "gzip"}, b"", "web_format"),
        ({"content-type": "text/html"}, b"<script>only()</script>", "web_empty"),
        ({"content-type": "text/html"}, b"<html hidden>hidden</html>", "web_empty"),
        ({"content-type": "text/html"}, b"x" * (web.MAX_BYTES + 1), "web_large"),
    ]:
        replies.append((200, headers, body))
        assert logged.post(PREVIEW, json=url).json() == {"detail": error}
    replies.extend([(302, {"location": "/"}, b"")] * 5)
    assert logged.post(PREVIEW, json=url).json() == {"detail": "web_unavailable"}
    replies.append((200, {"content-type": "text/plain"}, "Notas de São Paulo".encode()))
    assert logged.post(PREVIEW, json=url).json()["text"] == "Notas de São Paulo"
    assert len(requests) == 11


@pytest.mark.parametrize(
    ("provider", "key"),
    [("web", "https://docs.example/guide"), ("obsidian", "Vault/Stats/Guide.md")],
)
def test_reimport_retains_approved_cards_and_invalidates_only_stale_drafts(
    logged, provider, key
):
    deck = logged.post("/api/decks", json={"title": "Research", "color": "sky"}).json()
    body = {
        "provider": provider,
        "external_id": key,
        "deck_id": deck["id"],
        "title": "Guide",
        "text": "Population :: All individuals\nSample :: A subset",
    }
    added = logged.post("/api/sources", json=body).json()
    assert added["added"] and not inbox(logged)
    source_id = added["id"]
    path = f"/api/sources/{source_id}"
    assert logged.post(path + "/generate?method=manual").json() == {"added": 2}
    original = confirmation(logged, source_id)
    assert not logged.post("/api/sources", json=body).json()["changed"]
    assert len(inbox(logged)) == 2
    resolve(logged, inbox(logged)[:1])
    pending = inbox(logged)[0]
    attempt = get_attempt(logged, deck["id"])["attempt"]
    reveal(logged, attempt)
    assert rate(logged, attempt).is_success
    card = logged.get("/api/cards?search=Sample").json()[0]
    assert card["source_url"] == (key if provider == "web" else None)
    reviews = f"/api/cards/{card['id']}/reviews"
    history = logged.get(reviews).json()
    assert len(history) == 1 and card["last_rating"] == 3
    revised = {**body, "text": "Sample :: Selected observations", "deck_id": 2}
    assert logged.post("/api/sources", json=revised).status_code == 409
    revised["previous_revision"] = original["revision"]
    result = logged.post("/api/sources", json=revised).json()
    assert result == {"id": source_id, "added": False, "changed": True}
    assert not inbox(logged)
    assert logged.post(path + "/generate", json=original).status_code == 409
    assert (
        logged.post(
            "/api/proposals/resolve", json={"ids": [pending["id"]], "accept": True}
        ).status_code
        == 409
    )
    assert logged.get("/api/cards?search=Sample").json()[0] == card
    assert logged.get(reviews).json() == history
    stale = {**body, "previous_revision": original["revision"]}
    assert logged.post("/api/sources", json=stale).status_code == 409
    sources = logged.get("/api/sources").json()["sources"]
    assert len(sources) == 1 and sources[0]["deck_id"] == deck["id"]
    assert sources[0]["path"] == (key if provider == "obsidian" else None)
    assert sources[0]["status"] == "pending"


def test_web_title_edit_keeps_pending_suggestions(logged):
    body = {
        "provider": "web",
        "external_id": "https://docs.example/guide#intro",
        "deck_id": 1,
        "title": "Guide",
        "text": "Term :: Meaning",
    }
    source_id = logged.post("/api/sources", json=body).json()["id"]
    assert logged.post(f"/api/sources/{source_id}/generate?method=manual").is_success
    proposal = inbox(logged)[0]
    assert proposal["url"] == "https://docs.example/guide"
    body["title"] = "Updated title"
    body["previous_revision"] = confirmation(logged, source_id)["revision"]
    assert logged.post("/api/sources", json=body).json()["changed"]
    assert inbox(logged) == [{**proposal, "title": body["title"]}]


def test_pdf_uses_page_numbers_and_keeps_original_excerpts(logged):
    deck = logged.post("/api/decks", json={"title": "Reading", "color": "sky"}).json()
    body = {
        "provider": "pdf",
        "deck_id": deck["id"],
        "title": "Workbook",
        "pages": [
            {"number": 3, "text": "Setup"},
            {"number": 7, "text": "Term :: Meaning"},
        ],
    }
    source = logged.post("/api/sources", json=body).json()
    assert source["added"] and not inbox(logged)
    repeated = logged.post("/api/sources", json={**body, "title": "Renamed"}).json()
    assert repeated["id"] == source["id"] and not repeated["added"]
    path = f"/api/sources/{source['id']}"
    assert logged.post(path + "/generate?method=manual").json() == {"added": 1}
    excerpt = "Page 7 · Term :: Meaning"
    assert inbox(logged)[0]["excerpt"] == excerpt
    resolve(logged, inbox(logged))
    assert logged.get(path + "/passages").json() == [
        {"text": "Page 3 · Setup", "cards": [], "suggestions": []},
        {"text": excerpt, "cards": ["Term"], "suggestions": []},
    ]
    card = logged.get(f"/api/cards?deck_id={deck['id']}").json()[0]
    assert card["excerpt"] == excerpt and card["source_url"] is None
    attempt = get_attempt(logged, deck["id"])["attempt"]
    assert reveal(logged, attempt)["excerpt"] == excerpt
    assert rate(logged, attempt).is_success


def test_confirmed_generation_only_receives_selected_pdf_text(logged, monkeypatch):
    calls = []

    def draft_cards(user, data, images, timeout):
        calls.append((data["passages"], images))
        return ai.Batch(
            decisions=[
                ai.Decision(
                    action="create",
                    target=None,
                    source="pdf:9:1",
                    reason="Reading",
                    draft=ai.Generated(
                        question="What is the unit?",
                        answer="Seconds",
                        criteria=[],
                        illustration=None,
                    ),
                )
            ]
        )

    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")
    monkeypatch.setattr(ai, "draft_cards", draft_cards)
    source = logged.post(
        "/api/sources",
        json={
            "provider": "pdf",
            "deck_id": 1,
            "title": "Experiment",
            "pages": [{"number": 9, "text": "Time in seconds"}],
        },
    ).json()
    path = f"/api/sources/{source['id']}/generate"
    assert logged.post(path).status_code == 409
    assert not calls
    assert logged.post(path, json=confirmation(logged, source["id"])).json() == {
        "added": 1
    }
    assert calls == [([{"id": "pdf:9:1", "text": "Time in seconds"}], {})]
    assert inbox(logged)[0]["excerpt"] == "Page 9 · Time in seconds"


def test_invalid_imports_never_write(logged):
    page = {"number": 1, "text": "Math"}
    for payload in [
        {"provider": "pdf", "pages": [page, page]},
        {"provider": "pdf", "pages": [{**page, "number": n} for n in range(1, 102)]},
        {"provider": "pdf", "pages": [{**page, "number": 0}]},
        {"provider": "pdf", "pages": [{**page, "text": "\n"}]},
        {"provider": "pdf", "pages": [{**page, "text": "a\n" * 601}]},
        {"provider": "pdf", "pages": [page, {"number": 2, "text": "b" * 60000}]},
        {"provider": "obsidian", "external_id": "../vault.md", "text": "no"},
        {"provider": "obsidian", "external_id": ".obsidian/test.md", "text": "no"},
        {"provider": "obsidian", "external_id": "Vault/.trash/Test.md", "text": "no"},
        {"provider": "web", "external_id": "javascript:alert(1)", "text": "no"},
        {"provider": "text", "text": "a\x00b"},
    ]:
        result = logged.post(
            "/api/sources", json={"deck_id": 1, "title": "Test", **payload}
        )
        assert result.status_code == 422, result.text
    assert not logged.get("/api/sources").json()["sources"]
