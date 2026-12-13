"""SQLite persistence (standard library only).

Tables
------
applications   one credit application per merchant assessment
audit_events   append-only trail of everything that changed an application
wa_sessions    WhatsApp conversation state per phone number (consent, linked application)
wa_messages    every inbound and outbound WhatsApp message (idempotent on provider id)

SQLite keeps the project dependency-free and is plenty for a single-node
deployment. The module only exposes small functions, so swapping in
Postgres later means re-implementing this file and nothing else.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .config import get_settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS applications (
    id               TEXT PRIMARY KEY,
    reference        TEXT NOT NULL UNIQUE,
    merchant_name    TEXT NOT NULL,
    business_type    TEXT,
    location         TEXT,
    phone            TEXT,
    currency         TEXT NOT NULL,
    source           TEXT NOT NULL,
    sample_id        TEXT,
    status           TEXT NOT NULL,
    model_decision   TEXT NOT NULL,
    score            INTEGER NOT NULL,
    band             TEXT NOT NULL,
    fraud_risk       TEXT NOT NULL,
    offered_amount   REAL NOT NULL,
    approved_amount  REAL,
    approved_tenor   INTEGER,
    decision_reason  TEXT,
    decided_by       TEXT,
    decided_at       TEXT,
    needs_callback   INTEGER NOT NULL DEFAULT 0,
    assessment_json  TEXT NOT NULL,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_app_status ON applications(status);
CREATE INDEX IF NOT EXISTS ix_app_phone ON applications(phone);

CREATE TABLE IF NOT EXISTS audit_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id  TEXT NOT NULL,
    at              TEXT NOT NULL,
    actor           TEXT NOT NULL,
    action          TEXT NOT NULL,
    detail_json     TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS ix_audit_app ON audit_events(application_id);

CREATE TABLE IF NOT EXISTS wa_sessions (
    phone           TEXT PRIMARY KEY,
    channel         TEXT NOT NULL,
    state           TEXT NOT NULL,
    consent         INTEGER NOT NULL DEFAULT 0,
    consent_at      TEXT,
    application_id  TEXT,
    last_inbound_at TEXT,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wa_messages (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    phone               TEXT NOT NULL,
    direction           TEXT NOT NULL,
    body                TEXT NOT NULL,
    media_name          TEXT,
    channel             TEXT NOT NULL,
    status              TEXT NOT NULL,
    provider_message_id TEXT UNIQUE,
    created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_wa_msg_phone ON wa_messages(phone);
"""

_lock = threading.RLock()
_initialised: set[str] = set()


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    path = get_settings().database_path
    with _lock:
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path, timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            if path not in _initialised:
                conn.executescript(SCHEMA)
                _initialised.add(path)
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def reset_cache() -> None:
    _initialised.clear()


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row is not None else None


# ---------------------------------------------------------------- applications


def insert_application(conn: sqlite3.Connection, record: dict[str, Any]) -> None:
    cols = ", ".join(record)
    marks = ", ".join(f":{k}" for k in record)
    conn.execute(f"INSERT INTO applications ({cols}) VALUES ({marks})", record)


def update_application(conn: sqlite3.Connection, app_id: str, **fields: Any) -> None:
    fields["updated_at"] = now()
    sets = ", ".join(f"{k} = :{k}" for k in fields)
    conn.execute(f"UPDATE applications SET {sets} WHERE id = :id", {**fields, "id": app_id})


def get_application(conn: sqlite3.Connection, app_id: str) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM applications WHERE id = ? OR reference = ?", (app_id, app_id)).fetchone()
    return row_to_dict(row)


def list_applications(
    conn: sqlite3.Connection, status: str | None = None, q: str | None = None, limit: int = 200
) -> list[dict[str, Any]]:
    sql = "SELECT * FROM applications WHERE 1=1"
    params: list[Any] = []
    if status:
        sql += " AND status = ?"
        params.append(status)
    if q:
        sql += " AND (merchant_name LIKE ? OR reference LIKE ? OR location LIKE ?)"
        like = f"%{q}%"
        params += [like, like, like]
    sql += " ORDER BY created_at DESC, reference DESC LIMIT ?"
    params.append(limit)
    return [dict(r) for r in conn.execute(sql, params).fetchall()]


def latest_application_for_phone(conn: sqlite3.Connection, phone: str) -> dict[str, Any] | None:
    row = conn.execute(
        "SELECT * FROM applications WHERE phone = ? ORDER BY created_at DESC LIMIT 1", (phone,)
    ).fetchone()
    return row_to_dict(row)


def count_applications(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0]


def next_reference(conn: sqlite3.Connection) -> str:
    n = conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0] + 1
    year = datetime.now(UTC).year
    while True:
        ref = f"CF-{year}-{n:05d}"
        if not conn.execute("SELECT 1 FROM applications WHERE reference = ?", (ref,)).fetchone():
            return ref
        n += 1


# ---------------------------------------------------------------- audit


def add_audit(conn: sqlite3.Connection, app_id: str, actor: str, action: str, detail: dict | None = None) -> None:
    conn.execute(
        "INSERT INTO audit_events (application_id, at, actor, action, detail_json) VALUES (?, ?, ?, ?, ?)",
        (app_id, now(), actor, action, json.dumps(detail or {}, default=str)),
    )


def list_audit(conn: sqlite3.Connection, app_id: str) -> list[dict[str, Any]]:
    rows = conn.execute("SELECT * FROM audit_events WHERE application_id = ? ORDER BY id ASC", (app_id,)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["detail"] = json.loads(d.pop("detail_json") or "{}")
        out.append(d)
    return out


# ---------------------------------------------------------------- whatsapp


def get_session(conn: sqlite3.Connection, phone: str) -> dict[str, Any] | None:
    return row_to_dict(conn.execute("SELECT * FROM wa_sessions WHERE phone = ?", (phone,)).fetchone())


def upsert_session(conn: sqlite3.Connection, phone: str, **fields: Any) -> dict[str, Any]:
    existing = get_session(conn, phone)
    fields["updated_at"] = now()
    if existing is None:
        record = {"phone": phone, "channel": "simulator", "state": "new", "consent": 0, **fields}
        cols = ", ".join(record)
        marks = ", ".join(f":{k}" for k in record)
        conn.execute(f"INSERT INTO wa_sessions ({cols}) VALUES ({marks})", record)
    else:
        sets = ", ".join(f"{k} = :{k}" for k in fields)
        conn.execute(f"UPDATE wa_sessions SET {sets} WHERE phone = :phone", {**fields, "phone": phone})
    return get_session(conn, phone) or {}


def list_sessions(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT s.*, (SELECT body FROM wa_messages m WHERE m.phone = s.phone ORDER BY m.id DESC LIMIT 1) AS last_message,
               (SELECT COUNT(*) FROM wa_messages m WHERE m.phone = s.phone) AS message_count
        FROM wa_sessions s ORDER BY s.updated_at DESC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def message_seen(conn: sqlite3.Connection, provider_message_id: str) -> bool:
    return (
        conn.execute("SELECT 1 FROM wa_messages WHERE provider_message_id = ?", (provider_message_id,)).fetchone()
        is not None
    )


def add_message(
    conn: sqlite3.Connection,
    phone: str,
    direction: str,
    body: str,
    channel: str,
    status: str,
    provider_message_id: str | None = None,
    media_name: str | None = None,
) -> dict[str, Any]:
    cur = conn.execute(
        """INSERT INTO wa_messages (phone, direction, body, media_name, channel, status, provider_message_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (phone, direction, body, media_name, channel, status, provider_message_id, now()),
    )
    return dict(conn.execute("SELECT * FROM wa_messages WHERE id = ?", (cur.lastrowid,)).fetchone())


def list_messages(conn: sqlite3.Connection, phone: str, limit: int = 200) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM (SELECT * FROM wa_messages WHERE phone = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC",
        (phone, limit),
    ).fetchall()
    return [dict(r) for r in rows]
