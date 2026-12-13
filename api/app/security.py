"""Authentication, rate limiting, security headers and request logging."""

from __future__ import annotations

import hmac
import logging
import threading
import time
import uuid
from collections import defaultdict, deque

from fastapi import Header, HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

from .config import get_settings

log = logging.getLogger("cashflow.access")

DEMO_ACTOR = "Demo officer"


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def require_officer(
    x_api_key: str | None = Header(None, description="Officer API key (required when OFFICER_API_KEYS is set)"),
    x_officer: str | None = Header(None, description="Display name of the acting officer, recorded in the audit trail"),
) -> str:
    """Dependency for officer endpoints. Returns the actor name for the audit trail."""
    settings = get_settings()
    actor = (x_officer or "").strip()[:80] or DEMO_ACTOR
    if not settings.auth_enabled:
        return actor
    if not x_api_key or not any(hmac.compare_digest(x_api_key, k) for k in settings.api_keys):
        raise HTTPException(status_code=401, detail="A valid X-API-Key header is required.")
    return actor


class RateLimiter:
    """Sliding-window limiter, in memory and per process.

    Good enough for a single instance; behind several instances use a shared
    store (Redis) or the platform's firewall rate limits.
    """

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window: float = 60.0) -> int | None:
        """Record a hit; return seconds to wait if the limit is exceeded, else None."""
        if limit <= 0:
            return None
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] > window:
                hits.popleft()
            if len(hits) >= limit:
                return max(1, int(window - (now - hits[0])) + 1)
            hits.append(now)
        return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()


def rate_limit(bucket: str):
    """Create a dependency enforcing the configured per-minute limit for ``bucket``."""

    def dependency(request: Request) -> None:
        settings = get_settings()
        limit = settings.rate_limit_assess if bucket == "assess" else settings.rate_limit_bot
        wait = limiter.check(f"{bucket}:{client_ip(request)}", limit)
        if wait is not None:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a moment and try again.",
                headers={"Retry-After": str(wait)},
            )

    return dependency


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}


class SecurityMiddleware(BaseHTTPMiddleware):
    """Adds a request id, security headers, no-store caching for API data and one access-log line."""

    async def dispatch(self, request: Request, call_next) -> Response:
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - started) * 1000
        response.headers["X-Request-ID"] = request_id
        for k, v in SECURITY_HEADERS.items():
            response.headers.setdefault(k, v)
        if request.url.scheme == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        path = request.url.path
        if path.startswith("/api/") or path.startswith("/webhooks/"):
            response.headers.setdefault("Cache-Control", "no-store")
        # Path and status only: never log bodies, phone numbers or query strings.
        log.info(
            "request_id=%s method=%s path=%s status=%s duration_ms=%.0f",
            request_id,
            request.method,
            path,
            response.status_code,
            elapsed_ms,
        )
        return response
