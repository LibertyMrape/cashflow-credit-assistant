"""Assessment pipeline: transactions -> features -> score -> loan -> fraud -> narrative."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import pandas as pd

from . import ingest
from .features import compute_features, monthly_summary
from .fraud import detect_fraud
from .loan import recommend_loan
from .narrative import build_narrative
from .schemas import Assessment, FraudOut, MerchantInfo, MonthPoint, Narrative, SampleSummary, ScoreOut
from .scoring import score_features
from .synth import PROFILE_BY_ID, PROFILES, generate_merchant

REPO_ROOT = Path(__file__).resolve().parents[2]


def samples_dir() -> Path:
    return Path(os.getenv("SAMPLES_DIR", REPO_ROOT / "data" / "samples"))


def assess(df: pd.DataFrame, merchant: MerchantInfo, currency: str = "USD", use_llm: bool = True) -> Assessment:
    features = compute_features(df)
    score = score_features(features)
    fraud = detect_fraud(df)
    loan = recommend_loan(features, score, fraud.risk_level, currency=currency)
    text, source = build_narrative(merchant.name, score, loan, fraud, use_llm=use_llm)
    monthly = monthly_summary(df).round(2)
    return Assessment(
        merchant=merchant,
        features=features,
        monthly=[MonthPoint(**row) for row in monthly.to_dict(orient="records")],
        score=ScoreOut(
            score=score.score,
            band=score.band,
            band_label=score.band_label,
            probability_of_default=score.probability_of_default,
            positive_reasons=score.positive_reasons,
            negative_reasons=score.negative_reasons,
            contributions=score.contributions,
        ),
        loan=loan,
        fraud=FraudOut(risk_level=fraud.risk_level, flags=fraud.flags),
        narrative=Narrative(text=text, source=source),
    )


@lru_cache(maxsize=16)
def load_sample(sample_id: str) -> pd.DataFrame:
    """Load a sample merchant from data/samples, or regenerate it deterministically."""
    if sample_id not in PROFILE_BY_ID:
        raise KeyError(sample_id)
    path = samples_dir() / f"{sample_id}.csv"
    raw = pd.read_csv(path) if path.exists() else generate_merchant(sample_id)
    return ingest.normalise(raw)


def sample_info(sample_id: str) -> MerchantInfo:
    return MerchantInfo(**PROFILE_BY_ID[sample_id].meta())


def list_samples() -> list[SampleSummary]:
    return [SampleSummary(**p.meta(), transactions=len(load_sample(p.id))) for p in PROFILES]
