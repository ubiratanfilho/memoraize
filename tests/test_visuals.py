from uuid import uuid4

import pytest
from pydantic import ValidationError
from test_integrations import add_notion, install_connection
from test_sources import completed, confirmation, inbox, resolve
from test_study import get_attempt, rate, reveal

from backend import ai
from backend.charts import Exercise, exercise
from backend.connectors.notion import images, pages
from backend.connectors.notion.client import Notion
from backend.db import transaction

PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
IMAGE = "data:image/png;base64," + PNG
LINE = {"kind": "regression", "predicted": 6, "observed": 9}
PLOTS = [
    LINE,
    {"kind": "histogram", "counts": [2, 6, 9, 3, 1]},
    {"kind": "boxplot", "a": [0, 2, 4, 8, 10], "b": [1, 3, 4, 5, 9]},
    {"kind": "normal", "tail": "both"},
    {"kind": "roc", "a": [30, 68, 90], "b": [60, 72, 96]},
]


def decision(draft, ref="p1"):
    return {
        "action": "create",
        "target": None,
        "source": ref,
        "reason": "Visual interpretation",
        "draft": draft,
    }


def test_image_extraction_ignores_external_repeated_and_fenced_images():
    page, block = uuid4(), uuid4()
    ref = f"notion-file-block://{block}/{uuid4()}?name=file.png"
    other = f"notion-file-block://{uuid4()}/{uuid4()}?name=plot.jpg"
    text = f"""Intro
    <image source="{ref}" />
    <image source="{ref}" />
    <image source="https://example.org/image.png" />
    ![External](https://example.org/image.png)
    ~~~markdown
    <image source="{other}" />
    ~~~
    ![Distribution]({other})
    Another note"""
    items = pages.mcp_passages(text, str(page))
    pictures = [p for p in items if "image" in p]
    assert [p["image"] for p in pictures] == [ref, other]
    assert pictures[0]["url"].endswith("#" + block.hex)
    assert pictures[1]["text"].endswith("Distribution")
    assert items[0] == {"id": "p1", "text": "Intro"}
    assert all("example.org" not in p["text"] for p in items)


def test_mcp_attachment_to_approved_card(logged, monkeypatch):
    install_connection()
    uid, block = str(uuid4()), uuid4()
    ref = f"notion-file-block://{block}/{uuid4()}?space_id={uuid4()}&name=chart.png"
    requested = []

    def call(self, method, path, *, json):
        assert method == "POST" and path == "/mcp"
        if json["method"] != "tools/call":
            return {}
        name, args = json["params"]["name"], json["params"]["arguments"]
        requested.append(name)
        if name == "notion-fetch":
            assert args == {"id": uid}
            return {
                "structuredContent": {
                    "text": (
                        "<content>\nImagem 1 do livro\n"
                        f'<image source="{ref}">Distribuição</image>\n</content>'
                    )
                }
            }
        assert name == "notion-get-file-content" and args == {"file": ref}
        return {"content": [{"type": "image", "mimeType": "image/png", "data": PNG}]}

    monkeypatch.setattr(Notion, "call", call)
    src = add_notion(logged, uid)
    path = f"/api/sources/{src}/generate"
    assert logged.get("/api/sources").json()["sources"][0]["images"] == 1
    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")

    def respond(user, endpoint, *, json, timeout):
        assert ref not in str(json)
        parts = json["input"][0]["content"]
        if len(parts) > 1:
            assert parts[-1]["image_url"] == IMAGE
        return completed(decisions=[decision({"exercise": LINE}, "img1")])

    monkeypatch.setattr(ai, "openai_post", respond)
    excluded = logged.post(path, json=confirmation(logged, src))
    assert excluded.json()["detail"] == "invalid_evidence"
    assert requested == ["notion-fetch"]
    result = logged.post(path, json=confirmation(logged, src, images=True))
    assert result.json() == {"added": 1}
    assert "no-store" in result.headers["cache-control"]
    assert requested == ["notion-fetch", "notion-get-file-content"]
    sync = logged.post(f"/api/sources/{src}/sync")
    assert sync.json()["changed"] is False
    drafts = inbox(logged)
    assert drafts[0]["excerpt"] == "Image 1 · Distribuição"
    resolve(logged, drafts)
    text, image = logged.get(f"/api/sources/{src}/passages").json()
    assert text["text"] == "Imagem 1 do livro"
    assert image["text"] == "Image 1 · Distribuição"
    assert image["cards"] == [drafts[0]["question"]]
    cards = logged.get("/api/cards").json()
    assert next(c for c in cards if c["source_url"])["excerpt"] == image["text"]
    with transaction() as db:
        row = db.execute(
            "SELECT c.visual,c.source_url,c.source_ref, s.passages FROM cards c JOIN sources s ON s.id=c.source_id"
        ).fetchone()
        assert PNG not in str(row)
        assert row["passages"][1]["text"] == "Imagem 1 · Distribuição"
        assert row["source_ref"] == "img1"
        assert row["source_url"] == pages.link(uid) + "#" + block.hex
        assert row["visual"]["chart"] == LINE


def test_image_only_note_limits_and_revocation(logged, monkeypatch):
    install_connection()
    uid = str(uuid4())
    ref = f"notion-file-block://{uuid4()}/{uuid4()}"

    def tool(self, name, args):
        if name == "notion-fetch":
            return {"text": f'<content><image source="{ref}" /></content>'}
        return IMAGE

    monkeypatch.setattr(Notion, "tool", tool)
    src = add_notion(logged, uid)
    path = f"/api/sources/{src}/generate"
    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")
    requests = []

    def respond(user, endpoint, *, json, timeout):
        requests.append(json)
        return completed(decisions=[])

    monkeypatch.setattr(ai, "openai_post", respond)

    def generate(images=True):
        return logged.post(path, json=confirmation(logged, src, images))

    assert generate(False).json()["detail"] == "source_empty"
    assert generate().json() == {"added": 0}
    assert requests[0]["input"][0]["content"][-1]["image_url"] == IMAGE
    with monkeypatch.context() as limits:
        limits.setattr(images, "MAX_TOTAL_BYTES", 5)
        assert generate().json()["detail"] == "images_large"
    monkeypatch.setattr(images, "MAX_IMAGES", 0)
    assert generate().json()["detail"] == "images_large"
    assert logged.delete("/api/notion/connection").is_success
    assert logged.post(path).status_code == 403
    assert len(requests) == 1


@pytest.mark.parametrize(
    "url",
    [
        "file:///tmp/plot.png",
        "https://example.org/plot.png",
        "data:text/html;base64," + PNG,
        "data:image/jpeg;base64," + PNG,
        "data:image/png;base64,invalid!",
    ],
)
def test_rejects_external_or_invalid_notion_images(url):
    with pytest.raises(ValueError):
        images.image_size(url)


def test_rejects_oversized_notion_image(monkeypatch):
    monkeypatch.setattr(images, "MAX_IMAGE_BYTES", 1)
    with pytest.raises(ValueError):
        images.image_size(IMAGE)


@pytest.mark.parametrize(
    "plot",
    [
        {**LINE, "observed": 11},
        {**LINE, "observed": True},
        {**LINE, "url": "https://example.org"},
        {"kind": "histogram", "counts": [2, 2, 0, 0, 0]},
        {"kind": "histogram", "counts": [1, -1, 2]},
        {**PLOTS[2], "b": [0, 3, 2, 9, 9]},
        {**PLOTS[2], "a": PLOTS[2]["b"]},
        {"kind": "normal", "tail": "lower"},
        {**PLOTS[4], "a": [50, 10, 99]},
        {**PLOTS[4], "b": [32, 65, 99]},
    ],
)
def test_invalid_or_ambiguous_exercise(plot):
    with pytest.raises(ValidationError):
        Exercise(exercise=plot)


@pytest.mark.parametrize("plot", PLOTS)
def test_chart_variants_stay_valid_and_grade_the_exact_plot(plot):
    for language in ("pt-BR", "en-US"):
        first = exercise(plot, language, 0)
        assert first["visual"]["chart"] == plot
        assert (
            first["visual"]["chart"] != exercise(plot, language, 1)["visual"]["chart"]
        )
        for turn in range(12):
            card = exercise(plot, language, turn)
            current = card["visual"]["chart"]
            Exercise(exercise=current)
            assert exercise(current, language, 0) == card
            assert card["answer"] and card["question"] and card["criteria"]


def approved_visual(logged, monkeypatch, draft):
    deck = logged.post("/api/decks", json={"title": "Charts", "color": "sky"}).json()[
        "id"
    ]
    src = logged.post(
        "/api/sources",
        json={
            "deck_id": deck,
            "title": "Examples",
            "provider": "text",
            "text": "Lesson",
        },
    ).json()["id"]
    path = f"/api/sources/{src}/generate"
    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")
    monkeypatch.setattr(
        ai, "openai_post", lambda *a, **kw: completed(decisions=[decision(draft)])
    )
    payload = confirmation(logged, src)
    assert logged.post(path, json=payload).json() == {"added": 1}
    resolve(logged, inbox(logged))
    assert logged.post(path, json=payload).status_code == 409
    return deck


def test_visual_question_rating_undo_and_edit(logged, monkeypatch):
    deck = approved_visual(logged, monkeypatch, {"exercise": LINE})
    q = get_attempt(logged, deck)
    assert q["visual"]["chart"] == LINE
    assert "answer" not in q and "criteria" not in q
    assert get_attempt(logged, deck)["visual"] == q["visual"]
    r = reveal(logged, q["attempt"])
    assert "9 − 6 = 3" in r["answer"]
    saved = rate(logged, q["attempt"]).json()
    with transaction() as db:
        db.execute("UPDATE cards SET due_at=now() WHERE id=%s", (q["id"],))
    later = get_attempt(logged, deck)
    assert later["id"] == q["id"] and later["visual"] != q["visual"]

    def grade(user, row, answer):
        assert row["visual"] == later["visual"]
        assert "2 − 6 = -4" in row["answer"]
        return ai.Evaluation(verdict="correct", feedback="Right.")

    monkeypatch.setattr(ai, "grade", grade)
    result = logged.post(
        "/api/review/" + later["attempt"] + "/check",
        json={"answer": "-4", "evaluate": True},
    )
    assert result.json()["visual"] == later["visual"]
    assert logged.post(
        "/api/review/undo", json={"review_id": saved["review_id"]}
    ).is_success
    restored = get_attempt(logged, deck)
    assert restored["visual"] == q["visual"]
    payload = {
        "deck_id": deck,
        "version": restored["version"],
        "question": "Custom?",
        "answer": "3",
    }
    path = f"/api/cards/{q['id']}"
    assert logged.put(path, json=payload).is_success
    edited = get_attempt(logged, deck)
    assert edited["question"] == "Custom?" and edited["visual"] == q["visual"]
    assert logged.put(
        path, json={**payload, "version": edited["version"], "remove_visual": True}
    ).is_success
    assert "visual" not in get_attempt(logged, deck)


def test_explanation_never_leaks_on_front_or_clarification(logged, monkeypatch):
    deck = approved_visual(
        logged,
        monkeypatch,
        {
            "question": "A residual?",
            "answer": "Observed minus predicted.",
            "criteria": [],
            "illustration": LINE,
        },
    )
    q = get_attempt(logged, deck)
    assert "visual" not in q
    monkeypatch.setattr(
        ai,
        "grade",
        lambda *args: ai.Evaluation(verdict="uncertain", feedback="Repeat."),
    )
    reply = logged.post(
        "/api/review/" + q["attempt"] + "/check",
        json={"answer": "unclear", "evaluate": True},
    ).json()
    assert reply["clarify"] and "visual" not in reply
    visual = reveal(logged, q["attempt"])["visual"]
    assert visual["side"] == "answer" and visual["chart"] == LINE
