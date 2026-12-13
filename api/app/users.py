"""Console accounts: password hashing, the ``User`` model, admin user management and seeding.

Passwords are hashed with scrypt from the standard library (memory-hard, no
extra dependency) and compared in constant time. Hashes are stored as
``scrypt$n$r$p$salt_hex$hash_hex`` so the cost can be raised later without
breaking existing accounts. Nothing here ever logs a password.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
import sqlite3
import threading
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from . import db
from .config import get_settings

log = logging.getLogger(__name__)

Role = Literal["admin", "officer", "viewer"]
ROLES: tuple[str, ...] = ("admin", "officer", "viewer")

MIN_PASSWORD_CHARS = 10
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

DEMO_ACCOUNTS: list[dict[str, Any]] = [
    {
        "email": "admin@cashflow.demo",
        "password": "DemoAdmin#2026",
        "name": "Tariro Admin",
        "role": "admin",
        "title": "Credit manager",
        "approval_limit": None,
    },
    {
        "email": "officer@cashflow.demo",
        "password": "DemoOfficer#2026",
        "name": "Rudo Moyo",
        "role": "officer",
        "title": "Loan officer",
        "approval_limit": 5000.0,
    },
    {
        "email": "viewer@cashflow.demo",
        "password": "DemoViewer#2026",
        "name": "Farai Viewer",
        "role": "viewer",
        "title": "Risk analyst",
        "approval_limit": None,
    },
]


class UserError(ValueError):
    def __init__(self, message: str, status_code: int = 422):
        super().__init__(message)
        self.status_code = status_code


# ---------------------------------------------------------------- passwords


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt_hex, hash_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        expected = bytes.fromhex(hash_hex)
        digest = hashlib.scrypt(
            password.encode(), salt=bytes.fromhex(salt_hex), n=int(n), r=int(r), p=int(p), dklen=len(expected)
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest, expected)


_dummy_hash: str | None = None


def dummy_verify(password: str) -> None:
    """Spend the same time as a real check, so unknown emails can't be told apart by timing."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = hash_password(secrets.token_urlsafe(16))
    verify_password(password, _dummy_hash)


def check_new_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_CHARS:
        raise UserError(f"Choose a password of at least {MIN_PASSWORD_CHARS} characters.")


# ---------------------------------------------------------------- schemas


class User(BaseModel):
    id: int
    email: str
    name: str
    initials: str
    role: Role
    title: str | None
    phone: str | None
    branch: str | None
    approval_limit: float | None
    active: bool
    created_at: str
    last_login_at: str | None


def _clean(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    return v or None


class ProfilePatch(BaseModel):
    """What anyone may change about themself."""

    name: str | None = Field(None, max_length=80)
    title: str | None = Field(None, max_length=80)
    phone: str | None = Field(None, max_length=30)
    branch: str | None = Field(None, max_length=80)


class UserCreate(BaseModel):
    email: str = Field(..., max_length=254)
    name: str = Field(..., min_length=1, max_length=80)
    role: Role
    password: str = Field(..., max_length=200)
    title: str | None = Field(None, max_length=80)
    phone: str | None = Field(None, max_length=30)
    branch: str | None = Field(None, max_length=80)
    approval_limit: float | None = Field(None, ge=0, le=100_000_000)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = normalise_email(v)
        if not EMAIL_RE.match(v):
            raise ValueError("Enter a valid email address.")
        return v


class UserPatch(ProfilePatch):
    role: Role | None = None
    approval_limit: float | None = Field(None, ge=0, le=100_000_000)
    active: bool | None = None


def normalise_email(email: str) -> str:
    return email.strip().lower()


def initials(name: str) -> str:
    parts = [p for p in re.split(r"[\s\-]+", name.strip()) if p and p[0].isalnum()]
    if not parts:
        return "?"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[-1][0]).upper()


def to_user(row: dict[str, Any]) -> User:
    return User(
        id=row["id"],
        email=row["email"],
        name=row["name"],
        initials=initials(row["name"]),
        role=row["role"],
        title=row["title"],
        phone=row["phone"],
        branch=row["branch"],
        approval_limit=row["approval_limit"],
        active=bool(row["active"]),
        created_at=row["created_at"],
        last_login_at=row["last_login_at"],
    )


# ---------------------------------------------------------------- queries and commands


def get_user(user_id: int) -> User:
    with db.connect() as conn:
        row = db.get_user(conn, user_id)
    if row is None:
        raise UserError("User not found.", 404)
    return to_user(row)


def list_users() -> list[User]:
    with db.connect() as conn:
        return [to_user(r) for r in db.list_users(conn)]


def _default_officer_limit() -> float:
    # Imported here to avoid a cycle at module import time.
    from .org_settings import get_org_settings

    return get_org_settings().officer_approval_limit


def _limit_for(role: str, requested: float | None, current: float | None = None) -> float | None:
    """Admins have no limit; officers always have one (the org default unless set); viewers can't approve."""
    if role == "officer":
        if requested is not None:
            return requested
        return current if current is not None else _default_officer_limit()
    return None


def create_user(body: UserCreate) -> User:
    check_new_password(body.password)
    name = _clean(body.name)
    if not name:
        raise UserError("Enter the person's name.")
    record = {
        "email": body.email,
        "name": name,
        "role": body.role,
        "title": _clean(body.title),
        "phone": _clean(body.phone),
        "branch": _clean(body.branch),
        "approval_limit": _limit_for(body.role, body.approval_limit),
        "active": 1,
        "password_hash": hash_password(body.password),
    }
    try:
        with db.connect() as conn:
            if db.get_user_by_email(conn, body.email):
                raise UserError("An account with that email already exists.", 409)
            user_id = db.insert_user(conn, record)
    except sqlite3.IntegrityError:  # lost a race with another create
        raise UserError("An account with that email already exists.", 409) from None
    return get_user(user_id)


def update_profile(user_id: int, patch: ProfilePatch) -> User:
    fields: dict[str, Any] = {}
    data = patch.model_dump(exclude_unset=True)
    if "name" in data:
        name = _clean(data["name"])
        if not name:
            raise UserError("Name cannot be empty.")
        fields["name"] = name
    for key in ("title", "phone", "branch"):
        if key in data:
            fields[key] = _clean(data[key])
    if fields:
        with db.connect() as conn:
            db.update_user(conn, user_id, **fields)
    return get_user(user_id)


def admin_update_user(user_id: int, patch: UserPatch, *, acting_user_id: int | None) -> User:
    """Change another account. Admins cannot demote or deactivate themself, and the last admin stays."""
    data = patch.model_dump(exclude_unset=True)
    with db.connect() as conn:
        row = db.get_user(conn, user_id)
        if row is None:
            raise UserError("User not found.", 404)
        new_role = data.get("role") or row["role"]
        new_active = data["active"] if data.get("active") is not None else bool(row["active"])
        losing_admin = row["role"] == "admin" and row["active"] and (new_role != "admin" or not new_active)
        if losing_admin and acting_user_id == user_id:
            raise UserError("You cannot remove your own admin role or deactivate your own account.", 403)
        if losing_admin and db.count_active_admins(conn) <= 1:
            raise UserError("This is the last active admin. Make someone else an admin first.", 409)

    fields: dict[str, Any] = {}
    if "name" in data:
        name = _clean(data["name"])
        if not name:
            raise UserError("Name cannot be empty.")
        fields["name"] = name
    for key in ("title", "phone", "branch"):
        if key in data:
            fields[key] = _clean(data[key])
    if "role" in data or "approval_limit" in data:
        current = row["approval_limit"] if row["role"] == "officer" else None
        fields["role"] = new_role
        fields["approval_limit"] = _limit_for(new_role, data.get("approval_limit"), current)
    if data.get("active") is not None:
        fields["active"] = 1 if new_active else 0

    with db.connect() as conn:
        if fields:
            db.update_user(conn, user_id, **fields)
        if not new_active:
            db.revoke_sessions(conn, user_id)
    return get_user(user_id)


def change_password(user_id: int, current_password: str, new_password: str, *, keep_session_id: int | None) -> None:
    with db.connect() as conn:
        row = db.get_user(conn, user_id)
    if row is None or not verify_password(current_password, row["password_hash"]):
        raise UserError("Your current password is incorrect.", 400)
    check_new_password(new_password)
    if hmac.compare_digest(current_password.encode(), new_password.encode()):
        raise UserError("Choose a new password that differs from the current one.")
    with db.connect() as conn:
        db.update_user(conn, user_id, password_hash=hash_password(new_password))
        db.revoke_sessions(conn, user_id, except_id=keep_session_id)


# ---------------------------------------------------------------- seeding


def _insert_if_missing(conn: sqlite3.Connection, account: dict[str, Any]) -> bool:
    if db.get_user_by_email(conn, account["email"]):
        return False
    db.insert_user(
        conn,
        {
            "email": account["email"],
            "name": account["name"],
            "role": account["role"],
            "title": account.get("title"),
            "phone": None,
            "branch": account.get("branch"),
            "approval_limit": account.get("approval_limit"),
            "active": 1,
            "password_hash": hash_password(account["password"]),
        },
    )
    return True


_accounts_lock = threading.Lock()
_accounts_ready: set[str] = set()


def ensure_accounts() -> None:
    """Create the demo accounts and/or the bootstrap admin once per database (idempotent)."""
    s = get_settings()
    # db.reset_cache() (tests, a recreated file) also means the accounts must be checked again.
    if s.database_path in _accounts_ready and s.database_path in db._initialised:
        return
    with _accounts_lock:
        with db.connect() as conn:
            if s.seed_demo_data:
                for account in DEMO_ACCOUNTS:
                    if _insert_if_missing(conn, account):
                        log.info("Created demo account %s", account["email"])
            if s.bootstrap_admin_email:
                if len(s.bootstrap_admin_password) < MIN_PASSWORD_CHARS:
                    log.warning(
                        "BOOTSTRAP_ADMIN_PASSWORD is shorter than %s characters; admin not created.", MIN_PASSWORD_CHARS
                    )
                elif not EMAIL_RE.match(s.bootstrap_admin_email):
                    log.warning("BOOTSTRAP_ADMIN_EMAIL is not a valid email; admin not created.")
                else:
                    account = {
                        "email": s.bootstrap_admin_email,
                        "password": s.bootstrap_admin_password,
                        "name": s.bootstrap_admin_email.split("@")[0].replace(".", " ").title(),
                        "role": "admin",
                        "title": "Administrator",
                        "approval_limit": None,
                    }
                    if _insert_if_missing(conn, account):
                        log.info("Created bootstrap admin %s", s.bootstrap_admin_email)
        _accounts_ready.add(s.database_path)


def reset_cache() -> None:
    _accounts_ready.clear()


def demo_accounts_available() -> bool:
    if not get_settings().seed_demo_data:
        return False
    with db.connect() as conn:
        for account in DEMO_ACCOUNTS:
            row = db.get_user_by_email(conn, account["email"])
            if row is None or not row["active"]:
                return False
    return True
