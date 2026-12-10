"""Transparent logistic scorecard.

The score is an additive points model built on a logistic regression in
log-odds space:

    logit(P(good)) = b0 + sum_i w_i * (x_i - ref_i)
    score          = clamp(BASE_SCORE + POINTS_PER_LOGIT * sum_i w_i * (x_i - ref_i), 300, 850)

* ``x_i`` is a bounded (clipped) transform of a cash-flow feature.
* ``ref_i`` is the value of a "typical acceptable merchant"; a merchant
  exactly at every reference scores BASE_SCORE.
* Each factor's points contribution is therefore exact and additive,
  which gives honest reason codes: the largest negative contributions are
  the adverse-action reasons, the largest positive ones are strengths.

Weights are expert-set (signs are fixed by credit logic, so the model is
monotonic by construction) and documented in docs/SCORING.md. With real
repayment outcomes they can be re-fitted with a constrained logistic
regression without changing any of the explanation machinery.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

from .features import CashFlowFeatures

MIN_SCORE = 300
MAX_SCORE = 850
BASE_SCORE = 600
POINTS_PER_LOGIT = 40.0
# Log-odds of being "good" for the reference merchant (≈ 8% probability of default).
BASE_LOG_ODDS = math.log(0.92 / 0.08)


def _clip(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


@dataclass(frozen=True)
class Factor:
    code: str
    key: str
    label: str
    transform: Callable[[CashFlowFeatures], float]
    reference: float
    weight: float
    positive_text: str
    negative_text: str
    display: Callable[[CashFlowFeatures], str]


FACTORS: tuple[Factor, ...] = (
    Factor(
        "CF01",
        "income_level",
        "Monthly sales level",
        lambda f: _clip(math.log10(max(f.avg_monthly_inflow, 1.0)), 2.0, 4.5),
        3.0,
        1.2,
        "Healthy average monthly inflows of {v} show real trading capacity.",
        "Average monthly inflows of {v} are low, limiting how much can be repaid.",
        lambda f: f"{f.avg_monthly_inflow:,.0f}",
    ),
    Factor(
        "CF02",
        "volatility",
        "Income stability",
        lambda f: _clip(f.inflow_volatility, 0.0, 1.2),
        0.30,
        -2.5,
        "Monthly income is steady (variation of {v}), so repayments are predictable.",
        "Monthly income swings a lot (variation of {v}), which makes repayments less predictable.",
        lambda f: f"{f.inflow_volatility:.0%}",
    ),
    Factor(
        "CF03",
        "growth",
        "Sales trend",
        lambda f: _clip(f.growth_trend, -0.10, 0.10),
        0.0,
        12.0,
        "Sales are growing by about {v} per month.",
        "Sales are shrinking by about {v} per month.",
        lambda f: f"{abs(f.growth_trend):.1%}",
    ),
    Factor(
        "CF04",
        "seasonality",
        "Seasonality",
        lambda f: _clip(math.log(max(f.seasonality_index, 1.0)), 0.0, 2.0),
        0.5,
        -0.5,
        "Sales are spread evenly through the year (best month is {v}x the weakest).",
        "Sales are concentrated in a few months (best month is {v}x the weakest).",
        lambda f: f"{f.seasonality_index:.1f}",
    ),
    Factor(
        "CF05",
        "inflow_outflow",
        "Money in vs money out",
        lambda f: _clip(f.inflow_outflow_ratio, 0.8, 1.6),
        1.15,
        3.0,
        "The business brings in {v}x what it spends, leaving a comfortable surplus.",
        "The business brings in only {v}x what it spends, leaving a thin surplus.",
        lambda f: f"{f.inflow_outflow_ratio:.2f}",
    ),
    Factor(
        "CF06",
        "trading_days",
        "Trading consistency",
        lambda f: _clip(f.days_with_sales_ratio, 0.0, 1.0),
        0.60,
        2.5,
        "Sales are recorded on {v} of days, a sign of an active, regular business.",
        "Sales are recorded on only {v} of days, suggesting irregular trading.",
        lambda f: f"{f.days_with_sales_ratio:.0%}",
    ),
    Factor(
        "CF07",
        "concentration",
        "Customer diversity",
        lambda f: _clip(f.customer_concentration, 0.0, 1.0),
        0.30,
        -2.0,
        "Income comes from many customers (top 3 provide only {v}).",
        "Income depends heavily on a few payers (top 3 provide {v}).",
        lambda f: f"{f.customer_concentration:.0%}",
    ),
    Factor(
        "CF08",
        "negative_months",
        "Loss-making months",
        lambda f: _clip(f.negative_months_ratio, 0.0, 1.0),
        0.10,
        -3.0,
        "Spending exceeded income in only {v} of months.",
        "Spending exceeded income in {v} of months.",
        lambda f: f"{f.negative_months_ratio:.0%}",
    ),
    Factor(
        "CF09",
        "history_length",
        "Length of history",
        lambda f: _clip(float(f.months_observed), 1.0, 12.0),
        6.0,
        0.12,
        "{v} months of transaction history gives a reliable picture.",
        "Only {v} months of history is available, so the picture is less certain.",
        lambda f: f"{f.months_observed}",
    ),
)

BANDS: tuple[tuple[int, str, str], ...] = (
    (720, "A", "Low risk"),
    (660, "B", "Moderate-low risk"),
    (600, "C", "Moderate risk"),
    (540, "D", "Elevated risk"),
    (MIN_SCORE, "E", "High risk"),
)


@dataclass
class FactorContribution:
    code: str
    factor: str
    label: str
    value: str
    points: float
    explanation: str


@dataclass
class ScoreResult:
    score: int
    band: str
    band_label: str
    probability_of_default: float
    contributions: list[FactorContribution]
    positive_reasons: list[FactorContribution]
    negative_reasons: list[FactorContribution]


def band_for(score: int) -> tuple[str, str]:
    for threshold, band, label in BANDS:
        if score >= threshold:
            return band, label
    return BANDS[-1][1], BANDS[-1][2]


def score_features(features: CashFlowFeatures, top_n: int = 3) -> ScoreResult:
    contributions: list[FactorContribution] = []
    total_logit = 0.0
    for factor in FACTORS:
        x = factor.transform(features)
        logit = factor.weight * (x - factor.reference)
        total_logit += logit
        points = round(POINTS_PER_LOGIT * logit, 1)
        template = factor.positive_text if points >= 0 else factor.negative_text
        value = factor.display(features)
        contributions.append(
            FactorContribution(
                code=factor.code,
                factor=factor.key,
                label=factor.label,
                value=value,
                points=points,
                explanation=template.format(v=value),
            )
        )

    raw = BASE_SCORE + POINTS_PER_LOGIT * total_logit
    score = int(round(_clip(raw, MIN_SCORE, MAX_SCORE)))
    pd_ = 1.0 / (1.0 + math.exp(BASE_LOG_ODDS + total_logit))
    band, label = band_for(score)

    ordered = sorted(contributions, key=lambda c: c.points, reverse=True)
    positives = [c for c in ordered if c.points > 0.5][:top_n]
    negatives = [c for c in reversed(ordered) if c.points < -0.5][:top_n]
    return ScoreResult(
        score=score,
        band=band,
        band_label=label,
        probability_of_default=round(pd_, 4),
        contributions=contributions,
        positive_reasons=positives,
        negative_reasons=negatives,
    )
