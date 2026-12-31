import json
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import uuid4

import httpx
import pytest
from conftest import ACCOUNT
from fastapi.testclient import TestClient
from test_integrations import add_notion, install_connection
from test_sources import completed, confirmation, create_source, inbox, resolve
from test_visuals import IMAGE, LINE, PNG, decision

from api.index import app
from backend import ai
from backend.connectors.notion.client import Notion
from backend.db import transaction


@pytest.fixture
def hosted(logged, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")
    monkeypatch.setenv("VERCEL", "1")
    return logged


def current(client):
    return client.get("/api/sources").json()["sources"][0]


@pytest.mark.parametrize("images", [True, False])
def test_one_confirmed_request_for_a_page_with_nine_images(hosted, monkeypatch, images):
    install_connection()
    refs = [f"notion-file-block://{uuid4()}/{uuid4()}" for _ in range(9)]
    fetched = []
    requests = []

    def tool(self, name, args):
        if name == "notion-fetch":
            tags = "\n".join(f'<image source="{ref}" />' for ref in refs)
            return {"text": f"<content>Read a regression plot.\n{tags}</content>"}
        assert name == "notion-get-file-content"
        fetched.append(args["file"])
        return IMAGE

    def provider(url, *, headers, json, timeout):
        assert url == "https://api.openai.com/v1/responses"
        assert headers == {"Authorization": "Bearer test-server-key"}
        assert 30 <= timeout <= 265
        requests.append(json)
        ref = "img9" if images else "p1"
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json=completed(decisions=[decision({"exercise": LINE}, ref)]),
        )

    monkeypatch.setattr(Notion, "tool", tool)
    monkeypatch.setattr(httpx, "post", provider)
    src = add_notion(hosted, str(uuid4()))
    path = f"/api/sources/{src}/generate?method=ai"
    assert current(hosted)["images"] == 9
    assert fetched == requests == []
    body = confirmation(hosted, src, images)
    assert hosted.post(path, json=body).json() == {"added": 1}
    assert fetched == (refs if images else [])
    assert len(requests) == 1
    request = requests[0]
    assert request["model"] == "gpt-6.1-terra"
    assert request["reasoning"] == {"effort": "high"}
    assert request["instructions"] == ai.DRAFTING
    assert request["store"] is False
    assert request["text"]["format"] == {
        "type": "json_schema",
        "name": "Batch",
        "strict": True,
        "schema": ai.Batch.model_json_schema(),
    }
    assert "notion-file-block" not in str(request)
    assert "test-server-key" not in str(request)
    assert "example-token" not in str(request)
    (message,) = request["input"]
    assert message["role"] == "user"
    parts = message["content"]
    assert len(parts) == (19 if images else 1)
    context = json.loads(parts[0]["text"])
    assert len(context["passages"]) == (10 if images else 1)
    assert len(context["cards"]) == 12 and context["limit"] == 16
    assert "email" not in context and PNG not in parts[0]["text"]
    for index, _ in enumerate(fetched, 1):
        assert parts[2 * index - 1] == {
            "type": "input_text",
            "text": f"Image for passage img{index}",
        }
        assert parts[2 * index] == {
            "type": "input_image",
            "image_url": IMAGE,
            "detail": "high",
        }
    assert inbox(hosted)[0]["visual"]["chart"] == LINE
    assert PNG not in hosted.get("/api/sources").text
    assert current(hosted)["cards"] == 0 and not current(hosted)["generating"]
    assert hosted.post(path, json=body).status_code == 409
    assert len(requests) == 1
    resolve(hosted, inbox(hosted), accept=False)
    assert inbox(hosted) == []


def test_no_charge_on_missing_consent_key_or_mismatched_source(hosted, monkeypatch):
    monkeypatch.setattr(httpx, "post", lambda *a, **kw: pytest.fail("Unexpected call"))
    src = create_source(hosted, "Practice")
    path = f"/api/sources/{src}/generate"
    body = confirmation(hosted, src)
    monkeypatch.setenv("VERCEL_DEPLOYMENT_ID", "dpl_latest")
    blocked = hosted.post(path)
    assert blocked.status_code == 409
    assert blocked.json()["detail"] == "generation_confirmation"
    assert blocked.headers["X-Memoraize-Deployment"] == "dpl_latest"
    assert hosted.post(path, json={**body, "model": "other"}).status_code == 422
    assert hosted.post(path, json={**body, "revision": "old"}).status_code == 409
    assert hosted.post(path + "?method=manual", json=body).status_code == 422
    with TestClient(app, headers={"x-memoraize": "1"}) as anonymous:
        assert anonymous.post(path, json=body).status_code == 401
    monkeypatch.delenv("OPENAI_API_KEY")
    assert hosted.post(path, json=body).json()["detail"] == "key_required"
    assert current(hosted)["generation_id"] is None


def test_two_tabs_cannot_spend_twice_and_can_see_live_progress(hosted, monkeypatch):
    src = create_source(hosted, "Practice")
    path = f"/api/sources/{src}/generate"
    body = confirmation(hosted, src)
    started, finish = Event(), Event()
    calls = []

    def pending(*args, **kwargs):
        calls.append(1)
        started.set()
        assert finish.wait(5)
        return completed(decisions=[])

    monkeypatch.setattr(ai, "openai_post", pending)
    with TestClient(
        app, base_url="https://testserver", headers={"x-memoraize": "1"}
    ) as other:
        assert other.post("/api/login", json=ACCOUNT).is_success
        with ThreadPoolExecutor(max_workers=1) as pool:
            running = pool.submit(hosted.post, path, json=body)
            assert started.wait(5)
            try:
                assert current(other)["generating"]
                assert other.post(path, json=body).status_code == 409
                busy = other.post(path, json=confirmation(other, src))
                assert (
                    busy.status_code == 409
                    and busy.json()["detail"] == "generation_busy"
                )
            finally:
                finish.set()
            assert running.result().json() == {"added": 0}
    assert not current(hosted)["generating"]
    assert hosted.post(path, json=body).status_code == 409
    assert calls == [1]
    # A new explicit confirmation can still ask for more ideas.
    assert hosted.post(path, json=confirmation(hosted, src)).is_success
    assert calls == [1, 1]


@pytest.mark.parametrize(
    "failure,code",
    [
        (401, "provider_access"),
        (429, "provider_limit"),
        (400, "provider_rejected"),
        (502, "provider_unavailable"),
        ("partial", "provider_incomplete"),
        ("timeout", "provider_timeout"),
    ],
)
def test_errors_are_readable_replay_safe_and_retryable(
    hosted, monkeypatch, failure, code
):
    src = create_source(hosted, "Lesson")
    path = f"/api/sources/{src}/generate"
    calls = []

    def respond(url, **kwargs):
        calls.append(1)
        if len(calls) == 1:
            if failure == "timeout":
                raise httpx.ReadTimeout("private detail")
            if failure == "partial":
                return httpx.Response(
                    200,
                    request=httpx.Request("POST", url),
                    json={"status": "incomplete"},
                )
            return httpx.Response(
                failure, request=httpx.Request("POST", url), text="private detail"
            )
        return httpx.Response(
            200, request=httpx.Request("POST", url), json=completed(decisions=[])
        )

    monkeypatch.setattr(httpx, "post", respond)
    original = confirmation(hosted, src)
    assert hosted.post(path, json=original).json() == {"detail": code}
    assert current(hosted)["generation_error"] == code
    assert not current(hosted)["generating"] and not inbox(hosted)
    assert hosted.post(path, json=original).status_code == 409
    assert calls == [1]
    assert hosted.post(path, json=confirmation(hosted, src)).is_success
    assert current(hosted)["generation_error"] is None
    assert calls == [1, 1]


def test_changed_note_and_invalid_evidence_never_save_a_partial_batch(
    hosted, monkeypatch
):
    src = create_source(hosted, "Lesson")
    path = f"/api/sources/{src}/generate"
    valid = decision({"exercise": LINE})
    invalid = decision({"exercise": LINE}, "img1")
    monkeypatch.setattr(
        ai, "openai_post", lambda *a, **kw: completed(decisions=[valid, invalid])
    )
    assert (
        hosted.post(path, json=confirmation(hosted, src)).json()["detail"]
        == "invalid_evidence"
    )
    assert inbox(hosted) == []

    def provider(*args, **kwargs):
        with transaction() as db:
            db.execute("UPDATE sources SET changed=true WHERE id=%s", (src,))
        return completed(decisions=[valid])

    monkeypatch.setattr(ai, "openai_post", provider)
    assert (
        hosted.post(path, json=confirmation(hosted, src)).json()["detail"]
        == "source_changed"
    )
    with transaction() as db:
        assert db.execute("SELECT count(*) AS n FROM proposals").fetchone()["n"] == 0
