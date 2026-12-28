from test_study import get_attempt, rate, reveal

from backend.db import transaction


def test_card_summary_and_history_require_login(client):
    assert client.get("/api/cards/summary").status_code == 401
    assert client.get("/api/cards/1/reviews").status_code == 401


def test_library_uses_one_latest_confirmed_rating_per_card(logged):
    deck, other, *_ = logged.get("/api/home").json()["decks"]
    scope = f"deck_id={deck['id']}"
    summary = f"/api/cards/summary?{scope}"
    cards = f"/api/cards?{scope}"
    first = get_attempt(logged, deck["id"])
    history = f"/api/cards/{first['id']}/reviews"
    reveal(logged, first["attempt"])
    assert logged.get(summary).json() == {
        "remembered": 0,
        "forgotten": 0,
        "unseen": deck["total"],
    }
    assert logged.get(history).json() == []
    assert rate(logged, first["attempt"], 1).is_success
    with transaction() as db:
        db.execute("UPDATE cards SET due_at=now() WHERE id=%s", (first["id"],))
    again = get_attempt(logged, deck["id"])
    assert again["id"] == first["id"]
    reveal(logged, again["attempt"])
    review = rate(logged, again["attempt"], 2).json()
    assert logged.get(summary).json() == {
        "remembered": 1,
        "forgotten": 0,
        "unseen": deck["total"] - 1,
    }
    assert logged.get("/api/cards/summary").json()["unseen"] == 11
    assert (
        logged.get(f"/api/cards/summary?deck_id={other['id']}").json()["unseen"]
        == other["total"]
    )
    assert logged.get(cards + "&recall=forgotten").json() == []
    (card,) = logged.get(cards + "&recall=remembered").json()
    events = logged.get(history).json()
    assert [event["rating"] for event in events] == [2, 1]
    assert set(events[0]) == {"id", "rating", "reviewed_at", "total"}
    assert card["last_rating"] == 2
    assert card["last_reviewed_at"] == events[0]["reviewed_at"]
    assert logged.post(
        "/api/review/undo", json={"review_id": review["review_id"]}
    ).is_success
    assert logged.get(summary).json()["forgotten"] == 1
    (previous,) = logged.get(cards + "&recall=forgotten").json()
    assert previous["id"] == first["id"]
    assert previous["last_rating"] == 1
    assert [event["rating"] for event in logged.get(history).json()] == [1]


def test_recall_filters_compose_with_search_state_and_pagination(logged):
    deck = logged.get("/api/home").json()["decks"][0]
    for rating in (3, 4):
        card = get_attempt(logged, deck["id"])
        reveal(logged, card["attempt"])
        assert rate(logged, card["attempt"], rating).is_success
    assert logged.patch(
        f"/api/cards/{card['id']}",
        json={"version": card["version"] + 1, "status": "paused"},
    ).is_success
    with transaction() as db:
        db.execute(
            """INSERT INTO cards(member,deck_id,question,answer)
            SELECT member,id,'Extra ' || i,'Example' FROM decks, generate_series(1,42) i
            WHERE id=%s""",
            (deck["id"],),
        )
    scope = f"deck_id={deck['id']}"
    cards = f"/api/cards?{scope}"
    assert logged.get(f"/api/cards/summary?{scope}").json() == {
        "remembered": 2,
        "forgotten": 0,
        "unseen": deck["total"] + 40,
    }
    (paused,) = logged.get(cards + "&recall=remembered&status=paused").json()
    assert paused["id"] == card["id"] and paused["last_rating"] == 4
    assert logged.get(cards + "&recall=remembered&search=Extra").json() == []
    extra = logged.get(cards + "&recall=unseen&search=Extra&offset=40").json()
    assert len(extra) == 2 and extra[0]["total"] == 42
    assert all(
        c["last_rating"] is None and c["last_reviewed_at"] is None for c in extra
    )


def test_card_history_preserves_pre_reset_reviews_but_excludes_removed_cards(logged):
    with transaction() as db:
        db.execute("UPDATE members SET review_limit=10")
    card = get_attempt(logged)
    path = f"/api/cards/{card['id']}"
    for i in range(9):
        if i:
            with transaction() as db:
                db.execute("UPDATE cards SET due_at=now() WHERE id=%s", (card["id"],))
            card = get_attempt(logged)
        reveal(logged, card["attempt"])
        assert rate(logged, card["attempt"], 1).is_success
    result = logged.put(
        path,
        json={
            "deck_id": card["deck_id"],
            "question": "New concept?",
            "answer": "Yes",
            "version": card["version"] + 1,
            "reset": True,
        },
    ).json()
    assert logged.get("/api/cards/summary").json()["unseen"] == 12
    (reset,) = logged.get("/api/cards?recall=unseen&search=New%20concept").json()
    assert reset["last_rating"] is None
    recent = logged.get(path + "/reviews").json()
    assert len(recent) == 8 and recent[0]["total"] == 9
    (oldest,) = logged.get(path + "/reviews?offset=8").json()
    assert oldest["id"] < recent[-1]["id"]
    assert logged.patch(
        path, json={"version": result["version"], "status": "removed"}
    ).is_success
    assert logged.get(path + "/reviews").json() == []
    assert logged.get("/api/cards/summary").json()["unseen"] == 11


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
