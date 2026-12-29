from __future__ import annotations

import os
import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import auth, db, ingest, users  # noqa: E402
from app.config import reset_settings  # noqa: E402
from app.synth import generate_merchant  # noqa: E402

# Run the whole suite against Postgres too:  CCA_TEST_DATABASE_URL=postgresql://... pytest
# Each test starts from an empty schema, as it would with its own fresh SQLite file.
_PG_TEST_URL = os.getenv("CCA_TEST_DATABASE_URL", "")


@pytest.fixture(autouse=True)
def _postgres_when_requested(monkeypatch):
    if not _PG_TEST_URL:
        yield
        return
    import psycopg

    with psycopg.connect(_PG_TEST_URL, autocommit=True) as conn:
        conn.execute("DROP SCHEMA IF EXISTS public CASCADE")
        conn.execute("CREATE SCHEMA public")
    monkeypatch.setenv("DATABASE_URL", _PG_TEST_URL)
    reset_settings()
    db.reset_cache()
    yield
    db.reset_cache()


def make_df(rows: list[tuple]) -> pd.DataFrame:
    """rows: (timestamp, amount, direction, counterparty)"""
    return ingest.normalise(pd.DataFrame(rows, columns=["timestamp", "amount", "direction", "counterparty"]))


def steady_rows(months: int = 6, daily_in: float = 100.0, daily_out: float = 70.0, start: str = "2026-01-01"):
    """A simple, perfectly steady merchant: one sale per day from rotating customers."""
    rows = []
    for i, day in enumerate(pd.date_range(start, periods=months * 30, freq="D")):
        rows.append((day + pd.Timedelta(hours=10), daily_in, "in", f"CUST-{i % 50:03d}"))
        rows.append((day + pd.Timedelta(hours=15), daily_out, "out", f"SUP-{i % 3}"))
    return rows


@pytest.fixture(scope="session")
def healthy_df() -> pd.DataFrame:
    return ingest.normalise(generate_merchant("tendai-grocery"))


@pytest.fixture(scope="session")
def fraud_df() -> pd.DataFrame:
    return ingest.normalise(generate_merchant("quickcash-electronics"))


@pytest.fixture()
def steady_df() -> pd.DataFrame:
    return make_df(steady_rows())


# ---------------------------------------------------------------- accounts

ROLE_LIMITS = {"admin": None, "officer": 5000.0, "viewer": None}


def ensure_user(role: str = "admin", *, email: str | None = None, approval_limit: float | None = None) -> int:
    """Create (or reuse) a test account straight in the database; returns its id."""
    email = email or f"{role}@test.local"
    with db.connect() as conn:
        row = db.get_user_by_email(conn, email)
        if row:
            return row["id"]
        return db.insert_user(
            conn,
            {
                "email": email,
                "name": f"Test {role.title()}",
                "role": role,
                "approval_limit": approval_limit if approval_limit is not None else ROLE_LIMITS[role],
                "active": 1,
                "password_hash": users.hash_password("correct horse battery"),
            },
        )


def auth_headers(role: str = "admin", **kwargs) -> dict[str, str]:
    """Bearer headers for a fresh session, without going through the (rate-limited) login endpoint."""
    token, _ = auth.create_session(ensure_user(role, **kwargs))
    return {"Authorization": f"Bearer {token}"}


def sign_in(client, role: str = "admin", **kwargs):
    client.headers.update(auth_headers(role, **kwargs))
    return client
