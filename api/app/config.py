"""Runtime settings, read once from the environment.

Everything has a safe default so the API runs offline with no configuration.
Secrets are never logged or returned by any endpoint.
"""

from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass, field
from pathlib import Path


def _csv(name: str, default: str = "") -> list[str]:
    return [v.strip() for v in os.getenv(name, default).split(",") if v.strip()]


def _default_db_path() -> str:
    # Serverless platforms (Vercel, Lambda) only allow writes under the temp dir.
    if os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"):
        return str(Path(tempfile.gettempdir()) / "cashflow-credit.db")
    return str(Path(__file__).resolve().parents[2] / "data" / "cashflow-credit.db")


@dataclass(frozen=True)
class Settings:
    database_path: str = field(default_factory=lambda: os.getenv("DATABASE_PATH", _default_db_path()))
    # postgresql://user:pass@host/db keeps data in Postgres (needed on serverless hosts); empty means SQLite.
    database_url: str = field(default_factory=lambda: os.getenv("DATABASE_URL", "").strip())
    seed_demo_data: bool = field(default_factory=lambda: os.getenv("SEED_DEMO_DATA", "true").lower() != "false")

    # Service keys for scripts and server-to-server calls (X-API-Key + X-Officer, acting as admin).
    # People sign in with an account instead; see app/auth.py.
    api_keys: list[str] = field(default_factory=lambda: _csv("OFFICER_API_KEYS"))

    cors_origins: list[str] = field(
        default_factory=lambda: _csv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    )

    # Console accounts. Sessions slide: each use pushes the expiry SESSION_TTL_HOURS further out.
    session_ttl_hours: float = field(default_factory=lambda: float(os.getenv("SESSION_TTL_HOURS", "12")))
    # Signs session tokens so any server instance can check them, even one with its own empty
    # database (serverless hosts run several instances, each with its own SQLite file in /tmp).
    session_secret: str = field(default_factory=lambda: os.getenv("SESSION_SECRET", ""))
    # First admin for real deployments (SEED_DEMO_DATA=false). Created once if the email is not taken.
    bootstrap_admin_email: str = field(default_factory=lambda: os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower())
    bootstrap_admin_password: str = field(default_factory=lambda: os.getenv("BOOTSTRAP_ADMIN_PASSWORD", ""))
    # Sign-in attempts per minute, counted separately per client IP and per email address.
    rate_limit_login: int = field(default_factory=lambda: int(os.getenv("RATE_LIMIT_LOGIN_PER_MIN", "5")))

    # Requests per minute per client IP for the expensive endpoints.
    rate_limit_assess: int = field(default_factory=lambda: int(os.getenv("RATE_LIMIT_ASSESS_PER_MIN", "20")))
    rate_limit_bot: int = field(default_factory=lambda: int(os.getenv("RATE_LIMIT_BOT_PER_MIN", "60")))

    # WhatsApp: simulator (default, never sends), meta (WhatsApp Cloud API) or twilio.
    whatsapp_provider: str = field(default_factory=lambda: os.getenv("WHATSAPP_PROVIDER", "simulator").lower())
    meta_token: str = field(default_factory=lambda: os.getenv("WHATSAPP_TOKEN", ""))
    meta_phone_number_id: str = field(default_factory=lambda: os.getenv("WHATSAPP_PHONE_NUMBER_ID", ""))
    meta_app_secret: str = field(default_factory=lambda: os.getenv("WHATSAPP_APP_SECRET", ""))
    meta_verify_token: str = field(default_factory=lambda: os.getenv("WHATSAPP_VERIFY_TOKEN", ""))
    meta_graph_version: str = field(default_factory=lambda: os.getenv("WHATSAPP_GRAPH_VERSION", "v21.0"))
    meta_decision_template: str = field(default_factory=lambda: os.getenv("WHATSAPP_DECISION_TEMPLATE", ""))
    twilio_account_sid: str = field(default_factory=lambda: os.getenv("TWILIO_ACCOUNT_SID", ""))
    twilio_auth_token: str = field(default_factory=lambda: os.getenv("TWILIO_AUTH_TOKEN", ""))
    twilio_from: str = field(default_factory=lambda: os.getenv("TWILIO_WHATSAPP_FROM", ""))
    public_base_url: str = field(default_factory=lambda: os.getenv("PUBLIC_BASE_URL", "").rstrip("/"))

    @property
    def auth_enabled(self) -> bool:
        """True when service keys are configured. Console sessions are always required."""
        return bool(self.api_keys)


_settings: Settings | None = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings


def reset_settings() -> None:
    """Re-read the environment (used by tests)."""
    global _settings
    _settings = None
