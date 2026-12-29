"""SQLite persistence (standard library only).

Tables
------
applications   one credit application per merchant assessment
audit_events   append-only trail of everything that changed an application
wa_sessions    WhatsApp conversation state per phone number (consent, linked application)
wa_messages    every inbound and outbound WhatsApp message (idempotent on provider id)
users          console accounts (scrypt password hashes, role, approval limit)
sessions       sign-in sessions; only the SHA-256 of each token is stored
settings       organisation settings as key / JSON value pairs

SQLite is the default: dependency-free and plenty for one server or a
laptop. Set DATABASE_URL (postgresql://...) to keep the data in Postgres
instead, which is what a hosted pilot needs: serverless hosts give each
instance its own throwaway SQLite file, so applications would not persist.
The same SQL runs on both; _PgConnection translates the few differences.
"""

from __future__ import annotations

import json
import re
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

CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    role            TEXT NOT NULL,
    title           TEXT,
    phone           TEXT,
    branch          TEXT,
    approval_limit  REAL,
    active          INTEGER NOT NULL DEFAULT 1,
    password_hash   TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    last_login_at   TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash      TEXT NOT NULL UNIQUE,
    user_id         INTEGER NOT NULL REFERENCES users(id),
    created_at      TEXT NOT NULL,
    last_seen_at    TEXT NOT NULL,
    expires_at      TEXT NOT NULL,
    revoked_at      TEXT
);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS settings (
    key             TEXT PRIMARY KEY,
    value_json      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
"""

# Columns added after the first release. CREATE TABLE IF NOT EXISTS leaves old
# tables alone, so each one is added here when missing (cheap, idempotent).
MIGRATIONS: list[tuple[str, str, str]] = [
    ("audit_events", "actor_role", "TEXT"),
    # Repayment outcome of a disbursed loan: current | late | defaulted | repaid (NULL = not yet tracked).
    ("applications", "repayment_status", "TEXT"),
    ("applications", "repayment_note", "TEXT"),
    ("applications", "repayment_updated_at", "TEXT"),
    ("applications", "repayment_updated_by", "TEXT"),
]


def _columns(conn: Any, table: str) -> set[str]:
    if isinstance(conn, _PgConnection):
        rows = conn.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?",
            (table,),
        ).fetchall()
        return {r[0] for r in rows}
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def _migrate(conn: Any) -> None:
    for table, column, ddl in MIGRATIONS:
        if column not in _columns(conn, table):
            conn.execute(
                f"ALTER TABLE {table} ADD COLUMN {column} {_pg_types(ddl) if isinstance(conn, _PgConnection) else ddl}"
            )


_lock = threading.RLock()
_initialised: set[str] = set()


# ---------------------------------------------------------------- Postgres

# Tables whose id is generated by the database; INSERTs into them return it.
_SERIAL_TABLES = ("audit_events", "wa_messages", "users", "sessions")
_INSERT_INTO = re.compile(r"^\s*INSERT\s+INTO\s+(\w+)", re.IGNORECASE)
_NAMED = re.compile(r"(?<![:\w]):([A-Za-z_]\w*)")


class IntegrityError(Exception):
    """Raised for unique or foreign-key violations, whichever database is in use."""


def _pg_types(ddl: str) -> str:
    ddl = re.sub(r"INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY", ddl)
    # REAL is single precision in Postgres; money needs double.
    return re.sub(r"\bREAL\b", "DOUBLE PRECISION", ddl)


def _pg_sql(sql: str) -> str:
    """Rewrite the SQLite dialect used in this module for Postgres."""
    sql = sql.replace("%", "%%")
    sql = re.sub(r"\bIS NOT \?", "IS DISTINCT FROM ?", sql)
    sql = re.sub(r"\bLIKE\b", "ILIKE", sql)  # SQLite's LIKE ignores case
    sql = sql.replace("?", "%s")
    return _NAMED.sub(r"%(\1)s", sql)


class _PgRow(dict):
    """A dict row that also answers row[0], like sqlite3.Row."""

    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, int):
            return list(self.values())[key]
        return super().__getitem__(key)


class _PgCursor:
    def __init__(self, cur: Any, lastrowid: int | None = None):
        self._cur = cur
        self.lastrowid = lastrowid

    def fetchone(self) -> _PgRow | None:
        row = self._cur.fetchone()
        return _PgRow(row) if row is not None else None

    def fetchall(self) -> list[_PgRow]:
        return [_PgRow(r) for r in self._cur.fetchall()]

    def __iter__(self):
        return iter(self.fetchall())


class _PgConnection:
    """The part of sqlite3.Connection this module uses, on top of psycopg."""

    def __init__(self, url: str):
        import psycopg
        from psycopg.rows import dict_row

        self._psycopg = psycopg
        self._conn = psycopg.connect(url, row_factory=dict_row, connect_timeout=10)

    def execute(self, sql: str, params: Any = ()) -> _PgCursor:
        returning = False
        m = _INSERT_INTO.match(sql)
        if m and m.group(1).lower() in _SERIAL_TABLES and "RETURNING" not in sql.upper():
            sql = sql.rstrip().rstrip(";") + " RETURNING id"
            returning = True
        if isinstance(params, list):
            params = tuple(params)
        try:
            cur = self._conn.execute(_pg_sql(sql), params or None)
        except self._psycopg.errors.IntegrityError as exc:
            raise IntegrityError(str(exc)) from exc
        lastrowid = None
        if returning:
            row = cur.fetchone()
            lastrowid = row["id"] if row else None
        return _PgCursor(cur, lastrowid)

    def executescript(self, script: str) -> None:
        for statement in script.split(";"):
            if statement.strip():
                self._conn.execute(_pg_types(statement))

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def close(self) -> None:
        self._conn.close()


def using_postgres() -> bool:
    return get_settings().database_url.startswith(("postgres://", "postgresql://"))


@contextmanager
def _connect_postgres(url: str) -> Iterator[Any]:
    conn = _PgConnection(url)
    try:
        if url not in _initialised:
            with _lock:
                # Several instances may start at once; an advisory lock keeps schema setup to one.
                conn.execute("SELECT pg_advisory_xact_lock(4242)")
                conn.executescript(SCHEMA)
                _migrate(conn)
                conn.commit()
                _initialised.add(url)
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    if using_postgres():
        with _connect_postgres(get_settings().database_url) as conn:
            yield conn
        return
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
                _migrate(conn)
                _initialised.add(path)
            try:
                yield conn
            except sqlite3.IntegrityError as exc:
                raise IntegrityError(str(exc)) from exc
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


def add_audit(
    conn: sqlite3.Connection,
    app_id: str,
    actor: str,
    action: str,
    detail: dict | None = None,
    actor_role: str | None = None,
) -> None:
    conn.execute(
        "INSERT INTO audit_events (application_id, at, actor, actor_role, action, detail_json) VALUES (?, ?, ?, ?, ?, ?)",
        (app_id, now(), actor, actor_role, action, json.dumps(detail or {}, default=str)),
    )


def _audit_rows(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    out = []
    for r in rows:
        d = dict(r)
        d["detail"] = json.loads(d.pop("detail_json") or "{}")
        out.append(d)
    return out


def list_audit(conn: sqlite3.Connection, app_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """SELECT e.*, a.reference FROM audit_events e LEFT JOIN applications a ON a.id = e.application_id
           WHERE e.application_id = ? ORDER BY e.id ASC""",
        (app_id,),
    ).fetchall()
    return _audit_rows(rows)


def list_activity(
    conn: sqlite3.Connection,
    limit: int = 100,
    action: str | None = None,
    actor: str | None = None,
    q: str | None = None,
    since: str | None = None,
) -> list[dict[str, Any]]:
    """Newest-first events across every application, with the merchant they belong to."""
    sql = """SELECT e.*, a.reference, a.merchant_name FROM audit_events e
             LEFT JOIN applications a ON a.id = e.application_id WHERE 1=1"""
    params: list[Any] = []
    if action:
        sql += " AND e.action = ?"
        params.append(action)
    if actor:
        sql += " AND e.actor = ?"
        params.append(actor)
    if since:
        sql += " AND e.at > ?"
        params.append(since)
    if q:
        like = f"%{q}%"
        sql += " AND (a.merchant_name LIKE ? OR a.reference LIKE ? OR e.actor LIKE ?)"
        params += [like, like, like]
    sql += " ORDER BY e.at DESC, e.id DESC LIMIT ?"
    params.append(limit)
    return _audit_rows(conn.execute(sql, params).fetchall())


def list_all_audit(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    return _audit_rows(conn.execute("SELECT * FROM audit_events ORDER BY at ASC, id ASC").fetchall())


def backdate_application(conn: sqlite3.Connection, app_id: str, created_at: datetime, step_hours: float) -> None:
    """Move an application and its audit trail into the past (demo history only)."""
    from datetime import timedelta

    events = conn.execute(
        "SELECT id, action FROM audit_events WHERE application_id = ? ORDER BY id", (app_id,)
    ).fetchall()
    last = created_at
    decided_at = None
    for i, e in enumerate(events):
        at = created_at + timedelta(hours=step_hours * i)
        conn.execute("UPDATE audit_events SET at = ? WHERE id = ?", (at.isoformat(timespec="seconds"), e["id"]))
        if e["action"] in ("approve", "decline", "refer"):
            decided_at = at
        last = at
    conn.execute(
        "UPDATE applications SET created_at = ?, updated_at = ?, decided_at = COALESCE(?, decided_at) WHERE id = ?",
        (
            created_at.isoformat(timespec="seconds"),
            last.isoformat(timespec="seconds"),
            decided_at.isoformat(timespec="seconds") if decided_at else None,
            app_id,
        ),
    )


def list_audit_for_applications(conn: sqlite3.Connection, app_ids: list[str], limit: int = 50) -> list[dict[str, Any]]:
    """Newest-first events across several applications (a merchant's timeline)."""
    if not app_ids:
        return []
    marks = ", ".join("?" for _ in app_ids)
    rows = conn.execute(
        f"""SELECT e.*, a.reference FROM audit_events e LEFT JOIN applications a ON a.id = e.application_id
            WHERE e.application_id IN ({marks}) ORDER BY e.id DESC LIMIT ?""",
        (*app_ids, limit),
    ).fetchall()
    return _audit_rows(rows)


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
        "SELECT * FROM (SELECT * FROM wa_messages WHERE phone = ? ORDER BY id DESC LIMIT ?) AS recent ORDER BY id ASC",
        (phone, limit),
    ).fetchall()
    return [dict(r) for r in rows]


def last_message_at(conn: sqlite3.Connection, phone: str) -> str | None:
    row = conn.execute("SELECT MAX(created_at) FROM wa_messages WHERE phone = ?", (phone,)).fetchone()
    return row[0] if row else None


# ---------------------------------------------------------------- users and sessions


def get_user(conn: sqlite3.Connection, user_id: int) -> dict[str, Any] | None:
    return row_to_dict(conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


def get_user_by_email(conn: sqlite3.Connection, email: str) -> dict[str, Any] | None:
    return row_to_dict(conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone())


def list_users(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    return [dict(r) for r in conn.execute("SELECT * FROM users ORDER BY LOWER(name), id").fetchall()]


def insert_user(conn: sqlite3.Connection, record: dict[str, Any]) -> int:
    ts = now()
    record = {"created_at": ts, "updated_at": ts, **record}
    cols = ", ".join(record)
    marks = ", ".join(f":{k}" for k in record)
    cur = conn.execute(f"INSERT INTO users ({cols}) VALUES ({marks})", record)
    return int(cur.lastrowid or 0)


def update_user(conn: sqlite3.Connection, user_id: int, **fields: Any) -> None:
    fields["updated_at"] = now()
    sets = ", ".join(f"{k} = :{k}" for k in fields)
    conn.execute(f"UPDATE users SET {sets} WHERE id = :id", {**fields, "id": user_id})


def count_active_admins(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1").fetchone()[0]


def insert_session(conn: sqlite3.Connection, token_hash: str, user_id: int, expires_at: str) -> None:
    ts = now()
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)",
        (token_hash, user_id, ts, ts, expires_at),
    )


def get_session_by_hash(conn: sqlite3.Connection, token_hash: str) -> dict[str, Any] | None:
    return row_to_dict(conn.execute("SELECT * FROM sessions WHERE token_hash = ?", (token_hash,)).fetchone())


def touch_session(conn: sqlite3.Connection, session_id: int, last_seen_at: str, expires_at: str) -> None:
    conn.execute(
        "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?", (last_seen_at, expires_at, session_id)
    )


def revoke_sessions(conn: sqlite3.Connection, user_id: int, *, except_id: int | None = None) -> None:
    conn.execute(
        "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ?",
        (now(), user_id, except_id),
    )


def revoke_session(conn: sqlite3.Connection, session_id: int) -> None:
    conn.execute("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", (now(), session_id))


# ---------------------------------------------------------------- organisation settings


def get_settings_map(conn: sqlite3.Connection) -> dict[str, Any]:
    return {r["key"]: json.loads(r["value_json"]) for r in conn.execute("SELECT key, value_json FROM settings")}


def put_setting(conn: sqlite3.Connection, key: str, value: Any) -> None:
    conn.execute(
        """INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at""",
        (key, json.dumps(value), now()),
    )
