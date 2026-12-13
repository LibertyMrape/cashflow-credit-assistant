"""Sign-in sessions and the ``current_user`` dependency.

A session token is 32 random bytes handed to the client once; the database
keeps only its SHA-256, so a leaked database cannot be replayed as sessions.
Sessions slide: each use (at most once a minute, to spare writes) moves the
expiry ``SESSION_TTL_HOURS`` further out. Logout, password changes and
deactivation revoke them.

Two ways in:

* ``Authorization: Bearer <token>`` from the console's server (the browser
  holds the token only in an httpOnly cookie), and
* the service key (``X-API-Key`` from ``OFFICER_API_KEYS`` plus ``X-Officer``
  for the audit name) for scripts and server-to-server calls, acting as admin.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import Depends, Header, HTTPException, Request
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from . import db, users
from .config import get_settings
from .security import client_ip, limiter
from .users import Role, User

SIGN_IN_REQUIRED = "Please sign in."
BAD_CREDENTIALS = "Email or password is incorrect."
TOO_MANY_ATTEMPTS = "Too many sign-in attempts. Please wait a minute and try again."
VIEWER_READ_ONLY = "Your viewer account can see everything but cannot make changes. Ask an admin for officer access."
ADMIN_ONLY = "Only an admin can manage users and settings."
SERVICE_ACTOR = "API service"
TOUCH_EVERY = timedelta(seconds=60)

bearer_scheme = HTTPBearer(auto_error=False, description="Session token from POST /api/auth/login")
api_key_scheme = APIKeyHeader(name="X-API-Key", auto_error=False, description="Service key from OFFICER_API_KEYS")


@dataclass(frozen=True)
class Principal:
    """Whoever is making the request: a signed-in user or a service key acting as admin."""

    name: str
    role: Role
    approval_limit: float | None
    user: User | None = None
    session_id: int | None = None
    via: Literal["session", "service_key"] = "session"


class LoginIn(BaseModel):
    email: str = Field(..., max_length=254)
    password: str = Field(..., max_length=200)


class LoginOut(BaseModel):
    token: str
    expires_at: str
    user: User


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _iso(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds")


def _ttl() -> timedelta:
    return timedelta(hours=get_settings().session_ttl_hours)


# ---------------------------------------------------------------- sessions


def create_session(user_id: int) -> tuple[str, str]:
    """Return ``(token, expires_at)``; only the token's hash is stored."""
    token = secrets.token_urlsafe(32)
    expires_at = _iso(datetime.now(UTC) + _ttl())
    with db.connect() as conn:
        db.insert_session(conn, _hash_token(token), user_id, expires_at)
    return token, expires_at


def lookup_session(token: str) -> Principal | None:
    now = datetime.now(UTC)
    with db.connect() as conn:
        session = db.get_session_by_hash(conn, _hash_token(token))
        if session is None or session["revoked_at"] is not None:
            return None
        if datetime.fromisoformat(session["expires_at"]) <= now:
            return None
        row = db.get_user(conn, session["user_id"])
        if row is None or not row["active"]:
            return None
        if now - datetime.fromisoformat(session["last_seen_at"]) >= TOUCH_EVERY:
            db.touch_session(conn, session["id"], _iso(now), _iso(now + _ttl()))
    user = users.to_user(row)
    return Principal(
        name=user.name, role=user.role, approval_limit=user.approval_limit, user=user, session_id=session["id"]
    )


def revoke(principal: Principal) -> None:
    if principal.session_id is not None:
        with db.connect() as conn:
            db.revoke_session(conn, principal.session_id)


def _check_login_rate(request: Request, email: str) -> None:
    limit = get_settings().rate_limit_login
    for key in (f"login-ip:{client_ip(request)}", f"login-email:{email}"):
        wait = limiter.check(key, limit)
        if wait is not None:
            raise HTTPException(status_code=429, detail=TOO_MANY_ATTEMPTS, headers={"Retry-After": str(wait)})


def login(request: Request, body: LoginIn) -> LoginOut:
    """Check credentials. Unknown email, wrong password and inactive account all look the same."""
    users.ensure_accounts()
    email = users.normalise_email(body.email)
    _check_login_rate(request, email)
    with db.connect() as conn:
        row = db.get_user_by_email(conn, email)
    if row is None:
        users.dummy_verify(body.password)  # keep the response time even
        raise HTTPException(status_code=401, detail=BAD_CREDENTIALS)
    if not users.verify_password(body.password, row["password_hash"]) or not row["active"]:
        raise HTTPException(status_code=401, detail=BAD_CREDENTIALS)
    token, expires_at = create_session(row["id"])
    with db.connect() as conn:
        db.update_user(conn, row["id"], last_login_at=db.now())
    return LoginOut(token=token, expires_at=expires_at, user=users.get_user(row["id"]))


# ---------------------------------------------------------------- dependencies


def current_user(
    bearer: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    x_api_key: str | None = Depends(api_key_scheme),
    x_officer: str | None = Header(None, description="With a service key: the name recorded in the audit trail"),
) -> Principal:
    """Who is calling. 401 ``"Please sign in."`` when neither a live session nor a valid service key is sent."""
    users.ensure_accounts()
    if bearer is not None and bearer.credentials:
        principal = lookup_session(bearer.credentials)
        if principal is not None:
            return principal
    settings = get_settings()
    if x_api_key and settings.api_keys and any(hmac.compare_digest(x_api_key, k) for k in settings.api_keys):
        name = (x_officer or "").strip()[:80] or SERVICE_ACTOR
        return Principal(name=name, role="admin", approval_limit=None, via="service_key")
    raise HTTPException(status_code=401, detail=SIGN_IN_REQUIRED, headers={"WWW-Authenticate": "Bearer"})


def require_writer(principal: Principal = Depends(current_user)) -> Principal:
    """Officers and admins: anything that changes an application or talks to a merchant."""
    if principal.role == "viewer":
        raise HTTPException(status_code=403, detail=VIEWER_READ_ONLY)
    return principal


def require_admin(principal: Principal = Depends(current_user)) -> Principal:
    if principal.role != "admin":
        raise HTTPException(status_code=403, detail=ADMIN_ONLY)
    return principal


def require_session_user(principal: Principal = Depends(current_user)) -> Principal:
    """Endpoints about "me" need a real account, not a service key."""
    if principal.user is None:
        raise HTTPException(status_code=400, detail="This needs a signed-in user; a service key has no profile.")
    return principal
