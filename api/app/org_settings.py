"""Organisation settings: a handful of admin-editable values kept in the ``settings`` table.

Only values that differ from the defaults are stored, so changing a default in
code reaches every deployment that never customised it. ``whatsapp_provider``
comes from the environment (it decides where real messages go) and is shown
read only.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator

from . import db
from .config import get_settings

DEFAULTS: dict[str, Any] = {
    "organisation_name": "Cashflow Credit",
    "currency": "USD",
    "default_tenor_months": 6,
    "officer_approval_limit": 5000.0,
}


class OrgSettings(BaseModel):
    organisation_name: str
    currency: str
    default_tenor_months: int
    officer_approval_limit: float
    whatsapp_provider: str


class OrgSettingsPatch(BaseModel):
    """Partial update. Unknown keys (including the read-only ``whatsapp_provider``) are ignored."""

    organisation_name: str | None = Field(None, min_length=2, max_length=120)
    currency: str | None = Field(None, min_length=3, max_length=3)
    default_tenor_months: int | None = Field(None, ge=1, le=36)
    officer_approval_limit: float | None = Field(None, ge=0, le=100_000_000)

    @field_validator("currency")
    @classmethod
    def _upper(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if not v.isalpha():
            raise ValueError("Currency must be a three-letter code such as USD.")
        return v.upper()

    @field_validator("organisation_name")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return v.strip() if v is not None else v


def get_org_settings() -> OrgSettings:
    with db.connect() as conn:
        stored = db.get_settings_map(conn)
    values = {k: stored.get(k, default) for k, default in DEFAULTS.items()}
    return OrgSettings(**values, whatsapp_provider=get_settings().whatsapp_provider)


def update_org_settings(patch: OrgSettingsPatch) -> OrgSettings:
    changes = patch.model_dump(exclude_none=True)
    with db.connect() as conn:
        for key, value in changes.items():
            db.put_setting(conn, key, value)
    return get_org_settings()
