import hashlib
import hmac
import json
import os
import secrets
from time import time

from fastapi import APIRouter, HTTPException, Request

from backend.auth import DB, User, decrypt, digest, encrypt

from .connection import credentials, origin
from .pages import page_id

router = APIRouter()


@router.post("/webhook/setup")
def begin_webhook(request: Request, user: User):
    if os.getenv("NOTION_WEBHOOK_SECRET"):
        return {"configured": True}
    with user.db.transaction():
        user.lock()
        kind, token = credentials(user)
        if kind == "mcp":
            raise HTTPException(409, "webhook_disabled")
        nonce = secrets.token_urlsafe(32)
        token["verification"] = {"digest": digest(nonce), "expires": time() + 900}
        user.db.execute(
            "UPDATE connections SET credentials=%s WHERE member=%s",
            (encrypt(token), user.id),
        )
    return {"url": origin(request) + "/api/notion/webhook?setup=" + nonce}


@router.post("/webhook/verify")
def take_webhook_code(user: User):
    with user.db.transaction():
        user.lock()
        _, token = credentials(user)
        pending = token.pop("verification", None)
        if not pending or pending["expires"] < time() or "value" not in pending:
            raise HTTPException(409, "webhook_waiting")
        token["webhook_secret"] = pending["value"]
        user.db.execute(
            "UPDATE connections SET credentials=%s WHERE member=%s",
            (encrypt(token), user.id),
        )
    return {"code": pending["value"]}


def receive_verification(db, setup, code):
    # This installation has one account. Only its active, short-lived setup
    # link may accept a challenge. A challenge cannot authorize a page event.
    with db.transaction():
        row = db.execute(
            "SELECT credentials FROM connections WHERE member=1 FOR UPDATE"
        ).fetchone()
        if not row:
            raise HTTPException(404, "webhook_disabled")
        token = decrypt(row["credentials"])
        pending = token.get("verification")
        if (
            not pending
            or pending["expires"] < time()
            or "value" in pending
            or not hmac.compare_digest(pending["digest"], digest(setup))
            or not isinstance(code, str)
            or not 1 <= len(code) <= 512
        ):
            raise HTTPException(403, "invalid_signature")
        pending["value"] = code
        db.execute(
            "UPDATE connections SET credentials=%s WHERE member=1", (encrypt(token),)
        )


@router.post("/webhook")
async def webhook(request: Request, db: DB, setup: str = ""):
    raw = await request.body()
    if setup and not request.headers.get("X-Notion-Signature"):
        try:
            data = json.loads(raw)
        except ValueError as exc:
            raise HTTPException(400, "invalid_request") from exc
        if not isinstance(data, dict) or set(data) != {"verification_token"}:
            raise HTTPException(403, "invalid_signature")
        receive_verification(db, setup, data["verification_token"])
        return {"ok": True}
    secret = os.getenv("NOTION_WEBHOOK_SECRET")
    if not secret:
        row = db.execute(
            "SELECT credentials FROM connections WHERE member=1"
        ).fetchone()
        if row:
            secret = decrypt(row["credentials"]).get("webhook_secret")
    if not secret:
        raise HTTPException(404, "webhook_disabled")
    expected = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, request.headers.get("X-Notion-Signature", "")):
        raise HTTPException(403, "invalid_signature")
    payload = json.loads(raw)
    entity = payload.get("entity", {})
    if entity.get("type") == "page":
        db.execute(
            """UPDATE sources SET changed=true WHERE external_id=%s AND provider='notion' AND status<>'revoked'""",
            (page_id(entity["id"]),),
        )
    return {"ok": True}
