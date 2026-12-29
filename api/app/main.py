"""FastAPI application."""

from __future__ import annotations

import csv
import io
import logging
import os

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from . import __version__, db, ingest, users
from . import applications as apps
from .auth import Principal, current_user, require_writer
from .config import get_settings
from .permissions import check_decision, with_permissions
from .routes_accounts import router as accounts_router
from .schemas import Assessment, AssessRequest, MerchantInfo, SampleSummary
from .security import SecurityMiddleware, rate_limit
from .service import assess, list_samples, load_sample, sample_info
from .whatsapp.bot import Bot, notify_decision
from .whatsapp.providers import InboundMessage, MetaCloudProvider, TwilioProvider

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

TAGS = [
    {"name": "accounts", "description": "Sign-in, your profile, and user management (admin)."},
    {"name": "merchants", "description": "Merchant profiles derived from their applications."},
    {"name": "settings", "description": "Organisation settings (admin to change)."},
    {"name": "applications", "description": "Loan-officer workflow: applications, decisions, audit trail."},
    {"name": "assessment", "description": "Stateless scoring of transaction data."},
    {"name": "whatsapp", "description": "Merchant WhatsApp assistant: webhooks and simulator."},
    {"name": "samples", "description": "Built-in synthetic merchants."},
    {"name": "meta", "description": "Health and service information."},
]

app = FastAPI(
    title="Cash-Flow Credit Assistant API",
    version=__version__,
    openapi_tags=TAGS,
    description=(
        "Explainable cash-flow credit scoring, safe loan sizing, fraud flags, a loan-officer workflow and a "
        "WhatsApp assistant for African SMEs. Synthetic data only; not financial advice."
    ),
)

app.add_middleware(SecurityMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-API-Key", "X-Officer", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)


@app.exception_handler(apps.ApplicationError)
async def application_error(_: Request, exc: apps.ApplicationError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


@app.exception_handler(users.UserError)
async def user_error(_: Request, exc: users.UserError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    """Errors are always one plain sentence (docs/ACCOUNTS.md); the first problem is enough to act on."""
    errors = exc.errors()
    if not errors:
        return JSONResponse(status_code=422, content={"detail": "The request is not valid."})
    first = errors[0]
    field = ".".join(str(p) for p in first.get("loc", ()) if p not in ("body", "query", "path", "header", "form"))
    message = str(first.get("msg", "is not valid")).removeprefix("Value error, ").rstrip(".")
    detail = f"{field}: {message}." if field else f"{message}."
    return JSONResponse(status_code=422, content={"detail": detail})


ensure_seeded = apps.ensure_demo_portfolio


# Any signed-in user (viewer, officer, admin) or service key may read.
signed_in = [Depends(current_user), Depends(ensure_seeded)]


app.include_router(accounts_router)


# ================================================================== meta


@app.get("/", include_in_schema=False)
def root() -> RedirectResponse:
    """The API has no UI of its own; send people who open it in a browser to the interactive docs."""
    return RedirectResponse("/docs")


@app.get("/health", tags=["meta"])
def health() -> dict:
    s = get_settings()
    try:
        with db.connect() as conn:
            conn.execute("SELECT 1")
        database = "ok"
    except Exception:
        database = "error"
    return {
        "status": "ok" if database == "ok" else "degraded",
        "version": __version__,
        "llm_enabled": bool(os.getenv("OPENAI_API_KEY")),
        "auth_enabled": s.auth_enabled,
        "database": database,
        "database_engine": "postgres" if db.using_postgres() else "sqlite",
        "whatsapp_provider": s.whatsapp_provider,
        "demo_accounts": _demo_accounts(),
    }


def _demo_accounts() -> bool:
    try:
        users.ensure_accounts()
        return users.demo_accounts_available()
    except Exception:
        return False


# ================================================================== stateless assessment (v1, unchanged)


@app.get("/api/samples", response_model=list[SampleSummary], tags=["samples"])
def samples() -> list[SampleSummary]:
    """List the built-in synthetic merchants."""
    return list_samples()


@app.get("/api/samples/{sample_id}/assessment", response_model=Assessment, tags=["samples"])
def assess_sample(
    sample_id: str, llm: bool = Query(True, description="Use the LLM narrative if a key is configured")
) -> Assessment:
    """Run a full assessment on one of the built-in sample merchants."""
    try:
        df = load_sample(sample_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown sample '{sample_id}'") from None
    return assess(df, sample_info(sample_id), use_llm=llm)


@app.post("/api/assess", response_model=Assessment, tags=["assessment"], dependencies=[Depends(rate_limit("assess"))])
def assess_json(req: AssessRequest, llm: bool = Query(True)) -> Assessment:
    """Assess a merchant from a JSON list of transactions (nothing is stored)."""
    try:
        df = ingest.from_records([t.model_dump() for t in req.transactions])
    except ingest.IngestError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return assess(df, MerchantInfo(name=req.merchant_name), currency=req.currency, use_llm=llm)


async def _read_upload(file: UploadFile) -> bytes:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 10 MB).")
    name = (file.filename or "").lower()
    if name and "." in name and not name.endswith(ingest.SUPPORTED_EXTENSIONS):
        raise HTTPException(status_code=415, detail=f"Upload a {ingest.SUPPORTED_LABEL} file.")
    return content


@app.post(
    "/api/assess/upload", response_model=Assessment, tags=["assessment"], dependencies=[Depends(rate_limit("assess"))]
)
async def assess_upload(
    file: UploadFile = File(..., description="Statement as CSV, Excel (.xlsx), Word (.docx), PDF or JSON"),
    merchant_name: str = Form("Uploaded merchant", max_length=120),
    currency: str = Form("USD", min_length=3, max_length=3),
    llm: bool = Query(True),
) -> Assessment:
    """Assess a merchant from an uploaded CSV/JSON file (nothing is stored)."""
    content = await _read_upload(file)
    try:
        df = ingest.from_upload(file.filename or "", content)
    except ingest.IngestError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return assess(df, MerchantInfo(name=merchant_name), currency=currency.upper(), use_llm=llm)


# ================================================================== applications (officer console)


class SampleApplicationIn(BaseModel):
    sample_id: str = Field(..., max_length=60)
    phone: str | None = Field(None, max_length=20, description="Merchant WhatsApp number, international format")


class DecisionResult(BaseModel):
    application: apps.Application
    whatsapp: dict


@app.get("/api/portfolio/summary", response_model=apps.PortfolioSummary, tags=["applications"], dependencies=signed_in)
def portfolio() -> apps.PortfolioSummary:
    """Headline numbers for the overview dashboard."""
    return apps.portfolio_summary()


@app.get("/api/portfolio/trends", response_model=apps.PortfolioTrends, tags=["applications"], dependencies=signed_in)
def portfolio_trends(days: int = Query(30, ge=7, le=365)) -> apps.PortfolioTrends:
    """Daily activity for the chosen period, plus the period before it for trend arrows."""
    return apps.portfolio_trends(days)


@app.get("/api/activity", response_model=list[apps.ActivityEvent], tags=["applications"], dependencies=signed_in)
def activity_log(
    limit: int = Query(100, ge=1, le=500),
    action: str | None = Query(None, max_length=40),
    actor: str | None = Query(None, max_length=120),
    q: str | None = Query(None, max_length=80),
    since: str | None = Query(None, max_length=40),
) -> list[apps.ActivityEvent]:
    """Every event across all applications, newest first (the console's activity log and notifications)."""
    return apps.activity(limit=limit, action=action, actor=actor, q=q, since=since)


@app.get(
    "/api/applications", response_model=list[apps.ApplicationSummary], tags=["applications"], dependencies=signed_in
)
def applications_list(
    status: apps.Status | None = None, q: str | None = Query(None, max_length=80)
) -> list[apps.ApplicationSummary]:
    """List applications, newest first. Phone numbers are masked in lists."""
    return apps.list_applications(status=status, q=q)


@app.post(
    "/api/applications",
    response_model=apps.Application,
    status_code=201,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded), Depends(rate_limit("assess"))],
)
def applications_from_sample(body: SampleApplicationIn, who: Principal = Depends(require_writer)) -> apps.Application:
    """Open an application for one of the sample merchants (officers and admins)."""
    created = apps.create_from_sample(
        body.sample_id, phone=body.phone, source="web", actor=who.name, actor_role=who.role
    )
    return with_permissions(who, created)


@app.post(
    "/api/applications/upload",
    response_model=apps.Application,
    status_code=201,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded), Depends(rate_limit("assess"))],
)
async def applications_upload(
    file: UploadFile = File(...),
    merchant_name: str = Form(..., min_length=2, max_length=120),
    business_type: str | None = Form(None, max_length=120),
    location: str | None = Form(None, max_length=120),
    currency: str = Form("USD", min_length=3, max_length=3),
    phone: str | None = Form(None, max_length=20),
    consent: bool = Form(False, description="Merchant consented to processing of their data"),
    who: Principal = Depends(require_writer),
) -> apps.Application:
    """Open an application from an uploaded statement. Requires recorded merchant consent."""
    if not consent:
        raise HTTPException(status_code=422, detail="Record the merchant's consent before uploading their data.")
    content = await _read_upload(file)
    try:
        df = ingest.from_upload(file.filename or "", content)
    except ingest.IngestError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    info = MerchantInfo(name=merchant_name.strip(), business_type=business_type or None, location=location or None)
    created = apps.create_application(
        df, info, currency=currency.upper(), phone=phone, source="web", actor=who.name, actor_role=who.role
    )
    apps.record_event(created.id, who.name, "consent_recorded", {"channel": "web"}, actor_role=who.role)
    return with_permissions(who, created)


@app.get(
    "/api/applications/{app_id}",
    response_model=apps.Application,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded)],
)
def application_detail(app_id: str, who: Principal = Depends(current_user)) -> apps.Application:
    """Full application, plus ``permissions``: what the current user may do with it."""
    return with_permissions(who, apps.get_application(app_id))


@app.post(
    "/api/applications/{app_id}/decision",
    response_model=DecisionResult,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded)],
)
def application_decide(app_id: str, body: apps.DecisionIn, who: Principal = Depends(current_user)) -> DecisionResult:
    """Approve, decline, refer, disburse or withdraw. Overrides of the model need a written reason.

    Viewers cannot decide; officers can approve or disburse only up to their approval limit.
    The merchant is told on WhatsApp if they have a consented conversation.
    """
    check_decision(who, apps.get_application(app_id), body)
    updated = apps.decide(app_id, body, who.name, actor_role=who.role)
    try:
        wa = notify_decision(updated)
    except Exception:  # the decision stands even if the message fails
        log.exception("WhatsApp notification failed")
        wa = {"sent": False, "reason": "error"}
    return DecisionResult(application=with_permissions(who, apps.get_application(updated.id)), whatsapp=wa)


@app.post(
    "/api/applications/{app_id}/callback/done",
    response_model=apps.Application,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded)],
)
def application_callback_done(app_id: str, who: Principal = Depends(require_writer)) -> apps.Application:
    """Mark a merchant's call-back request as handled."""
    return with_permissions(who, apps.clear_callback(app_id, who.name, actor_role=who.role))


@app.post(
    "/api/applications/{app_id}/repayment",
    response_model=apps.Application,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded)],
)
def application_repayment(
    app_id: str, body: apps.RepaymentIn, who: Principal = Depends(require_writer)
) -> apps.Application:
    """Record how a disbursed loan is doing: current, late, defaulted (needs a note) or repaid."""
    return with_permissions(who, apps.record_repayment(app_id, body, who.name, actor_role=who.role))


@app.get("/api/outcomes.csv", tags=["applications"], dependencies=signed_in)
def outcomes_csv() -> Response:
    """Disbursed loans with score, features and repayment outcome, for re-fitting the scorecard. No names or phones."""
    header, rows = apps.outcomes()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    for row in rows:
        writer.writerow(["'" + v if isinstance(v, str) and v[:1] in "=+-@" else v for v in row])
    return Response(
        buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="loan-outcomes.csv"'},
    )


@app.get(
    "/api/applications/{app_id}/audit",
    response_model=list[apps.AuditEvent],
    tags=["applications"],
    dependencies=signed_in,
)
def application_audit(app_id: str) -> list[apps.AuditEvent]:
    return apps.audit_trail(app_id)


@app.get(
    "/api/applications/{app_id}/schedule", response_model=apps.Schedule, tags=["applications"], dependencies=signed_in
)
def application_schedule(app_id: str) -> apps.Schedule:
    """Repayment schedule for the approved (or offered) amount."""
    return apps.schedule_for(app_id)


@app.post(
    "/api/applications/{app_id}/simulate", response_model=apps.Simulation, tags=["applications"], dependencies=signed_in
)
def application_simulate(app_id: str, body: apps.SimulationIn) -> apps.Simulation:
    """What-if: test another amount or tenor against the affordability policy."""
    return apps.simulate(app_id, body)


@app.get("/api/applications/{app_id}/conversation", tags=["applications"], dependencies=signed_in)
def application_conversation(app_id: str) -> list[dict]:
    """The merchant's WhatsApp conversation, if any."""
    application = apps.get_application(app_id)
    if not application.phone:
        return []
    with db.connect() as conn:
        return db.list_messages(conn, application.phone)


# ================================================================== WhatsApp


@app.get("/api/whatsapp/status", tags=["whatsapp"], dependencies=signed_in)
def whatsapp_status() -> dict:
    s = get_settings()
    meta, twilio = MetaCloudProvider(s), TwilioProvider(s)
    base = s.public_base_url or "https://<your-api-host>"
    return {
        "active_provider": s.whatsapp_provider,
        "providers": {
            "simulator": {"configured": True},
            "meta": {"configured": meta.configured(), "webhook_url": f"{base}/webhooks/whatsapp/meta"},
            "twilio": {"configured": twilio.configured(), "webhook_url": f"{base}/webhooks/whatsapp/twilio"},
        },
        "decision_template": bool(s.meta_decision_template),
    }


@app.get("/api/whatsapp/conversations", tags=["whatsapp"], dependencies=signed_in)
def whatsapp_conversations() -> list[dict]:
    with db.connect() as conn:
        return db.list_sessions(conn)


@app.get("/api/whatsapp/conversations/{phone}", tags=["whatsapp"], dependencies=signed_in)
def whatsapp_conversation(phone: str) -> dict:
    phone = apps.normalise_phone(phone) or phone
    with db.connect() as conn:
        return {"session": db.get_session(conn, phone), "messages": db.list_messages(conn, phone)}


@app.delete(
    "/api/whatsapp/conversations/{phone}",
    tags=["whatsapp"],
    dependencies=[Depends(require_writer), Depends(ensure_seeded)],
    status_code=204,
)
def whatsapp_reset(phone: str) -> Response:
    """Delete a *simulator* conversation so a demo can start again. Real conversations cannot be deleted here."""
    phone = apps.normalise_phone(phone) or phone
    with db.connect() as conn:
        session = db.get_session(conn, phone)
        if session is None:
            raise HTTPException(status_code=404, detail="No conversation for that number.")
        if session["channel"] != "simulator":
            raise HTTPException(status_code=403, detail="Only simulator conversations can be reset.")
        conn.execute("DELETE FROM wa_messages WHERE phone = ? AND channel = 'simulator'", (phone,))
        conn.execute("DELETE FROM wa_sessions WHERE phone = ?", (phone,))
    return Response(status_code=204)


@app.post(
    "/api/whatsapp/simulate",
    tags=["whatsapp"],
    dependencies=[Depends(require_writer), Depends(ensure_seeded), Depends(rate_limit("bot"))],
)
async def whatsapp_simulate(
    phone: str = Form(..., max_length=20),
    text: str = Form("", max_length=1000),
    profile_name: str | None = Form(None, max_length=80),
    file: UploadFile | None = File(None),
) -> dict:
    """Talk to the bot exactly as a merchant would, without WhatsApp. Never sends real messages."""
    try:
        phone = apps.normalise_phone(phone) or ""
    except apps.ApplicationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    msg = InboundMessage(phone=phone, text=text, profile_name=profile_name)
    if file is not None and file.filename:
        msg.media_bytes = await _read_upload(file)
        msg.media_name = file.filename
    reply = Bot("simulator").handle(msg)
    return {"phone": reply.phone, "replies": reply.replies}


@app.get("/webhooks/whatsapp/meta", tags=["whatsapp"], response_class=PlainTextResponse)
def meta_verify(
    hub_mode: str | None = Query(None, alias="hub.mode"),
    hub_verify_token: str | None = Query(None, alias="hub.verify_token"),
    hub_challenge: str = Query("", alias="hub.challenge", max_length=200),
) -> str:
    """Webhook verification handshake from Meta."""
    if not MetaCloudProvider(get_settings()).verify_subscription(hub_mode, hub_verify_token):
        raise HTTPException(status_code=403, detail="Verification failed.")
    return hub_challenge


@app.post("/webhooks/whatsapp/meta", tags=["whatsapp"], dependencies=[Depends(ensure_seeded)])
async def meta_inbound(request: Request) -> dict:
    """Inbound messages from the WhatsApp Cloud API (signature-verified)."""
    provider = MetaCloudProvider(get_settings())
    raw = await request.body()
    if not provider.verify_signature(raw, request.headers.get("x-hub-signature-256")):
        raise HTTPException(status_code=403, detail="Invalid signature.")
    try:
        payload = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON.") from None
    bot = Bot("meta")
    for msg in provider.parse(payload):
        bot.handle(msg)
    return {"status": "ok"}


@app.post("/webhooks/whatsapp/twilio", tags=["whatsapp"], dependencies=[Depends(ensure_seeded)])
async def twilio_inbound(request: Request) -> Response:
    """Inbound messages from Twilio's WhatsApp API (signature-verified)."""
    s = get_settings()
    provider = TwilioProvider(s)
    form = {k: str(v) for k, v in (await request.form()).items()}
    url = (s.public_base_url + request.url.path) if s.public_base_url else str(request.url)
    if not provider.verify_signature(url, form, request.headers.get("x-twilio-signature")):
        raise HTTPException(status_code=403, detail="Invalid signature.")
    bot = Bot("twilio")
    for msg in provider.parse(form):
        bot.handle(msg)
    return Response(content="<Response/>", media_type="application/xml")
