import hashlib
import hmac
import json
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
from test_study import get_attempt, rate, reveal

from backend import ai
from backend.connectors import Page
from backend.connectors.notion import connection, pages
from backend.connectors.notion.client import Notion
from backend.db import transaction


def create_source(client, text):
    response = client.post(
        "/api/sources",
        json={"deck_id": 1, "title": "Example", "text": text, "provider": "text"},
    )
    assert response.is_success, response.text
    return response.json()["id"]


def confirmation(client, source_id, images=False):
    sources = client.get("/api/sources").json()["sources"]
    page = next(row for row in sources if row["id"] == source_id)
    return {
        "revision": page["revision"],
        "previous_generation": page["generation_id"],
        "include_images": images,
    }


def completed(**output):
    return {
        "status": "completed",
        "output": [
            {
                "type": "message",
                "content": [
                    {
                        "type": "output_text",
                        "text": json.dumps(output),
                    }
                ],
            }
        ],
    }


def inbox(client):
    return client.get("/api/sources").json()["proposals"]


def resolve(client, proposals, accept=True, edit=None):
    response = client.post(
        "/api/proposals/resolve",
        json={"ids": [p["id"] for p in proposals], "accept": accept, "edit": edit},
    )
    assert response.is_success, response.text


def test_text_edit_replay_batch_and_detach(logged):
    source = create_source(logged, "Q1 :: A1\n- Q2 :: A2\nQ1 :: A1\nQ3 :: A3")
    path = f"/api/sources/{source}"
    assert logged.post(path + "/generate").json()["detail"] == "generation_confirmation"
    assert logged.post(path + "/generate?method=manual").json() == {"added": 3}
    assert logged.post(path + "/generate?method=manual").json() == {"added": 0}
    proposals = inbox(logged)
    assert len(proposals) == 3
    assert {p["reason"] for p in proposals} == {"Imported from text"}
    assert logged.get("/api/cards").json()[0]["total"] == 12
    resolve(
        logged, proposals[:1], edit={"question": "Q3 modified", "answer": "Correct"}
    )
    resolve(logged, proposals[1:])
    cards = logged.get("/api/cards?search=Q3").json()
    assert cards[0]["answer"] == "Correct"
    assert cards[0]["excerpt"] == "Q3 :: A3"
    assert logged.delete(path).is_success
    assert not logged.get("/api/cards?search=Q3").json()[0]["source_title"]
    assert logged.get("/api/cards").json()[0]["total"] == 15
    source = create_source(logged, "Q1 :: A1")
    assert logged.post(f"/api/sources/{source}/generate?method=manual").json() == {
        "added": 0
    }


def test_review_deletion_keeps_the_source_and_unrelated_suggestions(logged):
    existing = [card["id"] for card in logged.get("/api/cards").json()]
    source = create_source(logged, "Question :: One\nEdit :: Two\nOther :: Three")
    path = f"/api/sources/{source}"
    assert logged.post(path + "/generate?method=manual").is_success
    drafts = {p["question"]: p for p in inbox(logged)}
    resolve(logged, [drafts["Question"]])
    card = logged.post("/api/review/next", json={"skip": existing}).json()
    reveal(logged, card["attempt"])
    with transaction() as db:
        db.execute(
            """UPDATE proposals SET action='revise',target=%s,target_version=%s
            WHERE id=%s""",
            (card["id"], card["version"], drafts["Edit"]["id"]),
        )
    assert logged.delete(f"/api/review/{card['attempt']}/card").is_success
    (remaining,) = logged.get("/api/sources").json()["sources"]
    assert remaining["id"] == source and remaining["cards"] == 0
    assert inbox(logged) == [drafts["Other"]]
    passages = logged.get(path + "/passages").json()
    assert passages[0]["text"] == "Question :: One" and not passages[0]["cards"]


def test_notion_refresh_proposal_during_review_and_revocation(logged, monkeypatch):
    uid = str(uuid4())
    monkeypatch.setattr(
        connection,
        "request_json",
        lambda *args, **kwargs: {"bot": {"workspace_name": "Lab"}},
    )
    assert logged.put("/api/notion/token", json={"value": "fictional"}).is_success
    current = ["First"]

    def read(self, key):
        assert key == uid
        return Page("Lesson", [{"id": "p1", "text": current[0]}], pages.link(uid))

    monkeypatch.setattr(Notion, "read", read)
    deck = logged.post("/api/decks", json={"title": "Lecture", "color": "sky"}).json()[
        "id"
    ]
    src = logged.post(
        "/api/sources",
        json={
            "deck_id": deck,
            "provider": "notion",
            "external_id": uid,
            "title": "Lesson",
        },
    ).json()["id"]
    path = f"/api/sources/{src}"

    def draft_cards(user, data, images, timeout):
        own = [c for c in data["cards"] if c["editable"]]
        return ai.Batch(
            decisions=[
                ai.Decision(
                    action={"First": "create", "Second": "revise", "Third": "flag"}[
                        current[0]
                    ],
                    target=own[0]["id"] if own else None,
                    source="p1",
                    reason="Changed",
                    draft=ai.Generated(
                        question="Question?",
                        answer=current[0],
                        criteria=[],
                        illustration=None,
                    ),
                )
            ]
        )

    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")
    monkeypatch.setattr(ai, "draft_cards", draft_cards)
    assert logged.post(path + "/generate", json=confirmation(logged, src)).json() == {
        "added": 1
    }
    resolve(logged, inbox(logged))
    assert logged.post(path + "/sync").json() == {"changed": False}
    assert logged.post(path + "/generate").json() == {"added": 0}
    current[0] = "Second"
    assert logged.post(path + "/sync").json() == {"changed": True}
    assert logged.post(path + "/generate", json=confirmation(logged, src)).json() == {
        "added": 1
    }
    attempt = get_attempt(logged, deck)
    reveal(logged, attempt["attempt"])
    assert rate(logged, attempt["attempt"]).is_success
    resolve(logged, inbox(logged))
    card = logged.get(f"/api/cards?deck_id={deck}").json()[0]
    assert card["answer"] == "Second" and card["id"] == attempt["id"] and card["due_at"]
    current[0] = "Third"
    assert logged.post(path + "/sync").json() == {"changed": True}
    assert logged.post(path + "/generate", json=confirmation(logged, src)).json() == {
        "added": 1
    }
    assert logged.get(f"/api/cards?deck_id={deck}").json()[0]["status"] == "conflict"
    resolve(logged, inbox(logged))
    assert get_attempt(logged, deck)["id"] != card["id"]
    assert logged.delete("/api/notion/connection").is_success
    assert get_attempt(logged, deck) is None
    assert logged.post(path + "/generate").status_code == 403
    assert logged.get("/api/home").json()["decks"][-1]["fresh"] == 0
    assert logged.delete(path + "?keep=true").is_success
    assert get_attempt(logged, deck)["id"] != card["id"]


def test_notions_oauth_state_and_webhook(logged, monkeypatch):
    for key in ("NOTION_CLIENT_ID", "NOTION_CLIENT_SECRET"):
        monkeypatch.delenv(key, raising=False)

    def request_json(method, url, **kwargs):
        if url.endswith("/register"):
            assert kwargs["json"]["redirect_uris"] == [
                "http://testserver/api/notion/callback"
            ]
            return {"client_id": "test-client"}
        assert url.endswith("/token")
        assert len(kwargs["data"]["code_verifier"]) > 40
        return {"access_token": "synthetic-mcp"}

    monkeypatch.setattr(connection, "request_json", request_json)
    result = logged.post("/api/notion/connect").json()
    params = parse_qs(urlsplit(result["url"]).query)
    assert params["code_challenge_method"] == ["S256"]
    callback = "/api/notion/callback?code=synthetic&state=" + params["state"][0]
    assert (
        "notion=ok" in logged.get(callback, follow_redirects=False).headers["location"]
    )
    assert (
        "notion=error"
        in logged.get(callback, follow_redirects=False).headers["location"]
    )
    assert logged.get("/api/sources").json()["connection"]["kind"] == "mcp"
    monkeypatch.setenv("NOTION_WEBHOOK_SECRET", "local-hook")
    event = json.dumps({"entity": {"id": str(uuid4()), "type": "page"}}).encode()
    signature = "sha256=" + hmac.new(b"local-hook", event, hashlib.sha256).hexdigest()
    assert logged.post("/api/notion/webhook", content=event).status_code == 403
    for _ in range(2):
        assert logged.post(
            "/api/notion/webhook",
            headers={"X-Notion-Signature": signature},
            content=event,
        ).is_success
    assert logged.get("/api/cron").status_code == 401
    assert logged.get(
        "/api/cron", headers={"Authorization": "Bearer local-test-cron"}
    ).json() == {"synced": 0}


def test_key_handling_and_ai_contract(logged, monkeypatch):
    monkeypatch.delenv("OPENAI_TEXT_MODEL", raising=False)
    key = "sk-this-is-only-a-synthetic-test"
    result = logged.put("/api/settings/openai", json={"value": key})
    assert result.json()["has_key"] and key not in result.text
    with transaction() as db:
        assert (
            key
            not in db.execute("SELECT provider_key FROM members").fetchone()[
                "provider_key"
            ]
        )
    q = get_attempt(logged)
    check = "/api/review/" + q["attempt"] + "/check"

    def reply(url, headers, timeout, **kwargs):
        payload = kwargs["json"]
        assert url.endswith("/v1/responses")
        assert headers["Authorization"] == "Bearer " + key
        assert payload["store"] is False
        assert payload["text"]["format"]["strict"]
        assert "email" not in payload["input"]
        assert payload["text"]["format"]["name"] == "Evaluation"
        assert payload["model"] == "gpt-6-luna"
        assert payload["reasoning"] == {"effort": "low"}
        assert json.loads(payload["input"])["learner_answer"] == "Ambiguous"
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json=completed(verdict="uncertain", feedback="Can you clarify?"),
        )

    monkeypatch.setattr(httpx, "post", reply)
    source = create_source(logged, "The median is the middle sorted value.")
    assert logged.post(f"/api/sources/{source}/generate").json() == {
        "detail": "generation_confirmation"
    }
    reviewed = logged.post(check, json={"answer": "Ambiguous", "evaluate": True}).json()
    assert "answer" not in reviewed and reviewed["clarify"]
    assert logged.get("/api/home").json()["today"] == 0
    assert rate(logged, q["attempt"]).status_code == 409
    assert reveal(logged, q["attempt"])["verdict"] is None
    assert (
        logged.put("/api/settings/openai", json={"value": ""}).json()["has_key"]
        is False
    )
