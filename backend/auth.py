import base64
import hashlib
import hmac
import json
import os
import secrets
from dataclasses import dataclass
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg import Connection

from backend.db import transaction
from backend.models import Key, Login, Register, Settings

router = APIRouter(prefix="/api")
passwords = PasswordHasher()
COOKIE = "memoraize_session"
SESSION_DAYS = 30


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def vault() -> Fernet:
    key = os.environ["APP_SECRET"]
    if len(key) < 32:
        raise RuntimeError("APP_SECRET must be at least 32 characters long")
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(key.encode()).digest()))


def encrypt(data: dict) -> str:
    return vault().encrypt(json.dumps(data).encode()).decode()


def decrypt(value: str) -> dict:
    return json.loads(vault().decrypt(value.encode()))


def connection():
    with transaction() as db:
        db.autocommit = True
        yield db


DB = Annotated[Connection, Depends(connection)]


@dataclass
class Member:
    db: Connection
    profile: dict

    @property
    def id(self) -> int:
        return self.profile["id"]

    def lock(self):
        self.profile = self.db.execute(
            "SELECT * FROM members WHERE id=%s FOR UPDATE", (self.id,)
        ).fetchone()

    def key(self) -> str | None:
        stored = self.profile["provider_key"]
        return decrypt(stored)["key"] if stored else os.getenv("OPENAI_API_KEY")

    def public(self):
        keys = [
            "name",
            "email",
            "timezone",
            "daily_limit",
            "retention",
            "study_language",
            "sync_days",
            "enrolled",
        ]
        return {
            **{key: self.profile[key] for key in keys},
            "has_key": bool(self.key()),
            "custom_key": bool(self.profile["provider_key"]),
        }


def current_member(db: DB, request: Request) -> Member | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    row = db.execute(
        """SELECT m.* FROM members m JOIN sessions s ON s.member=m.id
        WHERE s.digest=%s AND s.expires_at > now()""",
        (digest(token),),
    ).fetchone()
    return Member(db, row) if row else None


def require_member(member: Annotated[Member | None, Depends(current_member)]) -> Member:
    if not member:
        raise HTTPException(401, "login_required")
    return member


User = Annotated[Member, Depends(require_member)]


def check_limit(db, request: Request):
    address = request.client.host if request.client else "unknown"
    if os.getenv("VERCEL"):
        address = request.headers.get("x-real-ip", address)
    bucket = digest(os.environ["APP_SECRET"] + address)
    attempts = db.execute(
        """INSERT INTO login_limits AS limits(bucket, tries, started_at)
           VALUES (%s,1,now())
           ON CONFLICT (bucket) DO UPDATE SET
           tries = CASE WHEN limits.started_at < now() - interval '10 minutes'
             THEN 1 ELSE limits.tries+1 END,
           started_at = CASE WHEN limits.started_at < now() - interval '10 minutes'
             THEN now() ELSE limits.started_at END RETURNING tries""",
        (bucket,),
    ).fetchone()
    if attempts["tries"] > 12:
        raise HTTPException(429, "too_many_attempts")
    return bucket


def start_session(member: Member, response: Response, bucket: str):
    token = secrets.token_urlsafe(40)
    db = member.db
    db.execute(
        "DELETE FROM login_limits WHERE bucket=%s OR started_at < now() - interval '1 day'",
        (bucket,),
    )
    db.execute("DELETE FROM sessions WHERE expires_at < now()")
    db.execute(
        """INSERT INTO sessions(digest, member, expires_at)
        VALUES (%s, %s, now()+make_interval(days=>%s))""",
        (digest(token), member.id, SESSION_DAYS),
    )
    response.set_cookie(
        COOKIE,
        token,
        httponly=True,
        secure=os.getenv("MEMORAIZE_LOCAL") != "1" or bool(os.getenv("VERCEL")),
        samesite="lax",
        max_age=SESSION_DAYS * 86400,
    )
    return member.public()


@router.get("/session")
def session(db: DB, member: Annotated[Member | None, Depends(current_member)]):
    if member:
        return {"user": member.public(), "first": False}
    return {"user": None, "first": not db.execute("SELECT 1 FROM members").fetchone()}


@router.post("/register")
def register(body: Register, db: DB, request: Request, response: Response):
    bucket = check_limit(db, request)
    if not hmac.compare_digest(
        digest(body.invitation.strip()), os.environ["INVITE_DIGEST"]
    ):
        raise HTTPException(403, "invalid_invite")
    with db.transaction():
        user = db.execute(
            """INSERT INTO members(id,email,name,password_hash)
               VALUES (1,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING *""",
            (body.email, body.name, passwords.hash(body.password)),
        ).fetchone()
        if not user:
            raise HTTPException(409, "account_exists")
        return start_session(Member(db, user), response, bucket)


@router.post("/login")
def login(body: Login, db: DB, request: Request, response: Response):
    bucket = check_limit(db, request)
    row = db.execute("SELECT * FROM members WHERE email=%s", (body.email,)).fetchone()
    if not row:
        passwords.hash(body.password)
        raise HTTPException(401, "wrong_credentials")
    try:
        passwords.verify(row["password_hash"], body.password)
    except VerifyMismatchError as error:
        raise HTTPException(401, "wrong_credentials") from error
    with db.transaction():
        return start_session(Member(db, row), response, bucket)


@router.post("/logout")
def logout(db: DB, request: Request, response: Response):
    db.execute(
        "DELETE FROM sessions WHERE digest=%s",
        (digest(request.cookies.get(COOKIE, "")),),
    )
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.put("/preferences")
def save_preferences(body: Settings, user: User):
    row = user.db.execute(
        """UPDATE members SET name=%s,timezone=%s,daily_limit=%s,
           retention=%s,study_language=%s,sync_days=%s
           WHERE id=%s RETURNING *""",
        (
            body.name,
            body.timezone,
            body.daily_limit,
            body.retention,
            body.study_language,
            body.sync_days,
            user.id,
        ),
    ).fetchone()
    return Member(user.db, row).public()


@router.put("/settings/openai")
def save_key(body: Key, user: User):
    key = body.value.strip()
    if key and (
        not key.startswith("sk-")
        or len(key) < 20
        or not key.isascii()
        or any(char.isspace() for char in key)
    ):
        raise HTTPException(422, "invalid_key")
    row = user.db.execute(
        "UPDATE members SET provider_key=%s WHERE id=%s RETURNING *",
        (
            encrypt({"key": key}) if key else None,
            user.id,
        ),
    ).fetchone()
    return Member(user.db, row).public()
