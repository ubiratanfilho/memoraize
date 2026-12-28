import os
from hashlib import sha256

import pytest
from fastapi.testclient import TestClient

from api.index import app
from backend.db import transaction
from backend.migrate import migrate

INVITE = "invitation-for-integration-tests"
ACCOUNT = {"email": "test@example.org", "password": "valid-test-password"}


@pytest.fixture(scope="session", autouse=True)
def database():
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("Set TEST_DATABASE_URL to a disposable PostgreSQL database")
    os.environ.update(
        {
            "DATABASE_URL": os.environ["TEST_DATABASE_URL"],
            "APP_SECRET": "local-test-key-for-memoraize-not-for-production",
            "INVITE_DIGEST": sha256(INVITE.encode()).hexdigest(),
            "MEMORAIZE_LOCAL": "1",
            "APP_ORIGIN": "http://testserver",
            "CRON_SECRET": "local-test-cron",
        }
    )
    os.environ.pop("OPENAI_API_KEY", None)
    with transaction() as db:
        name = db.execute("select current_database() as name").fetchone()["name"]
        if not name.endswith("_test"):
            raise ValueError("The test database name must end in _test")
    migrate()


@pytest.fixture()
def client():
    with transaction() as db:
        db.execute("TRUNCATE members,login_limits RESTART IDENTITY CASCADE")
    with TestClient(app, headers={"x-memoraize": "1"}) as test:
        yield test


@pytest.fixture()
def logged(client):
    response = client.post(
        "/api/register", json={**ACCOUNT, "name": "Learner", "invitation": INVITE}
    )
    assert response.is_success, response.text
    assert client.post("/api/setup", json={"samples": True}).is_success
    return client
