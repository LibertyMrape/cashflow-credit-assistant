"""Safe loan sizing.

The recommendation is built around one rule: the instalment must stay
affordable from the merchant's own cash flow, even in a bad month.

1. Affordability cap  : instalment <= cap% of the *median* monthly net cash flow
                        (30% for strong bands, lower for weaker ones).
2. Stress test        : instalment <= 80% of the *worst* observed month's net
                        cash flow, so it is payable even in the weakest month.
3. Exposure limit     : principal <= 1.5x average monthly inflow.
4. Risk-based terms   : the score band sets tenor and price; band E declines.
5. Fraud gate         : high fraud risk turns any offer into a manual referral.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .features import CashFlowFeatures
from .scoring import ScoreResult

MAX_INSTALMENT_SHARE = 0.30
STRESS_SHARE_OF_WORST_MONTH = 0.80
EXPOSURE_MULTIPLE = 1.5
MIN_LOAN = 50.0

# band -> (tenor months, monthly interest rate, share of median net cash flow)
BAND_POLICY: dict[str, tuple[int, float, float] | None] = {
    "A": (12, 0.025, 0.30),
    "B": (9, 0.030, 0.30),
    "C": (6, 0.035, 0.25),
    "D": (3, 0.040, 0.20),
    "E": None,
}


@dataclass
class StressTest:
    passed: bool
    worst_month_net: float
    worst_month_coverage: float  # worst month net / instalment
    worst_month_headroom: float  # worst month net - instalment
    revenue_shock_headroom: float  # median net - 20% of avg inflow - instalment


@dataclass
class LoanRecommendation:
    decision: str  # approve | refer | decline
    amount: float
    tenor_months: int
    monthly_interest_rate: float
    instalment: float
    total_repayable: float
    max_instalment_share: float
    affordability_cap: float
    median_monthly_net: float
    stress_test: StressTest
    currency: str = "USD"
    notes: list[str] = field(default_factory=list)


def annuity_factor(rate: float, months: int) -> float:
    """Present value of 1 per month for ``months`` at ``rate`` per month."""
    if rate == 0:
        return float(months)
    return (1 - (1 + rate) ** -months) / rate


def _decline(
    features: CashFlowFeatures, notes: list[str], cap: float = 0.0, currency: str = "USD"
) -> LoanRecommendation:
    return LoanRecommendation(
        decision="decline",
        amount=0.0,
        tenor_months=0,
        monthly_interest_rate=0.0,
        instalment=0.0,
        total_repayable=0.0,
        max_instalment_share=MAX_INSTALMENT_SHARE,
        affordability_cap=round(max(cap, 0.0), 2),
        median_monthly_net=features.median_monthly_net,
        stress_test=StressTest(
            passed=False,
            worst_month_net=features.worst_month_net,
            worst_month_coverage=0.0,
            worst_month_headroom=features.worst_month_net,
            revenue_shock_headroom=round(features.median_monthly_net - 0.2 * features.avg_monthly_inflow, 2),
        ),
        currency=currency,
        notes=notes,
    )


def recommend_loan(
    features: CashFlowFeatures,
    score: ScoreResult,
    fraud_risk: str = "none",
    currency: str = "USD",
) -> LoanRecommendation:
    policy = BAND_POLICY.get(score.band)
    median_net = features.median_monthly_net
    if policy is None:
        return _decline(
            features,
            [f"Score {score.score} (band {score.band}) is below the minimum for an automated offer."],
            currency=currency,
        )

    tenor, rate, share = policy
    share = min(share, MAX_INSTALMENT_SHARE)
    affordability_cap = share * median_net
    if median_net <= 0:
        return _decline(
            features,
            ["Median monthly net cash flow is not positive, so no repayment capacity is available."],
            currency=currency,
        )

    stress_cap = STRESS_SHARE_OF_WORST_MONTH * features.worst_month_net
    if stress_cap <= 0:
        return _decline(
            features,
            ["The worst month had negative net cash flow, so any instalment would fail the stress test."],
            affordability_cap,
            currency,
        )

    notes: list[str] = []
    instalment = min(affordability_cap, stress_cap)
    if stress_cap < affordability_cap:
        notes.append("Instalment reduced so it can still be paid in the weakest month on record.")

    principal = instalment * annuity_factor(rate, tenor)
    exposure_cap = EXPOSURE_MULTIPLE * features.avg_monthly_inflow
    if principal > exposure_cap:
        principal = exposure_cap
        notes.append(f"Amount capped at {EXPOSURE_MULTIPLE}x average monthly sales.")

    principal = math.floor(principal / 10.0) * 10.0
    if principal < MIN_LOAN:
        return _decline(
            features, [f"Affordable amount is below the minimum loan of {MIN_LOAN:.0f}."], affordability_cap, currency
        )

    instalment = principal / annuity_factor(rate, tenor)
    coverage = features.worst_month_net / instalment
    stress = StressTest(
        passed=features.worst_month_net - instalment >= 0,
        worst_month_net=features.worst_month_net,
        worst_month_coverage=round(coverage, 2),
        worst_month_headroom=round(features.worst_month_net - instalment, 2),
        revenue_shock_headroom=round(median_net - 0.2 * features.avg_monthly_inflow - instalment, 2),
    )

    decision = "approve"
    if fraud_risk == "high":
        decision = "refer"
        notes.insert(0, "Offer withheld pending manual review of the fraud flags below.")
    elif fraud_risk == "medium":
        notes.insert(0, "Approve only after verifying the flagged transactions with the merchant.")

    return LoanRecommendation(
        decision=decision,
        amount=round(principal, 2),
        tenor_months=tenor,
        monthly_interest_rate=rate,
        instalment=round(instalment, 2),
        total_repayable=round(instalment * tenor, 2),
        max_instalment_share=share,
        affordability_cap=round(affordability_cap, 2),
        median_monthly_net=median_net,
        stress_test=stress,
        currency=currency,
        notes=notes,
    )
