"""The merchant-facing WhatsApp assistant.

It works "hand in hand" with the web console: the same assessment engine,
the same applications table and the same audit trail. A merchant can

* give consent (required before any personal data is processed),
* send a mobile-money, bank or sales statement (PDF, Excel, Word or CSV) to apply,
* or try a demo merchant,
* check their score, loan offer, application status and repayment schedule,
* ask a loan officer to call back,
* opt out at any time with STOP.

When an officer decides in the console, the merchant gets a WhatsApp update.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from .. import applications as apps
from .. import db, ingest
from ..config import get_settings
from ..schemas import MerchantInfo
from ..synth import PROFILES
from .providers import InboundMessage, ProviderError, provider_for

log = logging.getLogger(__name__)

BOT_ACTOR = "WhatsApp assistant"
SERVICE_WINDOW = timedelta(hours=24)

STATUS_TEXT = {
    "in_review": "being reviewed by a loan officer",
    "approved": "approved",
    "declined": "not approved this time",
    "referred": "with a senior officer for extra checks",
    "disbursed": "approved and paid out",
    "withdrawn": "withdrawn",
}

MENU = (
    "What would you like to do? Reply with a number:\n\n"
    "*1* My credit score\n"
    "*2* My loan offer\n"
    "*3* Application status\n"
    "*4* Repayment schedule\n"
    "*5* Apply with a new statement\n"
    "*6* Talk to a loan officer\n\n"
    "Reply *DEMO* to try a sample business, *HELP* for help or *STOP* to opt out."
)

CONSENT = (
    "👋 Welcome to *Cash-Flow Credit Assistant*.\n\n"
    "I can check what loan your business could safely afford, using your mobile-money or sales records "
    "instead of a credit history.\n\n"
    "To do that I need your permission to process the transactions you send me, and the phone number you "
    "are using, for this credit assessment only. You can withdraw at any time by replying STOP.\n\n"
    "Reply *YES* to agree or *NO* to decline."
)

HELP = (
    "ℹ️ *How this works*\n"
    "1. Download your statement as PDF, Excel, Word or CSV (it needs dates and amounts).\n"
    "2. Send it here as a document.\n"
    "3. I score your cash flow in seconds and a loan officer reviews the result.\n\n"
    "Your data is used for this assessment only. Reply *STOP* to opt out.\n\n" + MENU
)

YES = {"yes", "y", "agree", "i agree", "ok", "okay", "accept", "ehe", "hongu", "ndiri kubvuma"}
NO = {"no", "n", "decline", "kwete"}
STOP = {"stop", "unsubscribe", "opt out", "optout", "cancel"}
START = {"start", "hi", "hello", "hey", "mhoro", "makadii", "menu", "0"}


@dataclass
class BotReply:
    phone: str
    replies: list[str]


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower().strip(".!"))


def _money(cur: str, v: float) -> str:
    return f"{cur} {v:,.0f}"


class Bot:
    def __init__(self, channel: str):
        self.channel = channel

    # ------------------------------------------------------------ entry point

    def handle(self, msg: InboundMessage) -> BotReply:
        phone = apps.normalise_phone(msg.phone) or msg.phone
        with db.connect() as conn:
            if msg.provider_message_id and db.message_seen(conn, msg.provider_message_id):
                return BotReply(phone, [])  # provider retry: already handled
            body = msg.text or (f"[file] {msg.media_name}" if msg.media_ref or msg.media_bytes else "")
            db.add_message(
                conn, phone, "in", body or "[unsupported message]", self.channel, "received",
                msg.provider_message_id, msg.media_name,
            )  # fmt: skip
            session = db.upsert_session(conn, phone, channel=self.channel, last_inbound_at=db.now())

        replies = self._route(phone, session, msg)
        self._send(phone, replies)
        return BotReply(phone, replies)

    # ------------------------------------------------------------ routing

    def _route(self, phone: str, session: dict, msg: InboundMessage) -> list[str]:
        text = _norm(msg.text)
        has_file = bool(msg.media_ref or msg.media_bytes)

        if text in STOP:
            self._set(phone, state="opted_out", consent=0)
            self._audit_linked(phone, "whatsapp_opt_out", {})
            return [
                "You have opted out and will not receive more messages from us. Reply *START* any time to come back."
            ]

        if not session.get("consent"):
            if session.get("state") == "awaiting_consent" and text in YES:
                self._set(phone, consent=1, consent_at=db.now(), state="menu")
                self._audit_linked(phone, "whatsapp_consent_given", {})
                return ["✅ Thank you. Consent recorded.", MENU]
            if session.get("state") == "awaiting_consent" and text in NO:
                self._set(phone, state="declined_consent")
                return ["No problem, I won't process any of your data. Reply *START* if you change your mind."]
            self._set(phone, state="awaiting_consent")
            return [CONSENT]

        state = session.get("state") or "menu"

        if has_file:
            return self._handle_statement(phone, msg)
        if state == "awaiting_demo_choice" and text.isdigit():
            return self._handle_demo_choice(phone, int(text))
        if state == "awaiting_statement" and text and not text.isdigit() and text not in START | {"help", "?", "demo"}:
            return ["Please send your statement as a *document* (PDF, Excel, Word or CSV), or reply *MENU* to go back."]

        if text in START:
            self._set(phone, state="menu")
            return [MENU]
        if text in {"help", "?", "info"}:
            return [HELP]
        if text in {"1", "score", "my score", "credit score"}:
            return self._score(phone)
        if text in {"2", "loan", "offer", "loan offer"}:
            return self._offer(phone)
        if text in {"3", "status", "application"}:
            return self._status(phone)
        if text in {"4", "schedule", "repayments", "repayment schedule"}:
            return self._schedule(phone)
        if text in {"5", "apply", "upload", "statement"}:
            self._set(phone, state="awaiting_statement")
            return [
                "📄 Send your mobile-money or sales statement as a *document* (PDF, Excel, Word or CSV, max 5 MB).\n\n"
                "It needs a date column and an amount column; in/out direction and customer are optional. "
                "At least 10 transactions, ideally 6 months or more."
            ]
        if text in {"6", "agent", "officer", "call me", "human"}:
            return self._callback(phone)
        if text in {"demo", "try", "sample"}:
            self._set(phone, state="awaiting_demo_choice")
            lines = [f"*{i}* {p.name} ({p.location.split(',')[0]})" for i, p in enumerate(PROFILES, start=1)]
            return ["Pick a sample business to try. Reply with a number:\n\n" + "\n".join(lines)]
        return ["Sorry, I didn't understand that.", MENU]

    # ------------------------------------------------------------ actions

    def _linked(self, phone: str) -> apps.Application | None:
        with db.connect() as conn:
            row = db.latest_application_for_phone(conn, phone)
        return apps.get_application(row["id"]) if row else None

    def _no_application(self) -> list[str]:
        return [
            "I can't find an application for this number yet.\n\n"
            "Reply *5* to apply with your statement, or *DEMO* to try a sample business."
        ]

    def _score(self, phone: str) -> list[str]:
        app = self._linked(phone)
        if not app:
            return self._no_application()
        s = app.assessment.score
        good = "\n".join(f"✅ {r.explanation}" for r in s.positive_reasons[:2])
        bad = "\n".join(f"⚠️ {r.explanation}" for r in s.negative_reasons[:2])
        return [
            f"📊 *Your cash-flow credit score: {s.score}* / 850\n"
            f"Band {s.band} · {s.band_label}\n\n"
            + (f"*Helping you*\n{good}\n\n" if good else "")
            + (f"*Holding you back*\n{bad}" if bad else "")
        ]

    def _offer(self, phone: str) -> list[str]:
        app = self._linked(phone)
        if not app:
            return self._no_application()
        loan = app.assessment.loan
        cur = app.currency
        if app.status in {"approved", "disbursed"} and app.approved_amount:
            sched = apps.schedule_for(app.id)
            return [
                f"🎉 *Approved: {_money(cur, app.approved_amount)}*\n"
                f"{sched.tenor_months} months · {_money(cur, sched.instalment)} per month\n"
                f"Total to repay: {_money(cur, sched.total_repayable)}\n\n"
                "Reply *4* for your repayment dates."
            ]
        if app.status == "declined" or loan.decision == "decline":
            tips = app.assessment.narrative.text.split("\n\n")[-1]
            return [f"We can't safely offer a loan right now.\n\n{tips}"]
        if loan.decision == "refer" or app.status == "referred":
            return [
                "Your cash flow could support a loan, but some transactions need to be checked by a loan "
                "officer first. You'll get a message here as soon as they finish. Reply *6* to request a call."
            ]
        return [
            f"💰 *Indicative offer: up to {_money(cur, loan.amount)}*\n"
            f"{loan.tenor_months} months · about {_money(cur, loan.instalment)} per month\n"
            f"That's no more than {loan.max_instalment_share:.0%} of a typical month's spare cash, and payable even "
            "in your weakest month.\n\n"
            f"Status: {STATUS_TEXT[app.status]}. This offer is final only once an officer approves it."
        ]

    def _status(self, phone: str) -> list[str]:
        app = self._linked(phone)
        if not app:
            return self._no_application()
        extra = ""
        if app.needs_callback:
            extra = "\nA loan officer will call you back."
        return [f"📁 Application *{app.reference}* for {app.merchant_name}\nStatus: *{STATUS_TEXT[app.status]}*{extra}"]

    def _schedule(self, phone: str) -> list[str]:
        app = self._linked(phone)
        if not app:
            return self._no_application()
        try:
            sched = apps.schedule_for(app.id)
        except apps.ApplicationError:
            return ["There's no loan to schedule for your application."]
        heading = "Your repayment schedule" if app.status in {"approved", "disbursed"} else "Indicative schedule"
        lines = [f"{r.n:>2}. {r.due_date}  {_money(app.currency, r.instalment)}" for r in sched.rows[:12]]
        return [
            f"🗓️ *{heading}*\n```" + "\n".join(lines) + "```\n"
            f"Total {_money(app.currency, sched.total_repayable)} incl. {_money(app.currency, sched.total_interest)} interest."
        ]

    def _callback(self, phone: str) -> list[str]:
        app = self._linked(phone)
        if not app:
            return ["A loan officer can help once you've applied. Reply *5* to apply or *DEMO* to try a sample."]
        apps.request_callback(app.id, BOT_ACTOR, "Requested on WhatsApp")
        return [f"☎️ Done. A loan officer will call you about *{app.reference}* within one business day."]

    def _handle_demo_choice(self, phone: str, choice: int) -> list[str]:
        if not 1 <= choice <= len(PROFILES):
            return [f"Please reply with a number from 1 to {len(PROFILES)}."]
        profile = PROFILES[choice - 1]
        app = apps.create_from_sample(profile.id, phone=phone, source="whatsapp", actor=BOT_ACTOR)
        self._set(phone, state="menu", application_id=app.id)
        return [self._received(app), MENU]

    def _handle_statement(self, phone: str, msg: InboundMessage) -> list[str]:
        provider = provider_for(self.channel)
        try:
            filename, content = provider.fetch_media(msg)
            df = ingest.from_upload(filename, content)
            name = (msg.profile_name or "").strip() or f"WhatsApp merchant {phone[-4:]}"
            app = apps.create_application(df, MerchantInfo(name=name), phone=phone, source="whatsapp", actor=BOT_ACTOR)
        except (ingest.IngestError, ProviderError) as exc:
            return [
                f"I couldn't read that file: {exc}\n\nSend a PDF, Excel, Word or CSV statement with dates and amounts."
            ]
        except Exception:  # never leave the merchant without an answer
            log.exception("Statement processing failed")
            return ["Sorry, something went wrong while reading your statement. Please try again in a few minutes."]
        self._set(phone, state="menu", application_id=app.id)
        return [self._received(app), MENU]

    @staticmethod
    def _received(app: apps.Application) -> str:
        a = app.assessment
        line = {
            "approve": f"Indicative offer: up to *{_money(app.currency, a.loan.amount)}* over {a.loan.tenor_months} months.",
            "refer": "Some transactions need a manual check before we can make an offer.",
            "decline": "We can't safely offer a loan from these records yet. Reply *2* for tips.",
        }[a.loan.decision]
        return (
            f"✅ Statement received: {a.features.transaction_count:,} transactions "
            f"({a.features.period_start} to {a.features.period_end}).\n\n"
            f"Reference *{app.reference}*\nScore *{a.score.score}* (band {a.score.band})\n{line}\n\n"
            "A loan officer will review it and I'll message you here with the decision."
        )

    # ------------------------------------------------------------ helpers

    def _set(self, phone: str, **fields) -> None:
        with db.connect() as conn:
            db.upsert_session(conn, phone, **fields)

    def _audit_linked(self, phone: str, action: str, detail: dict) -> None:
        app = self._linked(phone)
        if app:
            apps.record_event(app.id, BOT_ACTOR, action, detail)

    def _send(self, phone: str, replies: list[str]) -> None:
        provider = provider_for(self.channel)
        for body in replies:
            result = provider.send_text(phone, body)
            with db.connect() as conn:
                db.add_message(conn, phone, "out", body, self.channel, result.status, result.provider_message_id)


# ---------------------------------------------------------------- officer → merchant notifications


def decision_message(app: apps.Application) -> str | None:
    cur = app.currency
    if app.status == "approved" and app.approved_amount:
        sched = apps.schedule_for(app.id)
        return (
            f"🎉 Good news! Your application *{app.reference}* is approved for "
            f"*{_money(cur, app.approved_amount)}* over {sched.tenor_months} months "
            f"({_money(cur, sched.instalment)} per month).\n\nReply *4* for your repayment dates."
        )
    if app.status == "disbursed":
        return f"💸 Your loan for *{app.reference}* has been paid out. Your first repayment is due on {apps.schedule_for(app.id).rows[0].due_date}."
    if app.status == "declined":
        return (
            f"Your application *{app.reference}* was not approved this time. Reply *2* for tips on improving "
            "your score, or *6* to talk to a loan officer."
        )
    if app.status == "referred":
        return f"Your application *{app.reference}* needs a few extra checks. A loan officer will be in touch."
    return None


def notify_decision(app: apps.Application) -> dict:
    """Message the merchant about an officer decision, respecting consent and WhatsApp's 24-hour window."""
    if not app.phone:
        return {"sent": False, "reason": "no_phone"}
    body = decision_message(app)
    if body is None:
        return {"sent": False, "reason": "nothing_to_send"}
    with db.connect() as conn:
        session = db.get_session(conn, app.phone)
    if not session or not session.get("consent"):
        return {"sent": False, "reason": "no_whatsapp_consent"}

    channel = session["channel"]
    provider = provider_for(channel)
    last_in = session.get("last_inbound_at")
    in_window = bool(last_in) and datetime.now(UTC) - datetime.fromisoformat(last_in) < SERVICE_WINDOW
    template = get_settings().meta_decision_template
    if channel == "meta" and not in_window:
        # Outside the 24-hour service window WhatsApp only allows pre-approved templates.
        if not template:
            apps.record_event(app.id, "system", "whatsapp_notify_skipped", {"reason": "outside_24h_no_template"})
            return {"sent": False, "reason": "outside_24h_window"}
        result = provider.send_template(app.phone, template, [app.reference, STATUS_TEXT[app.status]])
    else:
        result = provider.send_text(app.phone, body)
    with db.connect() as conn:
        db.add_message(conn, app.phone, "out", body, channel, result.status, result.provider_message_id)
    apps.record_event(app.id, "system", "whatsapp_notified", {"status": result.status, "channel": channel})
    return {"sent": result.ok, "status": result.status, "channel": channel}
