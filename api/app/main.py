"""FastAPI application."""

from __future__ import annotations

import os

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from . import __version__, ingest
from .schemas import Assessment, AssessRequest, MerchantInfo, SampleSummary
from .service import assess, list_samples, load_sample, sample_info

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

app = FastAPI(
    title="Cash-Flow Credit Assistant API",
    version=__version__,
    description=(
        "Explainable cash-flow credit scoring, safe loan sizing and fraud flags for African SMEs "
        "using sales and mobile-money transaction histories. Synthetic data only; not financial advice."
    ),
)

origins = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health", tags=["meta"])
def health() -> dict:
    return {"status": "ok", "version": __version__, "llm_enabled": bool(os.getenv("OPENAI_API_KEY"))}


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


@app.post("/api/assess", response_model=Assessment, tags=["assessment"])
def assess_json(req: AssessRequest, llm: bool = Query(True)) -> Assessment:
    """Assess a merchant from a JSON list of transactions."""
    try:
        df = ingest.from_records([t.model_dump() for t in req.transactions])
    except ingest.IngestError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return assess(df, MerchantInfo(name=req.merchant_name), currency=req.currency, use_llm=llm)


@app.post("/api/assess/upload", response_model=Assessment, tags=["assessment"])
async def assess_upload(
    file: UploadFile = File(..., description="CSV or JSON export of transactions"),
    merchant_name: str = Form("Uploaded merchant"),
    currency: str = Form("USD"),
    llm: bool = Query(True),
) -> Assessment:
    """Assess a merchant from an uploaded CSV/JSON file (mobile-money statement or sales log)."""
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 10 MB).")
    try:
        df = ingest.from_upload(file.filename or "", content)
    except ingest.IngestError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return assess(df, MerchantInfo(name=merchant_name), currency=currency, use_llm=llm)
