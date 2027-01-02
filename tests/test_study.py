from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from uuid import uuid4

from conftest import ACCOUNT, INVITE
from fastapi.testclient import TestClient

from api.index import app
from backend.db import transaction
from backend.study import day_start, outcomes


def get_attempt(client, deck=None):
    r = client.post("/api/review/next", json={"deck_id": deck})
    assert r.is_success, r.text
    return r.json()


def reveal(client, attempt):
    r = client.post(f"/api/review/{attempt}/check", json={})
    assert r.is_success, r.text
    return r.json()


def rate(client, attempt, rating=3):
    return client.post("/api/review/rate", json={"attempt": attempt, "rating": rating})


def test_private_signup_and_credentials(client):
    assert client.get("/api/session").json() == {"user": None, "first": True}
    assert client.get("/api/home").status_code == 401
    register = {**ACCOUNT, "name": "Learner", "invitation": "invalid"}
    assert client.post("/api/register", json=register).status_code == 403
    register["invitation"] = INVITE
    assert client.post("/api/register", json=register).status_code == 200
    assert client.post("/api/register", json=register).status_code == 409
    state = client.get("/api/session").json()
    assert state["user"]["email"] == ACCOUNT["email"]
    assert "password_hash" not in state["user"]
    assert client.post("/api/logout").is_success
    assert client.get("/api/home").status_code == 401
    assert (
        client.post(
            "/api/login", json=ACCOUNT, headers={"Origin": "https://invalid.example"}
        ).status_code
        == 403
    )
    assert client.post("/api/login", json=ACCOUNT).is_success


def test_empty_setup_starts_with_an_english_deck(client):
    account = {**ACCOUNT, "name": "Learner", "invitation": INVITE}
    assert client.post("/api/register", json=account).is_success
    assert client.post("/api/setup", json={"samples": False}).is_success
    decks = client.get("/api/home").json()["decks"]
    assert [deck["title"] for deck in decks] == ["General"]


def test_review_checks_undo_and_duplicate_delivery(logged):
    home = logged.get("/api/home").json()
    assert sum(d["fresh"] for d in home["decks"]) == 12
    assert {d["title"] for d in home["decks"]} == {
        "Machine Learning",
        "English",
        "Memory Science",
    }
    q = get_attempt(logged)
    assert "answer" not in q
    a = q["attempt"]
    assert rate(logged, a).status_code == 409
    result = reveal(logged, a)
    assert result["answer"]
    assert list(result["intervals"]) == ["1", "2", "3", "4"]
    assert result["intervals"]["1"] == 60
    assert result["intervals"]["3"] == 600
    assert logged.get("/api/home").json()["today"] == 0
    accepted = rate(logged, a).json()
    assert accepted == rate(logged, a).json()
    assert rate(logged, a, 4).status_code == 409
    assert get_attempt(logged)["id"] != q["id"]
    assert logged.get("/api/home").json()["today"] == 1
    assert logged.post(
        "/api/review/undo", json={"review_id": accepted["review_id"]}
    ).is_success
    assert rate(logged, a).status_code == 409
    assert get_attempt(logged)["id"] == q["id"]
    assert logged.get("/api/home").json()["today"] == 0


def test_two_devices_and_day_budget(logged):
    other = TestClient(app, headers={"x-memoraize": "1"})
    assert other.post("/api/login", json=ACCOUNT).is_success
    profile = logged.get("/api/session").json()["user"]
    values = {
        k: profile[k]
        for k in [
            "name",
            "retention",
            "timezone",
            "study_language",
            "sync_days",
        ]
    }
    assert logged.put("/api/preferences", json={**values, "daily_limit": 1}).is_success
    a, b = get_attempt(logged), get_attempt(other)
    assert a["id"] == b["id"]
    reveal(logged, a["attempt"])
    reveal(other, b["attempt"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [
            pool.submit(rate, c, x["attempt"]) for c, x in ((logged, a), (other, b))
        ]
    assert sorted(f.result().status_code for f in results) == [200, 409]
    assert get_attempt(logged) is None
    assert other.get("/api/home").json()["today"] == 1
    assert other.get("/api/progress").json()["ratings"] == [{"rating": 3, "n": 1}]
    other.close()


def test_edit_invalidates_attempt_and_pause_hides_card(logged):
    q = get_attempt(logged)
    a = q["attempt"]
    reveal(logged, a)
    body = {
        "question": "Updated?",
        "answer": "Yes",
        "version": q["version"],
        "deck_id": q["deck_id"],
    }
    assert logged.put(f"/api/cards/{q['id']}", json=body).is_success
    assert rate(logged, a).status_code == 409
    assert logged.patch(
        f"/api/cards/{q['id']}", json={"version": 2, "status": "paused"}
    ).is_success
    assert get_attempt(logged)["id"] != q["id"]
    assert logged.post(f"/api/review/{uuid4()}/check", json={}).status_code == 409


def test_delete_requires_the_current_revealed_attempt(logged):
    card = get_attempt(logged)
    path = f"/api/review/{card['attempt']}/card"
    assert logged.delete(path).json() == {"detail": "reveal_first"}
    reveal(logged, card["attempt"])
    with TestClient(app, headers={"x-memoraize": "1"}) as anonymous:
        assert anonymous.delete(path).status_code == 401
    assert logged.delete(path, headers={"x-memoraize": ""}).status_code == 403
    assert logged.put(
        f"/api/cards/{card['id']}",
        json={
            "deck_id": card["deck_id"],
            "version": card["version"],
            "question": "Updated elsewhere?",
            "answer": "Yes",
        },
    ).is_success
    assert logged.delete(path).json() == {"detail": "stale_card"}
    assert get_attempt(logged)["question"] == "Updated elsewhere?"


def test_delete_revealed_card_erases_only_its_history_and_attempts(logged):
    first, second, *_ = logged.get("/api/home").json()["decks"]
    other = get_attempt(logged, second["id"])
    reveal(logged, other["attempt"])
    assert rate(logged, other["attempt"], 4).is_success
    card = get_attempt(logged, first["id"])
    reveal(logged, card["attempt"])
    assert rate(logged, card["attempt"], 1).is_success
    with transaction() as db:
        db.execute("UPDATE cards SET due_at=now() WHERE id=%s", (card["id"],))
    repeat = get_attempt(logged)
    assert repeat["id"] == card["id"]
    reveal(logged, repeat["attempt"])
    path = f"/api/review/{repeat['attempt']}/card"
    result = logged.delete(path)
    assert result.is_success, result.text
    home = result.json()
    assert home["today"] == 1 and home["remaining"] == home["review_limit"] - 1
    assert home["decks"][0]["total"] == first["total"] - 1
    assert home["decks"][1]["total"] == second["total"]
    assert get_attempt(logged, first["id"])["id"] != card["id"]
    assert all(c["id"] != card["id"] for c in logged.get("/api/cards").json())
    progress = logged.get("/api/progress").json()
    assert progress["ratings"] == [{"rating": 4, "n": 1}]
    assert [r["question"] for r in progress["recent"]] == [other["question"]]
    assert logged.delete(path).json() == {"detail": "stale_card"}
    assert rate(logged, repeat["attempt"]).json() == {"detail": "stale_card"}
    assert rate(logged, card["attempt"], 1).json() == {"detail": "stale_card"}
    with transaction() as db:
        assert not db.execute(
            "SELECT 1 FROM cards WHERE id=%s", (card["id"],)
        ).fetchone()
        assert not db.execute(
            "SELECT 1 FROM attempts WHERE card_id=%s", (card["id"],)
        ).fetchone()


def test_due_learning_first_and_independent_scope(logged):
    data = logged.get("/api/home").json()
    a = get_attempt(logged, data["decks"][2]["id"])
    reveal(logged, a["attempt"])
    assert rate(logged, a["attempt"], 1).is_success
    with transaction() as db:
        db.execute(
            "UPDATE cards SET due_at=now()-interval '1 second' WHERE id=%s", (a["id"],)
        )
    assert get_attempt(logged)["id"] == a["id"]
    assert get_attempt(logged, data["decks"][0]["id"])["id"] != a["id"]


def test_total_daily_limit_across_devices_and_decks(logged, monkeypatch):
    from backend import study

    now = datetime(2026, 12, 26, 2, 59, tzinfo=UTC)
    monkeypatch.setattr(study, "utc_now", lambda: now)
    home = logged.get("/api/home").json()
    assert home["review_limit"] == home["remaining"] == 5
    first, second, *_ = home["decks"]
    other = TestClient(app, headers={"x-memoraize": "1"})
    assert other.post("/api/login", json=ACCOUNT).is_success

    for deck in (first, second):
        attempt = get_attempt(logged, deck["id"])
        reveal(logged, attempt["attempt"])
        assert rate(logged, attempt["attempt"], 4).is_success
    with transaction() as db:
        db.execute("UPDATE cards SET due_at=%s WHERE memory IS NOT NULL", (now,))
    assert (
        logged.patch(
            "/api/preferences/review-limit", json={"review_limit": 0}
        ).status_code
        == 422
    )
    assert logged.patch(
        "/api/preferences/review-limit", json={"review_limit": 3}
    ).json() == {"review_limit": 3}
    assert other.get("/api/home").json()["remaining"] == 1
    a, b = get_attempt(logged, first["id"]), get_attempt(other, second["id"])
    assert not a["fresh"] and not b["fresh"]
    assert get_attempt(logged)["id"] in (a["id"], b["id"])
    reveal(logged, a["attempt"])
    reveal(other, b["attempt"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [
            pool.submit(rate, c, x["attempt"], 4) for c, x in ((logged, a), (other, b))
        ]
    results = [result.result() for result in results]
    accepted = next(result for result in results if result.is_success)
    rejected = next(result for result in results if not result.is_success)
    assert rejected.status_code == 409 and rejected.json()["detail"] == "review_limit"
    assert other.post("/api/review/next", json={}).json()["detail"] == "review_limit"
    assert logged.get("/api/home").json()["remaining"] == 0
    assert logged.post(
        "/api/review/undo", json={"review_id": accepted.json()["review_id"]}
    ).is_success
    assert other.get("/api/home").json()["remaining"] == 1
    attempt = get_attempt(logged)["attempt"]
    reveal(logged, attempt)
    assert rate(logged, attempt, 4).is_success
    now = datetime(2026, 12, 26, 3, 0, tzinfo=UTC)
    assert other.get("/api/home").json()["remaining"] == 3
    assert get_attempt(other)
    other.close()


def test_infinite_mode_after_signing_back_in(logged, monkeypatch):
    from backend import study

    now = datetime(2026, 12, 26, 15, 0, tzinfo=UTC)
    monkeypatch.setattr(study, "utc_now", lambda: now)
    with transaction() as db:
        db.execute("UPDATE members SET daily_limit=6")
    for _ in range(5):
        attempt = get_attempt(logged)["attempt"]
        reveal(logged, attempt)
        assert rate(logged, attempt, 4).is_success
    assert logged.post("/api/logout").is_success

    with TestClient(app, headers={"x-memoraize": "1"}) as other:
        assert other.post("/api/login", json=ACCOUNT).is_success
        home = other.get("/api/home").json()
        assert home["today"] == home["review_limit"] == 5
        assert home["remaining"] == 0 and home["available"] == 1
        assert (
            other.post("/api/review/next", json={}).json()["detail"] == "review_limit"
        )

        mode = {"infinite_on": home["date"]}
        deck = home["decks"][-1]["id"]
        queue = {**mode, "deck_id": deck}
        extra = other.post("/api/review/next", json=queue).json()
        assert extra["fresh"] and extra["deck_id"] == deck
        pending = other.post(
            "/api/review/next", json={**queue, "skip": [extra["id"]]}
        ).json()
        assert pending["id"] != extra["id"]
        reveal(other, pending["attempt"])
        reveal(other, extra["attempt"])
        assert rate(other, extra["attempt"]).json()["detail"] == "review_limit"
        body = {**mode, "attempt": extra["attempt"], "rating": 3}
        saved = other.post("/api/review/rate", json=body).json()
        assert saved == other.post("/api/review/rate", json=body).json()
        home = other.get("/api/home").json()
        assert home["today"] == 6 and home["review_limit"] == 5
        assert home["remaining"] == home["available"] == 0
        assert other.post("/api/review/next", json=mode).json() is None
        blocked = other.post(
            "/api/review/rate", json={**body, "attempt": pending["attempt"]}
        )
        assert blocked.status_code == 409 and blocked.json()["detail"] == "daily_limit"

        now = now.replace(minute=10)
        assert other.post("/api/review/next", json=queue).json()["id"] == extra["id"]
        assert other.post(
            "/api/review/undo", json={"review_id": saved["review_id"]}
        ).is_success
        assert other.get("/api/home").json()["today"] == 5
        assert other.post("/api/review/next", json=queue).json()["fresh"]


def test_infinite_mode_expires_at_local_midnight(logged, monkeypatch):
    from backend import study

    now = datetime(2026, 12, 26, 2, 59, tzinfo=UTC)
    monkeypatch.setattr(study, "utc_now", lambda: now)
    assert logged.patch(
        "/api/preferences/review-limit", json={"review_limit": 1}
    ).is_success
    mode = {"infinite_on": "2026-12-25"}
    early = logged.post("/api/review/next", json=mode)
    assert early.status_code == 409 and early.json()["detail"] == "infinite_unavailable"
    first = get_attempt(logged)["attempt"]
    reveal(logged, first)
    assert rate(logged, first, 4).is_success
    extra = logged.post("/api/review/next", json=mode).json()
    reveal(logged, extra["attempt"])
    body = {**mode, "attempt": extra["attempt"], "rating": 3}
    now = now.replace(hour=3, minute=0)
    assert (
        logged.post("/api/review/rate", json=body).json()["detail"]
        == "infinite_unavailable"
    )
    home = logged.get("/api/home").json()
    assert home["remaining"] == 1

    second = get_attempt(logged, home["decks"][-1]["id"])
    reveal(logged, second["attempt"])
    assert rate(logged, second["attempt"], 4).is_success
    assert logged.post("/api/review/next", json=mode).status_code == 409
    assert logged.post("/api/review/rate", json=body).status_code == 409
    assert logged.get("/api/home").json()["today"] == 1


def test_fsrs_updates_and_midnight():
    now = datetime(2026, 12, 1, 2, 30, tzinfo=UTC)
    assert day_start(now, "America/Sao_Paulo").day == 30
    state = outcomes({"card_id": 1, "memory": None}, now, 90)[3]
    next_states = outcomes({"card_id": 1, "memory": state.to_dict()}, state.due, 90)
    assert next_states[3].due > next_states[2].due
    assert next_states[1].due < next_states[3].due


def test_reference_steps_and_lapse():
    now = datetime(2026, 12, 25, 15, tzinfo=UTC)
    fresh = outcomes({"card_id": 1, "memory": None}, now, 90)
    assert [(state.due - now).total_seconds() for state in fresh.values()] == [
        60,
        330,
        600,
        691200,
    ]
    good = fresh[3]
    second = outcomes({"memory": good.to_dict()}, good.due, 90)
    assert (second[2].due - good.due).total_seconds() == 600
    easy = fresh[4]
    lapse = outcomes({"memory": easy.to_dict()}, easy.due, 90)[1]
    assert (lapse.due - easy.due).total_seconds() == 600
    assert outcomes({"card_id": 1, "memory": None}, now, 97)[4].due < easy.due


def test_budget_resets_at_local_midnight(logged, monkeypatch):
    from backend import study

    with transaction() as db:
        db.execute("UPDATE members SET daily_limit=1,timezone='America/Sao_Paulo'")
    before = datetime(2026, 12, 26, 2, 59, 10, tzinfo=UTC)
    after = datetime(2026, 12, 26, 3, 0, 10, tzinfo=UTC)
    monkeypatch.setattr(study, "utc_now", lambda: before)
    attempt = get_attempt(logged)["attempt"]
    reveal(logged, attempt)
    assert rate(logged, attempt, 4).is_success
    assert get_attempt(logged) is None
    monkeypatch.setattr(study, "utc_now", lambda: after)
    assert get_attempt(logged)["fresh"]
    home = logged.get("/api/home").json()
    assert home["today"] == 0 and home["available"] == 1
    assert home["date"] == "2026-12-26" and home["streak"] == 1


def test_expired_session_and_csrf(logged):
    assert (
        logged.post(
            "/api/review/next", headers={"X-Memoraize": ""}, json={}
        ).status_code
        == 403
    )
    with transaction() as db:
        db.execute("UPDATE sessions SET expires_at=now()-interval '1 minute'")
    assert logged.get("/api/session").json() == {"user": None, "first": False}
    assert logged.get("/api/cards").status_code == 401
    assert logged.post("/api/login", json=ACCOUNT).is_success
