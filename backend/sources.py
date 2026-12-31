import hmac
import json
import os
import re
from datetime import timedelta
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import Field, ValidationError

from backend import ai
from backend.auth import DB, Member, User, digest
from backend.charts import Exercise, exercise
from backend.connectors import Page, display_excerpt, text_passages, web
from backend.connectors.notion.client import Notion
from backend.connectors.notion.images import load_images
from backend.connectors.notion.pages import page_id
from backend.db import utc_now
from backend.library import get_deck
from backend.models import Draft, Payload, Title

router = APIRouter(prefix="/api")
DRAFT_LIMIT = 16


class SourceInput(Payload):
    deck_id: int
    title: Title


class NotionInput(SourceInput):
    provider: Literal["notion"]
    external_id: str = Field(max_length=650)
    include_children: bool = False


class TextInput(SourceInput):
    provider: Literal["text"]
    text: str = Field(max_length=60000)


class NoteInput(SourceInput):
    provider: Literal["web", "obsidian"]
    external_id: str = Field(min_length=1, max_length=2048)
    text: str = Field(max_length=60000)
    previous_revision: str | None = Field(default=None, max_length=64)


class PdfPage(Payload):
    number: int = Field(strict=True, ge=1)
    text: str = Field(min_length=1, max_length=60000)


class PdfInput(SourceInput):
    provider: Literal["pdf"]
    pages: list[PdfPage] = Field(min_length=1, max_length=100)

    def to_page(self) -> Page:
        if sum(len(p.text) for p in self.pages) > 60000:
            raise HTTPException(422, "source_large")
        numbers = [p.number for p in self.pages]
        if numbers != sorted(set(numbers)):
            raise HTTPException(422, "invalid_fields")
        passages = [
            passage
            for p in self.pages
            for passage in text_passages(p.text, f"pdf:{p.number}:")
        ]
        return Page(self.title, passages, "")


class WebLink(Payload):
    url: str = Field(min_length=1, max_length=2048)


class Resolution(Payload):
    ids: list[int] = Field(min_length=1, max_length=100)
    accept: bool
    edit: Draft | None = None


class ApiGeneration(Payload):
    revision: str
    previous_generation: UUID | None
    include_images: bool = Field(strict=True)


def get_source(user: Member, source_id: int):
    source = user.db.execute(
        "SELECT * FROM sources WHERE id=%s AND member=%s", (source_id, user.id)
    ).fetchone()
    if not source:
        raise HTTPException(404, "source_missing")
    return source


def revision(page: Page):
    if len(page.passages) > 600 or sum(len(b["text"]) for b in page.passages) > 60000:
        raise HTTPException(422, "source_large")
    return digest(json.dumps(page.passages, sort_keys=True, ensure_ascii=False))


def find_source(user, provider, uid):
    return user.db.execute(
        """SELECT * FROM sources WHERE member=%s AND provider=%s
        AND external_id=%s""",
        (user.id, provider, uid),
    ).fetchone()


@router.get("/sources")
def sources(user: User):
    db = user.db
    connection = db.execute(
        "SELECT workspace,kind FROM connections WHERE member=%s", (user.id,)
    ).fetchone()
    material = db.execute(
        """SELECT s.id,s.deck_id,s.title,s.provider,s.url,s.status,s.changed,s.checked_at,
        CASE WHEN s.provider='obsidian' THEN s.external_id END AS path,
        s.revision,s.generation_id,
        coalesce(s.generation_started_at > now()-interval '5 minutes',false) AS generating,
        CASE WHEN s.generation_started_at <= now()-interval '5 minutes' THEN 'provider_timeout'
             ELSE s.generation_error END AS generation_error,
        jsonb_array_length(jsonb_path_query_array(s.passages, '$[*].image')) AS images,
        (SELECT count(*) FROM cards c WHERE c.source_id=s.id AND c.status IN ('active','paused','conflict')) AS cards,
        (SELECT count(*) FROM proposals p WHERE p.source_id=s.id AND p.status='pending') AS pending
        FROM sources s WHERE s.member=%s ORDER BY s.id DESC""",
        (user.id,),
    ).fetchall()
    drafts = db.execute(
        """SELECT p.id,p.question,p.answer,p.criteria,p.visual,p.reason,p.excerpt,p.action,
        p.source_id,p.source_ref,s.title,s.url,s.deck_id,c.question AS previous
        FROM proposals p JOIN sources s ON s.id=p.source_id
        LEFT JOIN cards c ON p.target=c.id
        WHERE p.member=%s AND p.status='pending' AND s.status<>'revoked' AND NOT s.changed
        ORDER BY p.id DESC""",
        (user.id,),
    ).fetchall()
    for draft in drafts:
        draft["excerpt"] = display_excerpt(draft.pop("source_ref"), draft["excerpt"])
    return {"sources": material, "proposals": drafts, "connection": connection}


@router.post("/sources/web/preview")
def preview_web(body: WebLink, user: User):
    return web.preview(body.url)


@router.post("/sources")
def add_source(
    user: User,
    body: Annotated[
        NotionInput | TextInput | NoteInput | PdfInput, Body(discriminator="provider")
    ],
):
    uid = None
    previous = None
    traverse = False
    if body.provider == "notion":
        get_deck(user, body.deck_id)
        uid = page_id(body.external_id)
        traverse = body.include_children
        if traverse:
            previous = find_source(user, body.provider, uid)
        page = Notion(user).read(uid)
    elif body.provider == "pdf":
        page = body.to_page()
    else:
        url = ""
        if body.provider == "web":
            uid = url = str(web.web_url(body.external_id))
        elif body.provider == "obsidian":
            uid = body.external_id
            if (
                not uid.lower().endswith(".md")
                or "\\" in uid
                or any(not part or part.startswith(".") for part in uid.split("/"))
                or len(uid.encode()) > 2048
                or "\x00" in uid
            ):
                raise HTTPException(422, "invalid_fields")
        page = Page(body.title, text_passages(body.text), url)
    if "\x00" in page.title or any("\x00" in p["text"] for p in page.passages):
        raise HTTPException(422, "invalid_fields")
    if not page.passages and not traverse:
        raise HTTPException(422, "source_children" if page.children else "source_empty")
    rev = revision(page)
    if body.provider == "pdf":
        uid = rev
    with user.db.transaction():
        user.lock()
        get_deck(user, body.deck_id)
        if (
            body.provider == "notion"
            and not user.db.execute(
                "SELECT 1 FROM connections WHERE member=%s", (user.id,)
            ).fetchone()
        ):
            raise HTTPException(409, "notion_disconnected")
        if body.provider in ("pdf", "web", "obsidian"):
            existing = find_source(user, body.provider, uid)
            if (
                existing
                and existing["revision"] == rev
                and (body.provider == "pdf" or existing["title"] == page.title)
            ):
                return {"id": existing["id"], "added": False, "changed": False}
            if (
                body.provider != "pdf"
                and (existing["revision"] if existing else None)
                != body.previous_revision
            ):
                raise HTTPException(409, "source_changed")
            if existing:
                store_page(user, existing, page, rev)
                return {"id": existing["id"], "added": False, "changed": True}
        elif traverse:
            existing = find_source(user, body.provider, uid)
            if existing or not page.passages:
                if existing:
                    if existing["revision"] != rev and (
                        not previous or previous["revision"] != existing["revision"]
                    ):
                        raise HTTPException(409, "source_changed")
                    store_page(user, existing, page, rev)
                return {
                    "id": existing["id"] if page.passages else None,
                    "children": page.children,
                    "added": False,
                }
        saved = user.db.execute(
            """INSERT INTO sources(member,deck_id,provider,external_id,title,passages,revision,url,checked_at)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,now()) RETURNING id""",
            (
                user.id,
                body.deck_id,
                body.provider,
                uid,
                page.title,
                Jsonb(page.passages),
                rev,
                page.url or None,
            ),
        ).fetchone()
        if traverse:
            return {**saved, "children": page.children, "added": True}
        if body.provider in ("pdf", "web", "obsidian"):
            return {**saved, "added": True, "changed": False}
        return saved


def active_source(user, source_id):
    source = get_source(user, source_id)
    if source["status"] == "revoked":
        raise HTTPException(403, "notion_access")
    return source


@router.get("/sources/{source_id}/passages")
def passages(source_id: int, user: User):
    source = active_source(user, source_id)
    items = {
        p["id"]: {"text": p["text"], "cards": [], "suggestions": []}
        for p in source["passages"]
    }
    refs = user.db.execute(
        """SELECT question,source_ref,excerpt,'cards' AS kind FROM cards
        WHERE source_id=%s AND member=%s AND status IN ('active','paused','conflict')
        UNION ALL SELECT question,source_ref,excerpt,'suggestions' FROM proposals
        WHERE source_id=%s AND member=%s AND status='pending' AND revision=%s""",
        (source_id, user.id, source_id, user.id, source["revision"]),
    ).fetchall()
    for ref in refs:
        item = items.get(ref["source_ref"])
        if item and item["text"][:2400] == ref["excerpt"]:
            item[ref["kind"]].append(ref["question"])
    for reference, item in items.items():
        item["text"] = display_excerpt(reference, item["text"])
    return list(items.values())


def refresh_source(user: Member, source_id: int):
    source = get_source(user, source_id)
    if source["provider"] != "notion":
        raise HTTPException(400, "not_notion")
    try:
        page = Notion(user).read(source["external_id"])
        new_rev = revision(page)
    except HTTPException as exc:
        if exc.detail in ("notion_access", "notion_disconnected"):
            with user.db.transaction():
                user.lock()
                user.db.execute(
                    "UPDATE sources SET status='revoked',checked_at=now() WHERE member=%s AND id=%s",
                    (user.id, source_id),
                )
        raise
    with user.db.transaction():
        user.lock()
        live = get_source(user, source_id)
        if live["revision"] != source["revision"]:
            raise HTTPException(409, "source_changed")
        if not user.db.execute(
            "SELECT 1 FROM connections WHERE member=%s", (user.id,)
        ).fetchone():
            raise HTTPException(409, "notion_disconnected")
        return store_page(user, live, page, new_rev)


def store_page(user, source, page, new_rev):
    source_id = source["id"]
    changed = source["revision"] != new_rev
    if changed:
        invalidate_drafts(user, source_id)
    if not page.passages:
        next_status = "empty"
    else:
        next_status = "pending" if changed else source["status"]
        if next_status == "revoked":
            processed = user.db.execute(
                "SELECT 1 FROM proposals WHERE member=%s AND source_id=%s AND revision=%s LIMIT 1",
                (user.id, source_id, new_rev),
            ).fetchone()
            next_status = "ready" if processed else "pending"
    user.db.execute(
        """UPDATE sources SET title=%s,revision=%s,passages=%s,
        checked_at=now(),changed=false,status=%s,
        generation_started_at=CASE WHEN %s THEN NULL ELSE generation_started_at END,
        generation_error=CASE WHEN %s THEN NULL ELSE generation_error END
        WHERE id=%s AND member=%s""",
        (
            page.title,
            new_rev,
            Jsonb(page.passages),
            next_status,
            changed,
            changed,
            source_id,
            user.id,
        ),
    )
    return changed, next_status


def invalidate_drafts(user, source_id):
    user.db.execute(
        """UPDATE cards SET status='paused', version=version+1
        WHERE member=%s AND source_id=%s AND status='conflict'""",
        (user.id, source_id),
    )
    user.db.execute(
        "UPDATE proposals SET status='stale' WHERE source_id=%s AND member=%s AND status='pending'",
        (source_id, user.id),
    )


@router.post("/sources/{source_id}/sync")
def sync(source_id: int, user: User):
    changed, status = refresh_source(user, source_id)
    if status == "empty":
        return {"changed": changed, "empty": True}
    return {"changed": changed}


@router.delete("/sources/{source_id}")
def remove_source(source_id: int, user: User, keep: bool = True):
    with user.db.transaction():
        user.lock()
        get_source(user, source_id)
        user.db.execute(
            """UPDATE cards SET source_id=NULL,excerpt=NULL,source_ref=NULL,source_url=NULL,
            status=CASE WHEN NOT %s THEN 'removed' WHEN status='conflict' THEN 'paused' ELSE status END,
            version=version+1 WHERE member=%s AND source_id=%s""",
            (keep, user.id, source_id),
        )
        user.db.execute(
            "DELETE FROM sources WHERE id=%s AND member=%s", (source_id, user.id)
        )
    return {"ok": True}


def keywords(text):
    return {word for word in re.findall(r"\w{4,}", text.lower())}


def context(user: Member, source, image_ids):
    cards = user.db.execute(
        """SELECT 'c'||id AS id, question, answer, criteria, visual, source_id,version
        FROM cards WHERE member=%s AND status IN ('active','paused','conflict') AND NOT EXISTS (SELECT 1 FROM sources s WHERE s.id=cards.source_id AND s.status='revoked')
        UNION ALL SELECT 'p'||id, question, answer, criteria, visual, source_id, NULL
        FROM proposals WHERE member=%s AND status='pending' AND NOT EXISTS
        (SELECT 1 FROM sources s WHERE s.id=proposals.source_id
          AND (s.status='revoked' OR s.changed))""",
        (user.id, user.id),
    ).fetchall()
    terms = keywords(" ".join(item["text"] for item in source["passages"]))

    def rank(card):
        related = keywords(card["question"] + " " + card["answer"])
        return (
            card["source_id"] == source["id"],
            len(terms & related) / max(len(related), 1),
        )

    cards.sort(key=lambda row: (rank(row), row["id"]), reverse=True)
    selected = cards[:45]
    targets = {
        row["id"]: row
        for row in selected
        if row["source_id"] == source["id"] and row["id"].startswith("c")
    }
    references = [
        {"id": item["id"], "text": item["text"]}
        for item in source["passages"]
        if "image" not in item or item["id"] in image_ids
    ]
    data = {
        "language": user.profile["study_language"],
        "passages": references,
        "cards": [
            {
                "id": row["id"],
                "question": row["question"],
                "answer": row["answer"][:1000],
                "editable": row["id"] in targets,
                "criteria": row["criteria"][:5],
                **({"visual": row["visual"]} if row["visual"] else {}),
            }
            for row in selected
        ],
        "limit": DRAFT_LIMIT,
    }
    # Deduplicate against the full library, but only accept changes to cards
    # that were actually shown to the generator.
    return data, targets, {row["question"].strip().casefold() for row in cards}


def manual_batch(source):
    decisions = []
    for block in source["passages"]:
        text = block["text"].strip().removeprefix("- ")
        if "::" in text and "image" not in block:
            question, answer = text.split("::", 1)
            if question.strip() and answer.strip():
                decisions.append(
                    ai.Decision(
                        action="create",
                        source=block["id"],
                        target=None,
                        reason="Imported from text",
                        draft=ai.Generated(
                            question=question.strip(),
                            answer=answer.strip(),
                            criteria=[],
                            illustration=None,
                        ),
                    )
                )
    if not decisions:
        raise HTTPException(422, "pairs_required")
    if len(decisions) > 100:
        raise HTTPException(422, "pairs_large")
    return ai.Batch(decisions=decisions)


def apply_batch(
    user: Member,
    source: dict,
    batch: ai.Batch,
    *,
    snapshot: dict,
    limit: int,
    image_ids,
    generation_id: UUID,
):
    db = user.db
    with db.transaction():
        user.lock()
        live = db.execute(
            "SELECT * FROM sources WHERE member=%s AND id=%s FOR UPDATE",
            (user.id, source["id"]),
        ).fetchone()
        if not live:
            raise HTTPException(404, "source_missing")
        if live["status"] == "revoked":
            raise HTTPException(403, "notion_access")
        if generation_id != live["generation_id"]:
            raise HTTPException(409, "generation_changed")
        if live["revision"] != source["revision"] or live["changed"]:
            raise HTTPException(409, "source_changed")
        if live["status"] == "empty":
            return {"added": 0}
        blocks = {
            r["id"]: r
            for r in live["passages"]
            if "image" not in r or r["id"] in image_ids
        }
        data, current, seen = context(user, live, image_ids)
        targets = set()
        added = 0
        for decision in batch.decisions:
            if decision.action == "skip":
                continue
            block = blocks.get(decision.source)
            if not block:
                raise HTTPException(422, "invalid_evidence")
            target = None
            old = None
            action = decision.action
            if action in ("revise", "flag"):
                old = snapshot.get(decision.target)
                if not old:
                    raise HTTPException(422, "invalid_evidence")
                target = int(old["id"][1:])
                if old != current.get(decision.target):
                    raise HTTPException(409, "stale_card")
                if target in targets:
                    continue
                targets.add(target)
            visual = None
            if isinstance(decision.draft, Exercise):
                content = exercise(
                    decision.draft.exercise.model_dump(), data["language"], 0
                )
                visual = content.pop("visual")
                draft = Draft.model_validate(content)
            elif decision.draft:
                try:
                    draft = Draft.model_validate(
                        decision.draft.model_dump(exclude={"illustration"})
                    )
                except ValidationError as exc:
                    raise HTTPException(422, "proposal_invalid") from exc
                if decision.draft.illustration:
                    visual = {
                        "side": "answer",
                        "chart": decision.draft.illustration.model_dump(),
                        "language": data["language"],
                    }
            elif action == "flag":
                visual = old["visual"]
                draft = Draft(
                    question=old["question"],
                    answer=old["answer"],
                    criteria=old["criteria"],
                )
            else:
                raise HTTPException(422, "proposal_invalid")
            key = draft.question.strip().casefold()
            if not target and key in seen:
                continue
            seen.add(key)
            if added >= limit:
                break
            version = old["version"] if old else None
            if action == "flag":
                version = db.execute(
                    """UPDATE cards SET status='conflict',version=version+1
                    WHERE member=%s AND id=%s RETURNING version""",
                    (user.id, target),
                ).fetchone()["version"]
                action = "replace" if decision.draft else "flag"
            db.execute(
                """INSERT INTO proposals(member,source_id,revision,action,target,target_version,
                question,answer,criteria,excerpt,source_ref,reason,visual)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (
                    user.id,
                    source["id"],
                    live["revision"],
                    action,
                    target,
                    version,
                    draft.question,
                    draft.answer,
                    draft.criteria,
                    block["text"][:2400],
                    block["id"],
                    decision.reason[:800],
                    Jsonb(visual) if visual else None,
                ),
            )
            added += 1
        db.execute(
            "UPDATE sources SET status='ready' WHERE id=%s AND member=%s",
            (source["id"], user.id),
        )
    return {"added": added}


@router.post("/sources/{source_id}/generate")
def generate(
    source_id: int,
    user: User,
    method: Literal["manual", "ai"] = "ai",
    confirmation: ApiGeneration | None = None,
):
    source = active_source(user, source_id)
    if source["changed"] or (
        confirmation and source["revision"] != confirmation.revision
    ):
        raise HTTPException(409, "source_changed")
    if source["status"] == "empty" or (
        source["status"] == "ready" and not confirmation
    ):
        return {"added": 0}
    if confirmation:
        if method != "ai":
            raise HTTPException(422, "invalid_fields")
        if not user.key():
            raise HTTPException(422, "key_required")
        if source["generation_id"] != confirmation.previous_generation:
            raise HTTPException(409, "generation_changed")
    elif method == "ai":
        raise HTTPException(409, "generation_confirmation")
    # Consume the previous generation ID even when the provider fails. A stale
    # modal, a double click or a delayed replay cannot cause a second charge.
    claim = user.db.execute(
        """UPDATE sources SET generation_started_at=now(),generation_error=NULL,
        generation_id=gen_random_uuid()
        WHERE member=%s AND id=%s AND status=%s AND NOT changed AND revision=%s
        AND generation_id IS NOT DISTINCT FROM %s
        AND (generation_started_at IS NULL OR generation_started_at <= now()-interval '5 minutes')
        RETURNING generation_id""",
        (
            user.id,
            source_id,
            source["status"],
            source["revision"],
            source["generation_id"],
        ),
    ).fetchone()
    if not claim:
        current = active_source(user, source_id)
        if current["revision"] != source["revision"] or current["changed"]:
            raise HTTPException(409, "source_changed")
        if current["status"] in ("ready", "empty") and not confirmation:
            return {"added": 0}
        raise HTTPException(409, "generation_busy")
    error = "generation_failed"
    try:
        deadline = monotonic() + 265
        images = (
            load_images(user, source)
            if confirmation and confirmation.include_images
            else {}
        )
        data, snapshot, _ = context(user, source, images)
        if not data["passages"]:
            raise HTTPException(422, "source_empty")
        if method == "manual":
            batch = manual_batch(source)
            limit = 100
        else:
            # A slow MCP fetch may overlap a source edit or access revocation.
            live = active_source(user, source_id)
            if (
                live["revision"] != source["revision"]
                or live["changed"]
                or live["generation_id"] != claim["generation_id"]
            ):
                raise HTTPException(409, "source_changed")
            remaining = deadline - monotonic()
            if remaining < 30:
                raise HTTPException(504, "notion_unavailable")
            batch = ai.draft_cards(user, data, images, remaining)
            limit = data["limit"]
        result = apply_batch(
            user,
            source,
            batch,
            snapshot=snapshot,
            limit=limit,
            image_ids=images,
            generation_id=claim["generation_id"],
        )
        error = None
        return result
    except HTTPException as exc:
        error = exc.detail
        raise
    finally:
        user.db.execute(
            """UPDATE sources SET generation_started_at=NULL,generation_error=%s
            WHERE member=%s AND id=%s AND generation_id=%s AND revision=%s""",
            (
                error if confirmation else None,
                user.id,
                source_id,
                claim["generation_id"],
                source["revision"],
            ),
        )


@router.post("/proposals/resolve")
def resolve(body: Resolution, user: User):
    if body.edit and (len(body.ids) != 1 or not body.accept):
        raise HTTPException(422, "invalid_fields")
    with user.db.transaction():
        user.lock()
        for key in dict.fromkeys(body.ids):
            row = user.db.execute(
                """SELECT p.*,s.deck_id,s.passages,s.url FROM proposals p JOIN sources s
                ON s.id=p.source_id AND s.revision=p.revision WHERE p.member=%s AND p.id=%s
                AND p.status='pending' AND s.status<>'revoked' AND NOT s.changed""",
                (user.id, key),
            ).fetchone()
            if not row:
                raise HTTPException(409, "source_changed")
            target = row["target"]
            if body.accept:
                if row["action"] == "flag" and not body.edit:
                    raise HTTPException(409, "conflict_edit")
                draft = body.edit or Draft(
                    question=row["question"],
                    answer=row["answer"],
                    criteria=row["criteria"],
                )
                passage = next(
                    p for p in row["passages"] if p["id"] == row["source_ref"]
                )
                args = (
                    draft.question,
                    draft.answer,
                    draft.criteria,
                    (
                        Jsonb(row["visual"])
                        if row["visual"] and not draft.remove_visual
                        else None
                    ),
                    row["source_id"],
                    row["excerpt"],
                    row["source_ref"],
                    passage.get("url", row["url"]),
                )
                if row["action"] == "revise":
                    updated = user.db.execute(
                        """UPDATE cards SET question=%s,answer=%s,criteria=%s,visual=%s,source_id=%s,
                        excerpt=%s,source_ref=%s,source_url=%s,version=version+1
                        WHERE member=%s AND id=%s AND version=%s RETURNING id""",
                        (*args, user.id, target, row["target_version"]),
                    ).fetchone()
                    if not updated:
                        raise HTTPException(409, "stale_card")
                else:
                    if target:
                        updated = user.db.execute(
                            """UPDATE cards SET status='replaced', version=version+1
                            WHERE member=%s AND id=%s AND version=%s RETURNING id""",
                            (user.id, target, row["target_version"]),
                        ).fetchone()
                        if not updated:
                            raise HTTPException(409, "stale_card")
                    user.db.execute(
                        """INSERT INTO cards(question,answer,criteria,visual,source_id,excerpt,
                        source_ref,source_url,member,deck_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        (*args, user.id, row["deck_id"]),
                    )
            elif row["action"] in ("flag", "replace"):
                user.db.execute(
                    """UPDATE cards SET status='active',version=version+1
                    WHERE member=%s AND id=%s AND status='conflict'""",
                    (user.id, target),
                )
            user.db.execute(
                "UPDATE proposals SET status=%s WHERE id=%s",
                ("approved" if body.accept else "dismissed", key),
            )
    return {"ok": True}


@router.get("/cron")
def reconcile(request: Request, db: DB):
    secret = os.getenv("CRON_SECRET")
    if not secret or not hmac.compare_digest(
        "Bearer " + secret, request.headers.get("Authorization", "")
    ):
        raise HTTPException(401, "login_required")
    db.execute("DELETE FROM attempts WHERE created_at < now()-interval '1 day'")
    db.execute("DELETE FROM oauth_states WHERE expires_at < now()")
    member = db.execute("SELECT * FROM members WHERE sync_days>0").fetchone()
    if not member:
        return {"synced": 0}
    user = Member(db, member)
    rows = db.execute(
        """SELECT id FROM sources WHERE member=%s AND provider='notion'
        AND (status<>'revoked' OR changed) AND (changed OR checked_at<=%s) ORDER BY checked_at NULLS FIRST LIMIT 12""",
        (user.id, utc_now() - timedelta(days=member["sync_days"])),
    ).fetchall()
    synced = 0
    errors = 0
    # A scheduled sync must never trigger a paid generation.
    deadline = monotonic() + 75
    for row in rows:
        if monotonic() >= deadline:
            break
        try:
            refresh_source(user, row["id"])
            synced += 1
        except HTTPException:
            errors += 1
    return {"synced": synced, "errors": errors}
