import base64
import hashlib
import os
import secrets
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse

from backend.auth import DB, Member, User, current_member, decrypt, digest, encrypt
from backend.models import Key

router = APIRouter()

REST = "https://api.notion.com/v1"
MCP = "https://mcp.notion.com"
VERSION = "2026-12-01"


def origin(request: Request) -> str:
    if os.getenv("APP_ORIGIN"):
        return os.environ["APP_ORIGIN"].rstrip("/")
    if os.getenv("VERCEL_PROJECT_PRODUCTION_URL"):
        return "https://" + os.environ["VERCEL_PROJECT_PRODUCTION_URL"]
    return str(request.base_url).rstrip("/")


def request_json(method: str, url: str, **kwargs):
    try:
        response = httpx.request(method, url, timeout=18, **kwargs)
        if response.status_code in (401, 403, 404):
            raise HTTPException(403, "notion_access")
        if response.status_code == 429:
            raise HTTPException(429, "notion_limit")
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "notion_unavailable") from exc


def store_connection(user: Member, kind: str, token: dict):
    if not token.get("access_token"):
        raise HTTPException(502, "notion_unavailable")
    label = token.get("workspace_name") or "Notion"
    with user.db.transaction():
        user.lock()
        user.db.execute(
            """INSERT INTO connections(member,workspace,credentials,kind)
            VALUES (%s,%s,%s,%s) ON CONFLICT(member) DO UPDATE SET
            workspace=excluded.workspace, credentials=excluded.credentials,kind=excluded.kind,
            created_at=now()""",
            (user.id, label, encrypt(token), kind),
        )
        user.db.execute(
            """UPDATE sources SET changed=true WHERE member=%s AND provider='notion'""",
            (user.id,),
        )


@router.post("/connect")
def start(request: Request, user: User):
    callback = origin(request) + "/api/notion/callback"
    state = secrets.token_urlsafe(32)
    meta = {"redirect_uri": callback}
    if os.getenv("NOTION_CLIENT_ID") and os.getenv("NOTION_CLIENT_SECRET"):
        meta["kind"] = "rest"
        url = (
            REST
            + "/oauth/authorize?"
            + urlencode(
                {
                    "client_id": os.environ["NOTION_CLIENT_ID"],
                    "owner": "user",
                    "response_type": "code",
                    "redirect_uri": callback,
                    "state": state,
                }
            )
        )
    else:
        verifier = secrets.token_urlsafe(48)
        challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
            .decode()
            .rstrip("=")
        )
        client = request_json(
            "POST",
            MCP + "/register",
            json={
                "client_name": "Memoraize",
                "redirect_uris": [callback],
                "grant_types": ["authorization_code", "refresh_token"],
                "response_types": ["code"],
                "token_endpoint_auth_method": "none",
            },
        )
        if not client.get("client_id"):
            raise HTTPException(502, "notion_unavailable")
        meta.update(kind="mcp", client_id=client["client_id"], verifier=verifier)
        url = (
            MCP
            + "/authorize?"
            + urlencode(
                {
                    "client_id": client["client_id"],
                    "response_type": "code",
                    "state": state,
                    "redirect_uri": callback,
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                    "resource": MCP + "/mcp",
                    "scope": "default",
                }
            )
        )
    user.db.execute(
        "DELETE FROM oauth_states WHERE member=%s OR expires_at<=now()", (user.id,)
    )
    user.db.execute(
        """INSERT INTO oauth_states(digest,member,verifier,expires_at)
           VALUES (%s,%s,%s,now()+interval '15 minutes')""",
        (digest(state), user.id, encrypt(meta)),
    )
    return {"url": url}


def exchange(kind: str, params: dict):
    if kind == "mcp":
        return request_json(
            "POST", MCP + "/token", data={**params, "resource": MCP + "/mcp"}
        )
    return request_json(
        "POST",
        REST + "/oauth/token",
        auth=(os.environ["NOTION_CLIENT_ID"], os.environ["NOTION_CLIENT_SECRET"]),
        headers={"Notion-Version": VERSION},
        json=params,
    )


@router.get("/callback")
def finish(request: Request, db: DB, state: str = "", code: str = ""):
    failed = "/?notion=error#/sources"
    user = current_member(db, request)
    if not user or not code or not state:
        return RedirectResponse(failed, 303)
    saved = db.execute(
        """DELETE FROM oauth_states WHERE digest=%s AND member=%s
        AND expires_at>now() RETURNING verifier""",
        (digest(state), user.id),
    ).fetchone()
    if not saved:
        return RedirectResponse(failed, 303)
    info = decrypt(saved["verifier"])
    params = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": info["redirect_uri"],
    }
    if info["kind"] == "mcp":
        params.update(client_id=info["client_id"], code_verifier=info["verifier"])
    try:
        token = exchange(info["kind"], params)
        if info["kind"] == "mcp":
            token["client_id"] = info["client_id"]
        store_connection(user, info["kind"], token)
    except HTTPException:
        return RedirectResponse(failed, 303)
    return RedirectResponse("/?notion=ok#/sources", 303)


@router.put("/token")
def connect_token(body: Key, user: User):
    token = body.value.strip()
    if not token.isascii() or not token or any(ch.isspace() for ch in token):
        raise HTTPException(422, "notion_access")
    bot = request_json(
        "GET",
        REST + "/users/me",
        headers={
            "Authorization": "Bearer " + token,
            "Notion-Version": VERSION,
        },
    )
    store_connection(
        user,
        "internal",
        {
            "access_token": token,
            "workspace_name": (bot.get("bot") or {}).get("workspace_name"),
        },
    )
    return {"ok": True}


@router.delete("/connection")
def disconnect(user: User):
    with user.db.transaction():
        user.lock()
        user.db.execute("DELETE FROM connections WHERE member=%s", (user.id,))
        user.db.execute("DELETE FROM oauth_states WHERE member=%s", (user.id,))
        user.db.execute(
            """UPDATE sources SET status='revoked',changed=false
            WHERE member=%s AND provider='notion'""",
            (user.id,),
        )
    return {"ok": True}


def credentials(user):
    saved = user.db.execute(
        "SELECT credentials,kind FROM connections WHERE member=%s", (user.id,)
    ).fetchone()
    if not saved:
        raise HTTPException(409, "notion_disconnected")
    return saved["kind"], decrypt(saved["credentials"])


def refresh(user: Member, previous: str):
    with user.db.transaction():
        user.lock()
        kind, token = credentials(user)
        if token["access_token"] != previous:
            return token["access_token"]
        if not token.get("refresh_token"):
            raise HTTPException(403, "notion_access")
        params = {
            "grant_type": "refresh_token",
            "refresh_token": token["refresh_token"],
        }
        if kind == "mcp":
            params["client_id"] = token["client_id"]
        new = exchange(kind, params)
        if not new.get("access_token"):
            raise HTTPException(403, "notion_access")
        token.update(new)
        user.db.execute(
            "UPDATE connections SET credentials=%s WHERE member=%s",
            (encrypt(token), user.id),
        )
        return new["access_token"]
