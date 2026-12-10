"""Pydantic request/response models (OpenAPI docs are generated from these)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .features import CashFlowFeatures
from .fraud import FraudFlag
from .loan import LoanRecommendation
from .scoring import FactorContribution


class TransactionIn(BaseModel):
    timestamp: datetime
    amount: float = Field(
        ..., description="Positive amount; negative is treated as an outflow if direction is omitted."
    )
    direction: Literal["in", "out"] | None = None
    counterparty: str | None = "UNKNOWN"
    channel: str | None = "mobile_money"
    description: str | None = ""


class AssessRequest(BaseModel):
    merchant_name: str = "Merchant"
    currency: str = "USD"
    transactions: list[TransactionIn] = Field(..., min_length=10)

    model_config = {
        "json_schema_extra": {
            "example": {
                "merchant_name": "Demo Shop",
                "currency": "USD",
                "transactions": [
                    {"timestamp": "2026-01-03T10:15:00", "amount": 12.5, "direction": "in", "counterparty": "CUST-001"},
                    {"timestamp": "2026-01-04T09:00:00", "amount": 80, "direction": "out", "counterparty": "SUP-01"},
                ],
            }
        }
    }


class MonthPoint(BaseModel):
    month: str
    inflow: float
    outflow: float
    net: float


class ScoreOut(BaseModel):
    score: int
    min_score: int = 300
    max_score: int = 850
    band: str
    band_label: str
    probability_of_default: float
    positive_reasons: list[FactorContribution]
    negative_reasons: list[FactorContribution]
    contributions: list[FactorContribution]


class FraudOut(BaseModel):
    risk_level: Literal["none", "low", "medium", "high"]
    flags: list[FraudFlag]


class Narrative(BaseModel):
    text: str
    source: Literal["template", "llm"]


class MerchantInfo(BaseModel):
    id: str | None = None
    name: str
    business_type: str | None = None
    location: str | None = None
    profile: str | None = None
    description: str | None = None


class Assessment(BaseModel):
    merchant: MerchantInfo
    features: CashFlowFeatures
    monthly: list[MonthPoint]
    score: ScoreOut
    loan: LoanRecommendation
    fraud: FraudOut
    narrative: Narrative


class SampleSummary(BaseModel):
    id: str
    name: str
    business_type: str
    location: str
    profile: str
    description: str
    transactions: int
