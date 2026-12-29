"""Credit applications: create, review, decide, disburse, audit.

An application stores a frozen copy of the assessment it was decided on,
so the decision can always be explained later even if the scoring model
changes. Every state change writes an audit event.

Status lifecycle::

    in_review --approve--> approved --disburse--> disbursed
        |  \\--decline--> declined
        |   \\-refer----> referred --approve/decline--> ...
        \\--withdraw--> withdrawn

Officer decisions that differ from the model (a different decision, a
larger amount or a longer tenor) are *overrides* and need a written reason.
"""

from __future__ import annotations

import math
import re
import threading
import uuid
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

import pandas as pd
from pydantic import BaseModel, Field

from . import db
from .config import get_settings
from .loan import BAND_POLICY, EXPOSURE_MULTIPLE, MAX_INSTALMENT_SHARE, STRESS_SHARE_OF_WORST_MONTH, annuity_factor
from .org_settings import get_org_settings
from .schemas import Assessment, MerchantInfo
from .service import assess, load_sample, sample_info
from .users import Role

Status = Literal["in_review", "approved", "declined", "referred", "disbursed", "withdrawn"]
Action = Literal["approve", "decline", "refer", "disburse", "withdraw"]
# How a disbursed loan is doing. Recorded by officers; this is the data that later re-fits the scorecard.
RepaymentStatus = Literal["current", "late", "defaulted", "repaid"]
AT_RISK = {"late", "defaulted"}

TRANSITIONS: dict[str, set[str]] = {
    "in_review": {"approve", "decline", "refer", "withdraw"},
    "referred": {"approve", "decline", "withdraw"},
    "approved": {"disburse", "decline", "withdraw"},
    "declined": {"refer"},
    "disbursed": set(),
    "withdrawn": set(),
}
ACTION_TO_STATUS: dict[str, str] = {
    "approve": "approved",
    "decline": "declined",
    "refer": "referred",
    "disburse": "disbursed",
    "withdraw": "withdrawn",
}
MIN_REASON_CHARS = 15
PHONE_RE = re.compile(r"^\+[1-9]\d{7,14}$")


class ApplicationError(ValueError):
    def __init__(self, message: str, status_code: int = 422):
        super().__init__(message)
        self.status_code = status_code


# ---------------------------------------------------------------- schemas


class ApplicationSummary(BaseModel):
    id: str
    reference: str
    merchant_name: str
    business_type: str | None
    location: str | None
    phone_masked: str | None
    currency: str
    source: str
    status: Status
    model_decision: str
    score: int
    band: str
    fraud_risk: str
    offered_amount: float
    approved_amount: float | None
    needs_callback: bool
    created_at: str
    updated_at: str


class Permissions(BaseModel):
    """What the current user may do with this application, so the console never re-implements the rules."""

    can_decide: bool
    actions: list[Action]
    reason: str | None


class Application(ApplicationSummary):
    phone: str | None
    approved_tenor: int | None
    decision_reason: str | None
    decided_by: str | None
    decided_at: str | None
    is_override: bool
    allowed_actions: list[str]
    assessment: Assessment
    permissions: Permissions | None = None
    repayment_status: RepaymentStatus | None = None
    repayment_note: str | None = None
    repayment_updated_at: str | None = None
    repayment_updated_by: str | None = None


class AuditEvent(BaseModel):
    id: int
    at: str
    actor: str
    actor_role: Role | None = None
    action: str
    detail: dict[str, Any]
    application_id: str | None = None
    reference: str | None = None


class ActivityEvent(AuditEvent):
    merchant_name: str | None = None


class PeriodMetrics(BaseModel):
    applications: int
    approved: int
    declined: int
    approval_rate: float
    approved_volume: float
    average_score: float
    fraud_referrals: int


class TrendPoint(BaseModel):
    date: str
    applications: int
    approved: int
    declined: int
    approved_volume: float


class PortfolioTrends(BaseModel):
    days: int
    start: str
    end: str
    points: list[TrendPoint]
    current: PeriodMetrics
    previous: PeriodMetrics


class DecisionIn(BaseModel):
    action: Action
    amount: float | None = Field(None, gt=0, description="Approved principal; defaults to the model offer")
    tenor_months: int | None = Field(None, ge=1, le=36)
    reason: str | None = Field(None, max_length=1000)


class ScheduleRow(BaseModel):
    n: int
    due_date: str
    opening_balance: float
    instalment: float
    interest: float
    principal: float
    closing_balance: float


class Schedule(BaseModel):
    amount: float
    tenor_months: int
    monthly_interest_rate: float
    instalment: float
    total_repayable: float
    total_interest: float
    currency: str
    rows: list[ScheduleRow]


class SimulationIn(BaseModel):
    amount: float = Field(..., gt=0, le=10_000_000)
    tenor_months: int = Field(..., ge=1, le=36)


class SimulationCheck(BaseModel):
    key: str
    label: str
    passed: bool
    detail: str


class Simulation(BaseModel):
    amount: float
    tenor_months: int
    monthly_interest_rate: float
    instalment: float
    total_repayable: float
    share_of_median_net: float
    worst_month_coverage: float
    verdict: Literal["within_policy", "needs_override", "outside_policy"]
    checks: list[SimulationCheck]
    currency: str


class RepaymentIn(BaseModel):
    status: RepaymentStatus
    note: str | None = Field(default=None, max_length=500)


class RepaymentBook(BaseModel):
    """Outcomes of disbursed loans. Portfolio at risk is the share of disbursed value that is late or defaulted."""

    disbursed_loans: int
    tracked_loans: int
    by_status: dict[str, int]
    at_risk_amount: float
    portfolio_at_risk: float


class PortfolioSummary(BaseModel):
    total_applications: int
    by_status: dict[str, int]
    approval_rate: float
    approved_volume: float
    disbursed_volume: float
    average_score: float
    fraud_referrals: int
    callbacks_requested: int
    score_distribution: dict[str, int]
    whatsapp_conversations: int
    repayments: RepaymentBook | None = None


# ---------------------------------------------------------------- helpers


def normalise_phone(raw: str | None) -> str | None:
    if raw is None:
        return None
    value = raw.strip().removeprefix("whatsapp:").replace(" ", "").replace("-", "")
    if not value:
        return None
    if value.startswith("00"):
        value = "+" + value[2:]
    if not value.startswith("+"):
        value = "+" + value
    if not PHONE_RE.match(value):
        raise ApplicationError("Phone number must be in international format, e.g. +263771234567.")
    return value


def mask_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    return phone[:4] + "•" * max(0, len(phone) - 7) + phone[-3:]


def _is_override(row: dict[str, Any]) -> bool:
    if row["status"] not in {"approved", "disbursed", "declined"}:
        return False
    model = row["model_decision"]
    if row["status"] in {"approved", "disbursed"}:
        if model != "approve":
            return True
        offered_tenor = Assessment.model_validate_json(row["assessment_json"]).loan.tenor_months
        return (row["approved_amount"] or 0) > row["offered_amount"] + 0.5 or (
            row["approved_tenor"] or 0
        ) > offered_tenor
    return model == "approve"


def _summary(row: dict[str, Any]) -> ApplicationSummary:
    return ApplicationSummary(
        **{k: row[k] for k in ApplicationSummary.model_fields if k in row and k not in {"needs_callback"}},
        phone_masked=mask_phone(row["phone"]),
        needs_callback=bool(row["needs_callback"]),
    )


def summary_from_row(row: dict[str, Any]) -> ApplicationSummary:
    return _summary(row)


def _full(row: dict[str, Any]) -> Application:
    base = _summary(row).model_dump()
    return Application(
        **base,
        phone=row["phone"],
        approved_tenor=row["approved_tenor"],
        decision_reason=row["decision_reason"],
        decided_by=row["decided_by"],
        decided_at=row["decided_at"],
        is_override=_is_override(row),
        allowed_actions=sorted(TRANSITIONS.get(row["status"], set())),
        assessment=Assessment.model_validate_json(row["assessment_json"]),
        repayment_status=row.get("repayment_status"),
        repayment_note=row.get("repayment_note"),
        repayment_updated_at=row.get("repayment_updated_at"),
        repayment_updated_by=row.get("repayment_updated_by"),
    )


# ---------------------------------------------------------------- commands


def create_application(
    df: pd.DataFrame,
    merchant: MerchantInfo,
    *,
    currency: str = "USD",
    phone: str | None = None,
    source: str = "web",
    sample_id: str | None = None,
    actor: str = "system",
    actor_role: str | None = None,
    use_llm: bool = True,
) -> Application:
    phone = normalise_phone(phone)
    result = assess(df, merchant, currency=currency, use_llm=use_llm)
    ts = db.now()
    with db.connect() as conn:
        app_id = uuid.uuid4().hex
        record = {
            "id": app_id,
            "reference": db.next_reference(conn),
            "merchant_name": merchant.name,
            "business_type": merchant.business_type,
            "location": merchant.location,
            "phone": phone,
            "currency": currency,
            "source": source,
            "sample_id": sample_id,
            "status": "in_review",
            "model_decision": result.loan.decision,
            "score": result.score.score,
            "band": result.score.band,
            "fraud_risk": result.fraud.risk_level,
            "offered_amount": result.loan.amount,
            "approved_amount": None,
            "approved_tenor": None,
            "decision_reason": None,
            "decided_by": None,
            "decided_at": None,
            "needs_callback": 0,
            "assessment_json": result.model_dump_json(),
            "created_at": ts,
            "updated_at": ts,
        }
        db.insert_application(conn, record)
        db.add_audit(
            conn,
            app_id,
            actor,
            "created",
            {
                "source": source,
                "transactions": result.features.transaction_count,
                "score": result.score.score,
                "band": result.score.band,
                "model_decision": result.loan.decision,
                "fraud_risk": result.fraud.risk_level,
            },
            actor_role=actor_role,
        )
        row = db.get_application(conn, app_id)
    assert row is not None
    return _full(row)


def create_from_sample(
    sample_id: str,
    *,
    phone: str | None = None,
    source: str = "web",
    actor: str = "system",
    actor_role: str | None = None,
) -> Application:
    try:
        df = load_sample(sample_id)
    except KeyError:
        raise ApplicationError(f"Unknown sample '{sample_id}'.", 404) from None
    info = sample_info(sample_id)
    return create_application(
        df, info, phone=phone, source=source, sample_id=sample_id, actor=actor, actor_role=actor_role
    )


def get_application(app_id: str) -> Application:
    with db.connect() as conn:
        row = db.get_application(conn, app_id)
    if row is None:
        raise ApplicationError("Application not found.", 404)
    return _full(row)


def list_applications(status: str | None = None, q: str | None = None) -> list[ApplicationSummary]:
    with db.connect() as conn:
        rows = db.list_applications(conn, status=status, q=q)
    return [_summary(r) for r in rows]


def audit_trail(app_id: str) -> list[AuditEvent]:
    app = get_application(app_id)
    with db.connect() as conn:
        return [AuditEvent(**e) for e in db.list_audit(conn, app.id)]


def approve_amount(app: Application, decision: DecisionIn) -> float:
    """The principal an approve or disburse puts at risk; used for policy and approval-limit checks."""
    if decision.action == "approve":
        return decision.amount if decision.amount is not None else app.assessment.loan.amount
    if decision.action == "disburse":
        return app.approved_amount or 0.0
    return 0.0


def decide(app_id: str, decision: DecisionIn, actor: str, actor_role: str | None = None) -> Application:
    """Apply an officer action with policy checks; returns the updated application."""
    app = get_application(app_id)
    if decision.action not in TRANSITIONS.get(app.status, set()):
        raise ApplicationError(f"Cannot {decision.action} an application that is {app.status.replace('_', ' ')}.", 409)

    reason = (decision.reason or "").strip()
    loan = app.assessment.loan
    features = app.assessment.features
    fields: dict[str, Any] = {"status": ACTION_TO_STATUS[decision.action]}
    override_reasons: list[str] = []

    if decision.action == "approve":
        amount = approve_amount(app, decision)
        tenor = (
            decision.tenor_months
            if decision.tenor_months is not None
            else (loan.tenor_months or get_org_settings().default_tenor_months)
        )
        if amount <= 0:
            raise ApplicationError("Enter an amount to approve; the model made no offer for this merchant.")
        exposure_cap = EXPOSURE_MULTIPLE * features.avg_monthly_inflow
        if amount > exposure_cap:
            raise ApplicationError(
                f"Amount exceeds the hard exposure limit of {exposure_cap:,.0f} "
                f"({EXPOSURE_MULTIPLE}x average monthly sales). This limit cannot be overridden."
            )
        if app.model_decision != "approve":
            override_reasons.append(f"model recommended {app.model_decision}")
        if amount > loan.amount + 0.5:
            override_reasons.append(f"amount above model offer of {loan.amount:,.0f}")
        if loan.tenor_months and tenor > loan.tenor_months:
            override_reasons.append(f"tenor above model tenor of {loan.tenor_months} months")
        fields |= {"approved_amount": round(amount, 2), "approved_tenor": tenor}
    elif decision.action == "decline" and app.model_decision == "approve" and app.status != "approved":
        override_reasons.append("model recommended approve")
    elif decision.action == "decline" and app.status == "approved":
        fields |= {"approved_amount": None, "approved_tenor": None}

    if decision.action in {"decline", "withdraw", "refer"} and len(reason) < MIN_REASON_CHARS:
        raise ApplicationError(f"Give a reason of at least {MIN_REASON_CHARS} characters for this action.")
    if override_reasons and len(reason) < MIN_REASON_CHARS:
        raise ApplicationError(
            "This is an override (" + "; ".join(override_reasons) + "). "
            f"Give a reason of at least {MIN_REASON_CHARS} characters."
        )

    if decision.action in {"approve", "decline", "refer"}:
        fields |= {"decision_reason": reason or None, "decided_by": actor, "decided_at": db.now()}

    with db.connect() as conn:
        db.update_application(conn, app.id, **fields)
        db.add_audit(
            conn,
            app.id,
            actor,
            decision.action,
            {
                "from": app.status,
                "to": fields["status"],
                "amount": fields.get("approved_amount"),
                "tenor_months": fields.get("approved_tenor"),
                "reason": reason or None,
                "override": override_reasons or None,
            },
            actor_role=actor_role,
        )
        row = db.get_application(conn, app.id)
    assert row is not None
    return _full(row)


def request_callback(app_id: str, actor: str, note: str = "") -> None:  # merchant-initiated (WhatsApp)
    with db.connect() as conn:
        db.update_application(conn, app_id, needs_callback=1)
        db.add_audit(conn, app_id, actor, "callback_requested", {"note": note or None})


def clear_callback(app_id: str, actor: str, actor_role: str | None = None) -> Application:
    app = get_application(app_id)
    with db.connect() as conn:
        db.update_application(conn, app.id, needs_callback=0)
        db.add_audit(conn, app.id, actor, "callback_done", {}, actor_role=actor_role)
    return get_application(app.id)


def record_repayment(app_id: str, body: RepaymentIn, actor: str, actor_role: str | None = None) -> Application:
    """Record how a disbursed loan is doing. Moving a loan to defaulted needs a note."""
    app = get_application(app_id)
    if app.status != "disbursed":
        raise ApplicationError("Repayments can only be recorded on a disbursed loan.", 409)
    note = (body.note or "").strip() or None
    if body.status == "defaulted" and len(note or "") < MIN_REASON_CHARS:
        raise ApplicationError(f"Say what happened in at least {MIN_REASON_CHARS} characters before marking a default.")
    with db.connect() as conn:
        db.update_application(
            conn,
            app.id,
            repayment_status=body.status,
            repayment_note=note,
            repayment_updated_at=db.now(),
            repayment_updated_by=actor,
        )
        db.add_audit(
            conn,
            app.id,
            actor,
            "repayment",
            {"from": app.repayment_status, "to": body.status, "note": note},
            actor_role=actor_role,
        )
    return get_application(app.id)


def repayment_book(rows: list[dict[str, Any]]) -> RepaymentBook:
    disbursed = [r for r in rows if r["status"] == "disbursed"]
    counts = {s: 0 for s in ("untracked", "current", "late", "defaulted", "repaid")}
    for r in disbursed:
        counts[r.get("repayment_status") or "untracked"] += 1
    total = sum(r["approved_amount"] or 0 for r in disbursed if r.get("repayment_status") != "repaid")
    at_risk = sum(r["approved_amount"] or 0 for r in disbursed if r.get("repayment_status") in AT_RISK)
    return RepaymentBook(
        disbursed_loans=len(disbursed),
        tracked_loans=len(disbursed) - counts["untracked"],
        by_status=counts,
        at_risk_amount=round(at_risk, 2),
        portfolio_at_risk=round(at_risk / total, 4) if total else 0.0,
    )


OUTCOME_COLUMNS = [
    "reference",
    "created_at",
    "decided_at",
    "currency",
    "score",
    "band",
    "probability_of_default",
    "fraud_risk",
    "model_decision",
    "approved_amount",
    "approved_tenor",
    "repayment_status",
    "repayment_updated_at",
]


def outcomes() -> tuple[list[str], list[list[Any]]]:
    """One row per disbursed loan with its score, features and outcome: the training set for re-fitting weights.

    No names or phone numbers: the reference is enough to trace a row back inside the console.
    """
    with db.connect() as conn:
        rows = [r for r in db.list_applications(conn, limit=100_000) if r["status"] == "disbursed"]
    feature_names: list[str] = []
    data: list[list[Any]] = []
    for r in sorted(rows, key=lambda r: r["created_at"]):
        assessment = Assessment.model_validate_json(r["assessment_json"])
        features = asdict(assessment.features)
        if not feature_names:
            feature_names = sorted(k for k, v in features.items() if isinstance(v, int | float))
        base = {**r, "probability_of_default": assessment.score.probability_of_default}
        data.append([base.get(c) for c in OUTCOME_COLUMNS] + [features.get(f) for f in feature_names])
    return OUTCOME_COLUMNS + feature_names, data


def record_event(
    app_id: str, actor: str, action: str, detail: dict | None = None, actor_role: str | None = None
) -> None:
    with db.connect() as conn:
        db.add_audit(conn, app_id, actor, action, detail, actor_role=actor_role)


# ---------------------------------------------------------------- calculators


def _add_months(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    year, month = d.year + y, m + 1
    days = [31, 29 if year % 4 == 0 and (year % 100 or year % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return date(year, month, min(d.day, days[month - 1]))


def amortisation(amount: float, rate: float, tenor: int, currency: str, start: date | None = None) -> Schedule:
    """Equal-instalment (annuity) schedule with interest on the declining balance."""
    if amount <= 0 or tenor <= 0:
        raise ApplicationError("No loan to schedule.")
    instalment = amount / annuity_factor(rate, tenor)
    start = start or datetime.now(UTC).date()
    balance = amount
    rows: list[ScheduleRow] = []
    for n in range(1, tenor + 1):
        interest = balance * rate
        principal = instalment - interest
        if n == tenor:  # absorb rounding in the final instalment
            principal = balance
        closing = max(balance - principal, 0.0)
        rows.append(
            ScheduleRow(
                n=n,
                due_date=_add_months(start, n).isoformat(),
                opening_balance=round(balance, 2),
                instalment=round(interest + principal, 2),
                interest=round(interest, 2),
                principal=round(principal, 2),
                closing_balance=round(closing, 2),
            )
        )
        balance = closing
    total = sum(r.instalment for r in rows)
    return Schedule(
        amount=round(amount, 2),
        tenor_months=tenor,
        monthly_interest_rate=rate,
        instalment=round(instalment, 2),
        total_repayable=round(total, 2),
        total_interest=round(total - amount, 2),
        currency=currency,
        rows=rows,
    )


def rate_for_band(band: str) -> float:
    policy = BAND_POLICY.get(band)
    return policy[1] if policy else 0.045


def schedule_for(app_id: str) -> Schedule:
    app = get_application(app_id)
    loan = app.assessment.loan
    amount = app.approved_amount or loan.amount
    tenor = app.approved_tenor or loan.tenor_months
    if not amount or not tenor:
        raise ApplicationError("This application has no loan amount to schedule.", 404)
    start = date.fromisoformat(app.decided_at[:10]) if app.decided_at else None
    return amortisation(amount, rate_for_band(app.band), tenor, app.currency, start)


def simulate(app_id: str, req: SimulationIn) -> Simulation:
    """What-if: check any amount/tenor against the same affordability policy the model uses."""
    app = get_application(app_id)
    f = app.assessment.features
    rate = rate_for_band(app.band)
    instalment = req.amount / annuity_factor(rate, req.tenor_months)
    median_net = f.median_monthly_net
    share = instalment / median_net if median_net > 0 else math.inf
    coverage = f.worst_month_net / instalment if instalment > 0 else 0.0
    exposure_cap = EXPOSURE_MULTIPLE * f.avg_monthly_inflow
    cur = app.currency

    checks = [
        SimulationCheck(
            key="affordability",
            label=f"Instalment within {MAX_INSTALMENT_SHARE:.0%} of typical monthly surplus",
            passed=share <= MAX_INSTALMENT_SHARE,
            detail=f"{share:.0%} of median net cash flow of {cur} {median_net:,.0f}"
            if math.isfinite(share)
            else "Median net cash flow is not positive",
        ),
        SimulationCheck(
            key="stress",
            label="Payable in the weakest month on record",
            passed=instalment <= STRESS_SHARE_OF_WORST_MONTH * f.worst_month_net,
            detail=f"Worst month net {cur} {f.worst_month_net:,.0f} covers the instalment {coverage:.1f}x",
        ),
        SimulationCheck(
            key="exposure",
            label=f"Principal within {EXPOSURE_MULTIPLE}x average monthly sales (hard limit)",
            passed=req.amount <= exposure_cap,
            detail=f"Limit {cur} {exposure_cap:,.0f}",
        ),
        SimulationCheck(
            key="band",
            label="Score band eligible for credit",
            passed=BAND_POLICY.get(app.band) is not None,
            detail=f"Band {app.band} ({app.assessment.score.band_label})",
        ),
    ]
    if not checks[2].passed:
        verdict = "outside_policy"
    elif all(c.passed for c in checks):
        verdict = "within_policy"
    else:
        verdict = "needs_override"
    return Simulation(
        amount=round(req.amount, 2),
        tenor_months=req.tenor_months,
        monthly_interest_rate=rate,
        instalment=round(instalment, 2),
        total_repayable=round(instalment * req.tenor_months, 2),
        share_of_median_net=round(share, 4) if math.isfinite(share) else 99.0,
        worst_month_coverage=round(coverage, 2),
        verdict=verdict,
        checks=checks,
        currency=cur,
    )


def portfolio_summary() -> PortfolioSummary:
    with db.connect() as conn:
        rows = db.list_applications(conn, limit=10_000)
        wa = len(db.list_sessions(conn))
    by_status: dict[str, int] = {s: 0 for s in TRANSITIONS}
    dist = {"A": 0, "B": 0, "C": 0, "D": 0, "E": 0}
    for r in rows:
        by_status[r["status"]] = by_status.get(r["status"], 0) + 1
        dist[r["band"]] = dist.get(r["band"], 0) + 1
    decided = by_status["approved"] + by_status["disbursed"] + by_status["declined"]
    approved = by_status["approved"] + by_status["disbursed"]
    return PortfolioSummary(
        total_applications=len(rows),
        by_status=by_status,
        approval_rate=round(approved / decided, 4) if decided else 0.0,
        approved_volume=round(sum(r["approved_amount"] or 0 for r in rows if r["status"] == "approved"), 2),
        disbursed_volume=round(sum(r["approved_amount"] or 0 for r in rows if r["status"] == "disbursed"), 2),
        average_score=round(sum(r["score"] for r in rows) / len(rows), 1) if rows else 0.0,
        fraud_referrals=sum(1 for r in rows if r["fraud_risk"] == "high"),
        callbacks_requested=sum(1 for r in rows if r["needs_callback"]),
        score_distribution=dist,
        whatsapp_conversations=wa,
        repayments=repayment_book(rows),
    )


def _day(ts: str) -> date:
    return datetime.fromisoformat(ts).date()


def portfolio_trends(days: int = 30) -> PortfolioTrends:
    """Daily activity for the last `days` days, plus the same metrics for the period before (for trend arrows)."""
    with db.connect() as conn:
        rows = db.list_applications(conn, limit=10_000)
        events = db.list_all_audit(conn)
    end = datetime.now(UTC).date()
    start = end - timedelta(days=days - 1)
    prev_start = start - timedelta(days=days)

    points = {
        start + timedelta(days=i): TrendPoint(
            date=(start + timedelta(days=i)).isoformat(), applications=0, approved=0, declined=0, approved_volume=0.0
        )
        for i in range(days)
    }
    for r in rows:
        d = _day(r["created_at"])
        if d in points:
            points[d].applications += 1
    for e in events:
        d = _day(e["at"])
        if d not in points:
            continue
        if e["action"] == "approve":
            points[d].approved += 1
            points[d].approved_volume = round(points[d].approved_volume + float(e["detail"].get("amount") or 0), 2)
        elif e["action"] == "decline":
            points[d].declined += 1

    def metrics(lo: date, hi: date) -> PeriodMetrics:
        created = [r for r in rows if lo <= _day(r["created_at"]) <= hi]
        window = [e for e in events if lo <= _day(e["at"]) <= hi]
        approved = [e for e in window if e["action"] == "approve"]
        declined = sum(1 for e in window if e["action"] == "decline")
        decided = len(approved) + declined
        return PeriodMetrics(
            applications=len(created),
            approved=len(approved),
            declined=declined,
            approval_rate=round(len(approved) / decided, 4) if decided else 0.0,
            approved_volume=round(sum(float(e["detail"].get("amount") or 0) for e in approved), 2),
            average_score=round(sum(r["score"] for r in created) / len(created), 1) if created else 0.0,
            fraud_referrals=sum(1 for r in created if r["fraud_risk"] == "high"),
        )

    return PortfolioTrends(
        days=days,
        start=start.isoformat(),
        end=end.isoformat(),
        points=list(points.values()),
        current=metrics(start, end),
        previous=metrics(prev_start, start - timedelta(days=1)),
    )


def activity(
    limit: int = 100,
    action: str | None = None,
    actor: str | None = None,
    q: str | None = None,
    since: str | None = None,
) -> list[ActivityEvent]:
    with db.connect() as conn:
        return [
            ActivityEvent(**e)
            for e in db.list_activity(conn, limit=limit, action=action, actor=actor, q=q, since=since)
        ]


# ---------------------------------------------------------------- demo data

# How long ago each demo application arrived, and hours between its events, so the
# dashboard's charts and trend arrows show a believable history on a fresh install.
DEMO_HISTORY: dict[str, tuple[float, float]] = {
    "tendai-grocery": (52, 40),
    "chipo-agro": (37, 30),
    "joseph-veg": (19, 26),
    "amina-salon": (8, 0),
    "quickcash-electronics": (3, 20),
}

DEMO_SCRIPT: list[tuple[str, str, list[tuple[str, dict]]]] = [
    (
        "tendai-grocery",
        "+263771000101",
        [
            ("approve", {"reason": "Steady daily trade verified against EcoCash statement."}),
            ("disburse", {}),
        ],
    ),
    ("amina-salon", "+254711000202", []),
    ("chipo-agro", "+263772000303", [("approve", {"reason": None})]),
    ("joseph-veg", "+260971000404", [("decline", {"reason": "Model decline confirmed: three loss-making months."})]),
    (
        "quickcash-electronics",
        "+256771000505",
        [("refer", {"reason": "Six fraud rules fired; send to the fraud desk for statement verification."})],
    ),
]


def seed_demo_data() -> int:
    """Create one application per sample merchant on an empty database."""
    with db.connect() as conn:
        if db.count_applications(conn):
            return 0
    created = 0
    for sample_id, phone, actions in DEMO_SCRIPT:
        app = create_from_sample(sample_id, phone=phone, source="demo", actor="Demo seed")
        for action, extra in actions:
            app = decide(app.id, DecisionIn(action=action, **extra), actor="Rudo Moyo", actor_role="officer")
        if sample_id in DEMO_HISTORY:
            days_ago, step = DEMO_HISTORY[sample_id]
            when = datetime.now(UTC).replace(hour=9, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
            with db.connect() as conn:
                db.backdate_application(conn, app.id, when, step)
        created += 1
    return created


_seed_lock = threading.Lock()
_seeded_paths: set[str] = set()


def ensure_demo_portfolio() -> None:
    """Load the demo portfolio on first use of an empty database (idempotent). Used as a FastAPI dependency."""
    s = get_settings()
    if not s.seed_demo_data or s.database_path in _seeded_paths:
        return
    with _seed_lock:
        if s.database_path not in _seeded_paths:
            seed_demo_data()
            _seeded_paths.add(s.database_path)
