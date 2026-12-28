from test_study import get_attempt, rate, reveal

from backend.db import transaction


def test_deleting_deck_preserves_history_and_cards_in_other_decks(logged):
    original, other, *_ = logged.get("/api/home").json()["decks"]
    deck, destination = original["id"], other["id"]
    reviewed = get_attempt(logged, deck)
    reveal(logged, reviewed["attempt"])
    assert rate(logged, reviewed["attempt"]).is_success
    unreviewed = get_attempt(logged, deck)
    assert unreviewed["id"] != reviewed["id"]
    source = logged.post(
        "/api/sources",
        json={
            "deck_id": deck,
            "provider": "text",
            "title": "Notes",
            "text": "Question A :: Answer A\nQuestion B :: Answer B",
        },
    ).json()["id"]
    assert logged.post(f"/api/sources/{source}/generate?method=manual").is_success
    proposal = logged.get("/api/sources").json()["proposals"][0]
    assert logged.post(
        "/api/proposals/resolve", json={"ids": [proposal["id"]], "accept": True}
    ).is_success
    moved = next(
        item
        for item in logged.get("/api/cards").json()
        if item["question"] == proposal["question"]
    )
    assert logged.put(
        f"/api/cards/{moved['id']}",
        json={
            "deck_id": destination,
            "question": moved["question"],
            "answer": moved["answer"],
            "version": moved["version"],
        },
    ).is_success
    assert logged.delete(f"/api/decks/{deck}").status_code == 409
    assert logged.delete(f"/api/decks/{deck}?contents=true").is_success
    assert get_attempt(logged, deck) is None
    assert rate(logged, unreviewed["attempt"]).status_code == 409
    remaining = logged.get("/api/cards").json()
    assert all(item["deck_id"] != deck for item in remaining)
    moved_after = next(item for item in remaining if item["id"] == moved["id"])
    assert moved_after["deck_id"] == destination
    assert moved_after["status"] == "active"
    assert moved_after["source_title"] is None
    sources = logged.get("/api/sources").json()
    assert sources["sources"] == sources["proposals"] == []
    recent = logged.get("/api/progress").json()["recent"]
    assert len(recent) == 1 and recent[0]["question"] == reviewed["question"]
    assert recent[0]["title"] is None and not recent[0]["can_undo"]


def test_remove_cards_rejects_stale_selection_atomically(logged):
    first, second, third, *_ = logged.get("/api/cards").json()
    selected = [{k: card[k] for k in ("id", "version")} for card in (first, second)]
    path = "/api/cards/remove"
    assert logged.post(path, json={"cards": selected[:1] * 2}).status_code == 422
    with transaction() as db:
        db.execute("UPDATE cards SET version=version+1 WHERE id=%s", (second["id"],))
    assert logged.post(path, json={"cards": selected}).json() == {
        "detail": "stale_selection"
    }
    assert len(logged.get("/api/cards").json()) == 12
    selected[1]["version"] += 1
    assert logged.post(path, json={"cards": selected}).json() == {"removed": 2}
    remaining = {card["id"] for card in logged.get("/api/cards").json()}
    assert len(remaining) == 10
    assert third["id"] in remaining
    assert first["id"] not in remaining and second["id"] not in remaining
