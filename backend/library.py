from fastapi import APIRouter, HTTPException, Query

from backend.auth import Member, User
from backend.models import CardEdit, CardRemoval, CardStatus, Deck, Setup
from backend.samples import SAMPLES

router = APIRouter(prefix="/api")


def get_deck(user: Member, deck_id: int):
    deck = user.db.execute(
        "SELECT * FROM decks WHERE member=%s AND id=%s", (user.id, deck_id)
    ).fetchone()
    if not deck:
        raise HTTPException(404, "deck_missing")
    return deck


def add_deck(user: Member, title: str, color: str):
    return user.db.execute(
        "INSERT INTO decks(member,title,color) VALUES (%s,%s,%s) RETURNING id,title,color",
        (user.id, title, color),
    ).fetchone()


@router.post("/setup")
def setup(body: Setup, user: User):
    with user.db.transaction():
        user.lock()
        if not user.profile["enrolled"]:
            if body.samples:
                for title, color, cards in SAMPLES:
                    deck = add_deck(user, title, color)
                    with user.db.cursor() as cursor:
                        cursor.executemany(
                            """INSERT INTO cards(member,deck_id,question,answer)
                            VALUES (%s,%s,%s,%s)""",
                            [(user.id, deck["id"], q, a) for q, a in cards],
                        )
            else:
                add_deck(user, "Geral", "mint")
            user.profile = user.db.execute(
                "UPDATE members SET enrolled=true WHERE id=%s RETURNING *",
                (user.id,),
            ).fetchone()
    return user.public()


@router.post("/decks")
def create_deck(body: Deck, user: User):
    return add_deck(user, body.title, body.color)


@router.put("/decks/{deck_id}")
def edit_deck(deck_id: int, body: Deck, user: User):
    deck = user.db.execute(
        """UPDATE decks SET title=%s,color=%s WHERE member=%s AND id=%s
           RETURNING id,title,color""",
        (body.title, body.color, user.id, deck_id),
    ).fetchone()
    if not deck:
        raise HTTPException(404, "deck_missing")
    return deck


@router.delete("/decks/{deck_id}")
def delete_deck(deck_id: int, user: User, contents: bool = False):
    with user.db.transaction():
        user.lock()
        get_deck(user, deck_id)
        remaining = user.db.execute(
            "SELECT id FROM decks WHERE member=%s AND id<>%s ORDER BY id LIMIT 1",
            (user.id, deck_id),
        ).fetchone()
        if not remaining:
            raise HTTPException(409, "last_deck")
        used = user.db.execute(
            """SELECT EXISTS(SELECT 1 FROM cards WHERE deck_id=%s
            AND status NOT IN ('removed', 'replaced')) OR
            EXISTS(SELECT 1 FROM sources WHERE deck_id=%s) AS busy""",
            (deck_id, deck_id),
        ).fetchone()
        if used["busy"] and not contents:
            raise HTTPException(409, "deck_used")
        db = user.db
        db.execute(
            """UPDATE proposals SET status='stale' WHERE member=%s AND status='pending'
            AND target IN (SELECT id FROM cards WHERE member=%s AND deck_id=%s)""",
            (user.id, user.id, deck_id),
        )
        # Preserve moved cards in other decks when their original source is removed.
        db.execute(
            """UPDATE cards c SET source_id=NULL,excerpt=NULL,source_ref=NULL,source_url=NULL,
            status=CASE WHEN c.status='conflict' OR (c.status='active' AND s.status='revoked')
                THEN 'paused' ELSE c.status END,
            version=c.version+1 FROM sources s
            WHERE c.source_id=s.id AND c.member=%s AND s.member=c.member AND s.deck_id=%s""",
            (user.id, deck_id),
        )
        db.execute(
            "DELETE FROM sources WHERE member=%s AND deck_id=%s",
            (user.id, deck_id),
        )
        # Keep review history and its card references while removing the deck.
        user.db.execute(
            """UPDATE cards SET deck_id=%s,status='removed',version=version+1
            WHERE deck_id=%s AND member=%s""",
            (remaining["id"], deck_id, user.id),
        )
        user.db.execute(
            "DELETE FROM decks WHERE id=%s AND member=%s", (deck_id, user.id)
        )
    return {"ok": True}


@router.get("/cards")
def list_cards(
    user: User,
    deck_id: int | None = None,
    search: str = Query(default="", max_length=180),
    status: str = "",
    offset: int = Query(default=0, ge=0),
):
    return user.db.execute(
        """SELECT c.id,c.question,c.answer,c.status,c.criteria,c.visual,c.deck_id,c.due_at,
        c.version,c.source_url,c.excerpt,s.title AS source_title,
        s.status='revoked' AS revoked, count(*) OVER() AS total
        FROM cards c LEFT JOIN sources s ON s.id=c.source_id
        WHERE c.member=%s AND c.status NOT IN ('removed','replaced')
        AND (%s::int IS NULL OR c.deck_id=%s)
        AND (strpos(lower(c.question || ' ' || c.answer),lower(%s))>0)
        AND (CASE %s WHEN 'new' THEN c.memory IS NULL AND c.status='active' AND s.status IS DISTINCT FROM 'revoked'
            WHEN 'due' THEN c.due_at<=now() AND c.status='active' AND s.status IS DISTINCT FROM 'revoked'
            WHEN 'paused' THEN c.status IN ('paused','conflict') OR s.status='revoked'
            WHEN 'active' THEN c.status='active' AND s.status IS DISTINCT FROM 'revoked' ELSE true END)
        ORDER BY c.created_at DESC,c.id DESC LIMIT 40 OFFSET %s""",
        (user.id, deck_id, deck_id, search.strip(), status, offset),
    ).fetchall()


@router.post("/cards")
def create_card(body: CardEdit, user: User):
    with user.db.transaction():
        user.lock()
        get_deck(user, body.deck_id)
        return user.db.execute(
            """INSERT INTO cards(member,deck_id,question,answer,criteria)
               VALUES (%s,%s,%s,%s,%s) RETURNING id""",
            (user.id, body.deck_id, body.question, body.answer, body.criteria),
        ).fetchone()


@router.put("/cards/{card_id}")
def edit_card(card_id: int, body: CardEdit, user: User):
    with user.db.transaction():
        user.lock()
        get_deck(user, body.deck_id)
        row = user.db.execute(
            """UPDATE cards SET deck_id=%s,question=%s,answer=%s,criteria=%s,
                visual=CASE WHEN %s THEN NULL ELSE visual END,
                memory=CASE WHEN %s THEN NULL ELSE memory END,
                due_at=CASE WHEN %s THEN NULL ELSE due_at END,version=version+1
                WHERE id=%s AND member=%s AND version=%s AND status IN ('active','paused')
                RETURNING id,version""",
            (
                body.deck_id,
                body.question,
                body.answer,
                body.criteria,
                body.remove_visual,
                body.reset,
                body.reset,
                card_id,
                user.id,
                body.version,
            ),
        ).fetchone()
        if not row:
            raise HTTPException(409, "stale_card")
        user.db.execute(
            "UPDATE proposals SET status='stale' WHERE target=%s AND status='pending'",
            (card_id,),
        )
        return row


@router.patch("/cards/{card_id}")
def change_status(card_id: int, body: CardStatus, user: User):
    with user.db.transaction():
        user.lock()
        result = user.db.execute(
            """UPDATE cards SET status=%s,version=version+1 WHERE id=%s AND
            member=%s AND version=%s AND status IN ('active','paused') RETURNING id""",
            (body.status, card_id, user.id, body.version),
        ).fetchone()
        if not result:
            raise HTTPException(409, "stale_card")
        user.db.execute(
            """UPDATE proposals SET status='stale' WHERE member=%s AND target=%s
            AND status='pending'""",
            (user.id, card_id),
        )
        return result


@router.post("/cards/remove")
def remove_cards(body: CardRemoval, user: User):
    ids = [card.id for card in body.cards]
    versions = [card.version for card in body.cards]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "invalid_fields")
    db = user.db
    with db.transaction():
        user.lock()
        updated = db.execute(
            """UPDATE cards c SET status='removed',version=c.version+1
            FROM unnest(%s::int[], %s::int[]) AS chosen(id, version)
            WHERE c.member=%s AND c.id=chosen.id AND c.version=chosen.version
            AND c.status IN ('active','paused','conflict')""",
            (ids, versions, user.id),
        )
        if updated.rowcount != len(ids):
            raise HTTPException(409, "stale_selection")
        db.execute(
            """UPDATE proposals SET status='stale' WHERE member=%s AND status='pending'
            AND target=ANY(%s)""",
            (user.id, ids),
        )
    return {"removed": len(ids)}
