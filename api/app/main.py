"""FastAPI application."""

from __future__ import annotations

import logging
import os
import threading

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from . import __version__, db, ingest
from . import applications as apps
from .config import get_settings
from .schemas import Assessment, AssessRequest, MerchantInfo, SampleSummary
from .security import SecurityMiddleware, rate_limit, require_officer
from .service import assess, list_samples, load_sample, sample_info
from .whatsapp.bot import Bot, notify_decision
from .whatsapp.providers import InboundMessage, MetaCloudProvider, TwilioProvider

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

TAGS = [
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
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "X-API-Key", "X-Officer", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)


@app.exception_handler(apps.ApplicationError)
async def application_error(_: Request, exc: apps.ApplicationError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


_seed_lock = threading.Lock()
_seeded_paths: set[str] = set()


def ensure_seeded() -> None:
    """Load the demo portfolio on first use of an empty database (idempotent)."""
    s = get_settings()
    if not s.seed_demo_data or s.database_path in _seeded_paths:
        return
    with _seed_lock:
        if s.database_path not in _seeded_paths:
            apps.seed_demo_data()
            _seeded_paths.add(s.database_path)


officer = [Depends(require_officer), Depends(ensure_seeded)]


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
        "whatsapp_provider": s.whatsapp_provider,
    }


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
    if name and not name.endswith((".csv", ".json", ".txt")):
        raise HTTPException(status_code=415, detail="Upload a .csv or .json file.")
    return content


@app.post(
    "/api/assess/upload", response_model=Assessment, tags=["assessment"], dependencies=[Depends(rate_limit("assess"))]
)
async def assess_upload(
    file: UploadFile = File(..., description="CSV or JSON export of transactions"),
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


@app.get("/api/portfolio/summary", response_model=apps.PortfolioSummary, tags=["applications"], dependencies=officer)
def portfolio() -> apps.PortfolioSummary:
    """Headline numbers for the overview dashboard."""
    return apps.portfolio_summary()


@app.get("/api/applications", response_model=list[apps.ApplicationSummary], tags=["applications"], dependencies=officer)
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
def applications_from_sample(body: SampleApplicationIn, actor: str = Depends(require_officer)) -> apps.Application:
    """Open an application for one of the sample merchants."""
    return apps.create_from_sample(body.sample_id, phone=body.phone, source="web", actor=actor)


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
    actor: str = Depends(require_officer),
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
    created = apps.create_application(df, info, currency=currency.upper(), phone=phone, source="web", actor=actor)
    apps.record_event(created.id, actor, "consent_recorded", {"channel": "web"})
    return created


@app.get("/api/applications/{app_id}", response_model=apps.Application, tags=["applications"], dependencies=officer)
def application_detail(app_id: str) -> apps.Application:
    return apps.get_application(app_id)


@app.post(
    "/api/applications/{app_id}/decision",
    response_model=DecisionResult,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded)],
)
def application_decide(app_id: str, body: apps.DecisionIn, actor: str = Depends(require_officer)) -> DecisionResult:
    """Approve, decline, refer, disburse or withdraw. Overrides of the model need a written reason.

    The merchant is told on WhatsApp if they have a consented conversation.
    """
    updated = apps.decide(app_id, body, actor)
    try:
        wa = notify_decision(updated)
    except Exception:  # the decision stands even if the message fails
        log.exception("WhatsApp notification failed")
        wa = {"sent": False, "reason": "error"}
    return DecisionResult(application=apps.get_application(updated.id), whatsapp=wa)


@app.post(
    "/api/applications/{app_id}/callback/done",
    response_model=apps.Application,
    tags=["applications"],
    dependencies=[Depends(ensure_seeded)],
)
def application_callback_done(app_id: str, actor: str = Depends(require_officer)) -> apps.Application:
    """Mark a merchant's call-back request as handled."""
    return apps.clear_callback(app_id, actor)


@app.get(
    "/api/applications/{app_id}/audit",
    response_model=list[apps.AuditEvent],
    tags=["applications"],
    dependencies=officer,
)
def application_audit(app_id: str) -> list[apps.AuditEvent]:
    return apps.audit_trail(app_id)


@app.get(
    "/api/applications/{app_id}/schedule", response_model=apps.Schedule, tags=["applications"], dependencies=officer
)
def application_schedule(app_id: str) -> apps.Schedule:
    """Repayment schedule for the approved (or offered) amount."""
    return apps.schedule_for(app_id)


@app.post(
    "/api/applications/{app_id}/simulate", response_model=apps.Simulation, tags=["applications"], dependencies=officer
)
def application_simulate(app_id: str, body: apps.SimulationIn) -> apps.Simulation:
    """What-if: test another amount or tenor against the affordability policy."""
    return apps.simulate(app_id, body)


@app.get("/api/applications/{app_id}/conversation", tags=["applications"], dependencies=officer)
def application_conversation(app_id: str) -> list[dict]:
    """The merchant's WhatsApp conversation, if any."""
    application = apps.get_application(app_id)
    if not application.phone:
        return []
    with db.connect() as conn:
        return db.list_messages(conn, application.phone)


# ================================================================== WhatsApp


@app.get("/api/whatsapp/status", tags=["whatsapp"], dependencies=officer)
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


@app.get("/api/whatsapp/conversations", tags=["whatsapp"], dependencies=officer)
def whatsapp_conversations() -> list[dict]:
    with db.connect() as conn:
        return db.list_sessions(conn)


@app.get("/api/whatsapp/conversations/{phone}", tags=["whatsapp"], dependencies=officer)
def whatsapp_conversation(phone: str) -> dict:
    phone = apps.normalise_phone(phone) or phone
    with db.connect() as conn:
        return {"session": db.get_session(conn, phone), "messages": db.list_messages(conn, phone)}


@app.delete("/api/whatsapp/conversations/{phone}", tags=["whatsapp"], dependencies=officer, status_code=204)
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
    dependencies=[Depends(require_officer), Depends(ensure_seeded), Depends(rate_limit("bot"))],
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
