from pathlib import Path

from backend.db import transaction


def migrate():
    with transaction() as db:
        db.execute("SELECT pg_advisory_xact_lock(389103)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())"
        )
        for file in sorted(Path(__file__).parent.parent.joinpath("db").glob("*.sql")):
            if db.execute(
                "SELECT 1 FROM schema_migrations WHERE name=%s", (file.name,)
            ).fetchone():
                continue
            db.execute(file.read_text())
            db.execute("INSERT INTO schema_migrations(name) VALUES (%s)", (file.name,))
            print(f"Applied {file.name}")


if __name__ == "__main__":
    migrate()
