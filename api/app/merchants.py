"""Merchant profiles, derived from applications.

There is no merchants table: a merchant is every application that shares a
normalised business name ("Tendai's Grocery " and "tendais grocery" are the
same shop). The id is a slug of that name, so it is stable across restarts
and needs no migration. When a real customer master exists, this module is
the one place to change.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from pydantic import BaseModel

from . import applications as apps
from . import db


class MerchantSummary(BaseModel):
    id: str
    name: str
    phone: str | None
    sector: str | None
    location: str | None
    applications: int
    latest_status: apps.Status
    latest_score: int | None
    latest_band: str | None
    total_approved: float
    total_disbursed: float
    currency: str
    whatsapp_consent: bool
    last_activity_at: str


class WhatsAppLink(BaseModel):
    phone: str
    consent: bool
    opted_out: bool
    last_message_at: str | None


class MerchantProfile(MerchantSummary):
    application_list: list[apps.ApplicationSummary]
    whatsapp: WhatsAppLink | None
    timeline: list[apps.AuditEvent]


def normalise_name(name: str) -> str:
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"['’`]", "", text)  # "Tendai's" == "Tendais"
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def merchant_id(name: str) -> str:
    return normalise_name(name).replace(" ", "-") or "unnamed"


def _groups(conn: Any) -> dict[str, list[dict[str, Any]]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for row in db.list_applications(conn, limit=100_000):  # newest first
        groups.setdefault(merchant_id(row["merchant_name"]), []).append(row)
    return groups


def _first(rows: list[dict[str, Any]], key: str) -> Any:
    return next((r[key] for r in rows if r.get(key)), None)


def _phones(rows: list[dict[str, Any]]) -> list[str]:
    seen: list[str] = []
    for r in rows:
        if r["phone"] and r["phone"] not in seen:
            seen.append(r["phone"])
    return seen


def _build(conn: Any, mid: str, rows: list[dict[str, Any]], *, mask: bool) -> tuple[MerchantSummary, dict]:
    latest = rows[0]
    phones = _phones(rows)
    sessions = {p: db.get_session(conn, p) for p in phones}
    last_messages = {p: db.last_message_at(conn, p) for p in phones}
    activity = [r["updated_at"] for r in rows] + [m for m in last_messages.values() if m]
    phone = phones[0] if phones else None
    summary = MerchantSummary(
        id=mid,
        name=latest["merchant_name"].strip(),
        phone=apps.mask_phone(phone) if mask else phone,
        sector=_first(rows, "business_type"),
        location=_first(rows, "location"),
        applications=len(rows),
        latest_status=latest["status"],
        latest_score=latest["score"],
        latest_band=latest["band"],
        total_approved=round(
            sum(r["approved_amount"] or 0 for r in rows if r["status"] in {"approved", "disbursed"}), 2
        ),
        total_disbursed=round(sum(r["approved_amount"] or 0 for r in rows if r["status"] == "disbursed"), 2),
        currency=latest["currency"],
        whatsapp_consent=any(bool(s and s["consent"]) for s in sessions.values()),
        last_activity_at=max(activity),
    )
    return summary, {"phones": phones, "sessions": sessions, "last_messages": last_messages}


def list_merchants(q: str | None = None) -> list[MerchantSummary]:
    """All merchants, most recently active first. Phone numbers are masked in lists."""
    needle = normalise_name(q or "")
    with db.connect() as conn:
        out = []
        for mid, rows in _groups(conn).items():
            if needle:
                haystack = " ".join(
                    normalise_name(r.get(k) or "") for r in rows for k in ("merchant_name", "location", "business_type")
                )
                digits = re.sub(r"\D", "", q or "")
                phone_hit = len(digits) >= 4 and any(digits in (r["phone"] or "") for r in rows)
                if needle not in haystack and not phone_hit:
                    continue
            out.append(_build(conn, mid, rows, mask=True)[0])
    return sorted(out, key=lambda m: m.last_activity_at, reverse=True)


def get_merchant(mid: str) -> MerchantProfile:
    with db.connect() as conn:
        rows = _groups(conn).get(mid)
        if not rows:
            raise apps.ApplicationError("Merchant not found.", 404)
        summary, extra = _build(conn, mid, rows, mask=False)
        timeline = db.list_audit_for_applications(conn, [r["id"] for r in rows], limit=50)
    whatsapp = None
    for phone in extra["phones"]:  # newest application's number first
        session = extra["sessions"][phone]
        if session is not None:
            whatsapp = WhatsAppLink(
                phone=phone,
                consent=bool(session["consent"]),
                opted_out=session["state"] == "opted_out",
                last_message_at=extra["last_messages"][phone],
            )
            break
    return MerchantProfile(
        **summary.model_dump(),
        application_list=[apps.summary_from_row(r) for r in rows],
        whatsapp=whatsapp,
        timeline=[apps.AuditEvent(**e) for e in timeline],
    )
