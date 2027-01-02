from datetime import UTC, date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, HTTPException
from fsrs import Card, Rating, Scheduler
from psycopg.types.json import Jsonb

from backend import ai
from backend.auth import User, decrypt, encrypt
from backend.charts import prepare_review
from backend.connectors import display_excerpt
from backend.db import utc_now
from backend.models import Check, Queue, RatingRequest, ReviewChat, ReviewLimit, Undo

router = APIRouter(prefix="/api")
ELIGIBLE = """c.status='active' AND NOT EXISTS(
    SELECT 1 FROM sources s WHERE s.id=c.source_id AND s.status='revoked')"""


def day_start(now: datetime, zone: str) -> datetime:
    return now.astimezone(ZoneInfo(zone)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )


def daily_counts(user: User, since: datetime):
    return user.db.execute(
        """SELECT count(*) AS today, count(*) FILTER (WHERE prior IS NULL) AS new_today
        FROM reviews WHERE member=%s AND reviewed_at>=%s AND undone_at IS NULL""",
        (user.id, since),
    ).fetchone()


def check_review_limits(user: User, now: datetime, infinite_on: date | None) -> bool:
    """Enforce the question limit and return whether a new card is allowed."""
    midnight = day_start(now, user.profile["timezone"])
    usage = daily_counts(user, midnight)
    reached = usage["today"] >= user.profile["review_limit"]
    if infinite_on is not None:
        if not reached or infinite_on != midnight.date():
            raise HTTPException(409, "infinite_unavailable")
    elif reached:
        raise HTTPException(409, "review_limit")
    return usage["new_today"] < user.profile["daily_limit"]


def outcomes(row: dict, now: datetime, retention: int):
    scheduler = Scheduler(desired_retention=retention / 100, enable_fuzzing=False)
    prior = (
        Card.from_dict(row["memory"])
        if row["memory"]
        else Card(card_id=row["card_id"], due=now)
    )
    return {
        rating.value: scheduler.review_card(
            prior, rating, review_datetime=now.astimezone(UTC)
        )[0]
        for rating in Rating
    }


@router.get("/home")
def home(user: User):
    now = utc_now()
    midnight = day_start(now, user.profile["timezone"])
    usage = daily_counts(user, midnight)
    review_limit = user.profile["review_limit"]
    decks = user.db.execute(
        f"""SELECT d.id,d.title,d.color,
            count(c.id) FILTER (WHERE c.status NOT IN ('removed','replaced')) AS total,
            count(c.id) FILTER (WHERE c.usable AND c.due_at IS NULL) AS fresh,
            count(c.id) FILTER (WHERE c.usable AND c.due_at<=%s) AS due,
            count(c.id) FILTER (WHERE c.usable AND c.due_at<%s) AS late,
            count(c.id) FILTER (WHERE c.usable AND c.memory IS NOT NULL) AS learned,
            min(c.due_at) FILTER (WHERE c.usable AND c.due_at>%s) AS upcoming
        FROM decks d LEFT JOIN
        (SELECT c.*,({ELIGIBLE}) AS usable FROM cards c WHERE c.member=%s) c
        ON c.deck_id=d.id
        WHERE d.member=%s GROUP BY d.id ORDER BY d.id""",
        (now, midnight, now, user.id, user.id),
    ).fetchall()
    counts = user.db.execute(
        """SELECT
        (SELECT count(*) FROM proposals p JOIN sources s ON s.id=p.source_id WHERE p.member=%s AND p.status='pending' AND s.status<>'revoked' AND NOT s.changed) AS proposals,
        (SELECT count(*) FROM sources WHERE member=%s) AS sources""",
        (user.id, user.id),
    ).fetchone()
    recent = user.db.execute(
        """SELECT (reviewed_at AT TIME ZONE %s)::date AS day, count(*) AS total,
           count(*) FILTER (WHERE rating>1) AS correct FROM reviews
           WHERE member=%s AND undone_at IS NULL
           GROUP BY day ORDER BY day DESC""",
        (user.profile["timezone"], user.id),
    ).fetchall()
    today = midnight.date()
    start = today
    if recent and recent[0]["day"] != today:
        start -= timedelta(days=1)
    streak = 0
    for item in recent:
        if item["day"] != start - timedelta(days=streak):
            break
        streak += 1
    return {
        "decks": decks,
        "available": max(0, user.profile["daily_limit"] - usage["new_today"]),
        "remaining": max(0, review_limit - usage["today"]),
        "review_limit": review_limit,
        "today": usage["today"],
        "streak": streak,
        "days": [day for day in recent if (today - day["day"]).days < 30],
        "date": today,
        "now": now,
        **counts,
    }


@router.patch("/preferences/review-limit")
def save_review_limit(body: ReviewLimit, user: User):
    user.db.execute(
        "UPDATE members SET review_limit=%s WHERE id=%s", (body.review_limit, user.id)
    )
    return body


@router.get("/progress")
def progress(user: User):
    counts = user.db.execute(
        """SELECT rating,count(*) AS n FROM reviews WHERE member=%s
        AND undone_at IS NULL GROUP BY rating""",
        (user.id,),
    ).fetchall()
    upcoming = user.db.execute(
        f"""SELECT (due_at AT TIME ZONE %s)::date AS day,count(*) AS n FROM cards c
        WHERE c.member=%s AND {ELIGIBLE} AND due_at>=now() AND due_at<now()+interval '8 days'
        GROUP BY day ORDER BY day""",
        (user.profile["timezone"], user.id),
    ).fetchall()
    log = user.db.execute(
        """SELECT r.id, c.question, CASE WHEN c.status<>'removed' THEN d.title END AS title,
           r.rating,r.reviewed_at,
           r.version=c.version AND c.status='active' AS can_undo
           FROM reviews r JOIN cards c ON c.id=r.card_id JOIN decks d ON d.id=c.deck_id
           WHERE r.member=%s AND r.undone_at IS NULL ORDER BY r.id DESC LIMIT 10""",
        (user.id,),
    ).fetchall()
    return {"ratings": counts, "upcoming": upcoming, "recent": log}


@router.post("/review/next")
def next_card(body: Queue, user: User):
    with user.db.transaction():
        user.lock()
        now = utc_now()
        new_allowed = check_review_limits(user, now, body.infinite_on)
        next_row = user.db.execute(
            f"""SELECT c.id AS card_id,c.version,c.question,c.answer,c.criteria,c.visual,
            c.deck_id,d.title,d.color,
            c.memory IS NULL AS fresh
            FROM cards c JOIN decks d ON d.id=c.deck_id
            WHERE c.member=%s AND {ELIGIBLE}
            AND (%s::int IS NULL OR c.deck_id=%s) AND NOT(c.id=ANY(%s::int[]))
            AND (c.due_at<=%s OR (%s AND c.due_at IS NULL))
            ORDER BY CASE WHEN c.memory IS NULL THEN 3
                WHEN c.memory->>'state' IN ('1','3') THEN 1 ELSE 2 END,
                c.due_at NULLS LAST,c.id LIMIT 1""",
            (user.id, body.deck_id, body.deck_id, body.skip, now, new_allowed),
        ).fetchone()
        if not next_row:
            return None
        prepare_review(user.db, next_row)
        attempt = user.db.execute(
            """INSERT INTO attempts(member,card_id,version)
            VALUES (%s,%s,%s) RETURNING id""",
            (user.id, next_row["card_id"], next_row["version"]),
        ).fetchone()
        front = {
            key: next_row[key]
            for key in ("version", "question", "deck_id", "title", "color", "fresh")
        }
        if next_row["visual"] and next_row["visual"]["side"] == "question":
            front["visual"] = next_row["visual"]
        return {**front, "id": next_row["card_id"], "attempt": attempt["id"]}


def active_attempt(user: User, token: UUID):
    row = user.db.execute(
        f"""SELECT a.card_id,a.revealed_at,a.version,c.memory,c.due_at,
            c.question,c.answer,c.criteria,c.visual,c.source_url,c.source_ref,c.excerpt,s.title AS source_title
        FROM attempts a JOIN cards c ON c.id=a.card_id
        LEFT JOIN sources s ON s.id=c.source_id
        WHERE a.id=%s AND a.member=%s AND c.member=a.member AND c.version=a.version
        AND a.created_at>now()-interval '24 hours' AND {ELIGIBLE}""",
        (token, user.id),
    ).fetchone()
    if not row:
        raise HTTPException(409, "stale_card")
    prepare_review(user.db, row)
    row["excerpt"] = display_excerpt(row["source_ref"], row["excerpt"])
    return row


@router.post("/review/{attempt}/check")
def check(attempt: UUID, body: Check, user: User):
    row = active_attempt(user, attempt)
    verdict = None
    chat_token = None
    answer = body.answer.strip()
    if body.evaluate and answer:
        verdict = ai.grade(user, row, answer)
        if verdict.verdict == "uncertain" and not row["revealed_at"]:
            return {"clarify": True, "verdict": verdict}
        if verdict.verdict in ("incorrect", "partial"):
            # Bind the original answer and feedback to this attempt without storing them.
            chat_token = encrypt(
                {
                    "review_attempt": str(attempt),
                    "answer": answer,
                    "grade": verdict.model_dump(),
                }
            )
    with user.db.transaction():
        user.lock()
        row = active_attempt(user, attempt)
        now = utc_now()
        user.db.execute(
            "UPDATE attempts SET revealed_at=coalesce(revealed_at,%s) WHERE id=%s",
            (now, attempt),
        )
        previews = outcomes(row, now, user.profile["retention"])
    return {
        "answer": row["answer"],
        "visual": row["visual"],
        "criteria": row["criteria"],
        "excerpt": row["excerpt"],
        "source_url": row["source_url"],
        "source_title": row["source_title"],
        "verdict": verdict,
        "chat_token": chat_token,
        "intervals": {
            rating: max(1, int((state.due - now).total_seconds()))
            for rating, state in previews.items()
        },
    }


def revealed_attempt(user: User, attempt: UUID):
    row = active_attempt(user, attempt)
    if not row["revealed_at"]:
        raise HTTPException(409, "reveal_first")
    return row


@router.delete("/review/{attempt}/card")
def delete_review_card(attempt: UUID, user: User):
    db = user.db
    with db.transaction():
        user.lock()
        row = revealed_attempt(user, attempt)
        card = (user.id, row["card_id"])
        db.execute("DELETE FROM proposals WHERE member=%s AND target=%s", card)
        db.execute("DELETE FROM reviews WHERE member=%s AND card_id=%s", card)
        db.execute("DELETE FROM attempts WHERE member=%s AND card_id=%s", card)
        db.execute("DELETE FROM cards WHERE member=%s AND id=%s", card)
        # Previous ratings on this card may have counted toward today's limits.
        return home(user)


@router.post("/review/{attempt}/chat")
def chat(attempt: UUID, body: ReviewChat, user: User):
    row = revealed_attempt(user, attempt)
    try:
        graded = decrypt(body.token)
    except InvalidToken as exc:
        raise HTTPException(422, "invalid_fields") from exc
    if graded.get("review_attempt") != str(attempt):
        raise HTTPException(409, "stale_card")
    return ai.answer_follow_up(user, row, graded, body)


@router.post("/review/rate")
def rate(body: RatingRequest, user: User):
    db = user.db
    with db.transaction():
        user.lock()
        prior = db.execute(
            """SELECT id, rating, undone_at, result FROM reviews
             WHERE member=%s AND attempt_id=%s""",
            (user.id, body.attempt),
        ).fetchone()
        if prior:
            if prior["rating"] != body.rating or prior["undone_at"]:
                raise HTTPException(409, "stale_card")
            return {"review_id": prior["id"], "due": prior["result"]["due"]}
        row = revealed_attempt(user, body.attempt)
        now = utc_now()
        new_allowed = check_review_limits(user, now, body.infinite_on)
        if row["memory"] is None and not new_allowed:
            raise HTTPException(409, "daily_limit")
        state = outcomes(row, now, user.profile["retention"])[body.rating]
        data = Jsonb(state.to_dict())
        version = db.execute(
            """UPDATE cards SET version=version+1, memory=%s,due_at=%s
            WHERE member=%s AND id=%s AND version=%s RETURNING version""",
            (data, state.due, user.id, row["card_id"], row["version"]),
        ).fetchone()
        if not version:
            raise HTTPException(409, "stale_card")
        db.execute(
            """UPDATE proposals SET target_version=target_version+1 WHERE member=%s
            AND target=%s AND target_version=%s AND status='pending'""",
            (user.id, row["card_id"], row["version"]),
        )
        result = db.execute(
            """INSERT INTO reviews(member,attempt_id,card_id,rating,prior,result,version,reviewed_at)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (
                user.id,
                body.attempt,
                row["card_id"],
                body.rating,
                Jsonb(row["memory"]) if row["memory"] else None,
                data,
                version["version"],
                now,
            ),
        ).fetchone()
        return {"review_id": result["id"], "due": state.due}


@router.post("/review/undo")
def undo(body: Undo, user: User):
    db = user.db
    with db.transaction():
        user.lock()
        row = db.execute(
            """SELECT * FROM reviews WHERE member=%s AND undone_at IS NULL
            ORDER BY id DESC LIMIT 1""",
            (user.id,),
        ).fetchone()
        if not row or row["id"] != body.review_id:
            raise HTTPException(409, "cannot_undo")
        prior = row["prior"]
        restored = db.execute(
            """UPDATE cards SET memory=%s,due_at=%s,version=version+1
            WHERE member=%s AND id=%s AND version=%s AND status='active' RETURNING id""",
            (
                Jsonb(prior) if prior else None,
                prior["due"] if prior else None,
                user.id,
                row["card_id"],
                row["version"],
            ),
        ).fetchone()
        if not restored:
            raise HTTPException(409, "cannot_undo")
        db.execute(
            """UPDATE proposals SET target_version=target_version+1 WHERE member=%s
            AND target=%s AND target_version=%s AND status='pending'""",
            (user.id, row["card_id"], row["version"]),
        )
        db.execute("UPDATE reviews SET undone_at=now() WHERE id=%s", (body.review_id,))
        return {"card_id": row["card_id"]}
