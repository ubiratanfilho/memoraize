from datetime import date
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]
Question = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)
]
MAX_ANSWER_LENGTH = 6000
Answer = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=MAX_ANSWER_LENGTH
    ),
]
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        to_lower=True,
        max_length=254,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
    ),
]
Color = Literal["mint", "lilac", "peach", "sky", "lemon", "rose"]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Payload):
    email: Email
    password: str = Field(min_length=1, max_length=200)


class Register(Login):
    name: Title
    password: str = Field(min_length=10, max_length=200)
    invitation: str = Field(max_length=200)


class Setup(Payload):
    samples: bool


class Settings(Payload):
    name: Title
    daily_limit: int = Field(ge=0, le=200)
    retention: int = Field(ge=70, le=97)
    timezone: str = Field(max_length=64)
    study_language: Literal["pt-BR", "en-US"]
    sync_days: Literal[0, 1, 7, 14]

    @field_validator("timezone")
    @classmethod
    def valid_zone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Invalid timezone") from exc
        return value


class Key(Payload):
    value: str = Field(max_length=600)


class ReviewLimit(Payload):
    review_limit: int = Field(strict=True, ge=1, le=200)


class Deck(Payload):
    title: Title
    color: Color


class Draft(Payload):
    question: Question
    answer: Answer
    criteria: list[Question] = Field(default_factory=list, max_length=16)
    remove_visual: bool = False


class CardEdit(Draft):
    deck_id: int
    version: int | None = None
    reset: bool = False


class CardStatus(Payload):
    version: int
    status: Literal["active", "paused", "removed"]


class CardVersion(Payload):
    id: int = Field(gt=0, le=2147483647)
    version: int = Field(gt=0, le=2147483647)


class CardRemoval(Payload):
    cards: list[CardVersion] = Field(min_length=1, max_length=1000)


class Queue(Payload):
    deck_id: int | None = None
    skip: list[int] = Field(default_factory=list, max_length=1000)
    infinite_on: date | None = None


class Check(Payload):
    answer: str = Field(default="", max_length=MAX_ANSWER_LENGTH)
    evaluate: bool = False


class ChatTurn(Payload):
    question: Question
    reply: Answer


class ReviewChat(Payload):
    token: str = Field(min_length=1, max_length=200_000)
    history: list[ChatTurn] = Field(max_length=8)
    question: Question


class RatingRequest(Payload):
    attempt: UUID
    rating: int = Field(ge=1, le=4, strict=True)
    infinite_on: date | None = None


class Undo(Payload):
    review_id: int
