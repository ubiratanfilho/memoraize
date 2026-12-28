import os
from contextlib import contextmanager
from datetime import UTC, datetime

import psycopg
from psycopg.rows import dict_row


@contextmanager
def transaction():
    with psycopg.connect(
        os.environ["DATABASE_URL"],
        row_factory=dict_row,
        prepare_threshold=None,
        connect_timeout=12,
    ) as db:
        yield db


def utc_now() -> datetime:
    return datetime.now(UTC)
