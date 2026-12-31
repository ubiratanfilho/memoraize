from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from pydantic import Field

from backend.auth import User
from backend.models import Payload

from .client import Notion

router = APIRouter()


class PageSearch(Payload):
    query: str = Field(min_length=1, max_length=650)
    cursor: str | None = Field(default=None, min_length=1, max_length=2048)
    database: bool = False


@router.post("/search")
def search(body: PageSearch, user: User):
    query = body.query.strip()
    if not query:
        raise HTTPException(422, "invalid_fields")
    return Notion(user).search(query, body.cursor, body.database)


@router.get("/browse")
def browse(
    user: User,
    section: Literal["recent", "favorites", "private", "shared"] = "private",
    cursor: str | None = Query(default=None, min_length=1, max_length=2048),
):
    return Notion(user).browse(section, cursor)


@router.get("/children/{parent}")
def children(
    parent: UUID,
    user: User,
    cursor: str | None = Query(default=None, min_length=1, max_length=2048),
):
    return Notion(user).children(str(parent), cursor)
