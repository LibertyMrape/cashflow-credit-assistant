import random

import pytest
from test_scoring import base_features

from app.loan import (
    BAND_POLICY,
    EXPOSURE_MULTIPLE,
    MAX_INSTALMENT_SHARE,
    STRESS_SHARE_OF_WORST_MONTH,
    annuity_factor,
    recommend_loan,
)
from app.scoring import score_features


def strong(**overrides):
    defaults = dict(
        avg_monthly_inflow=6000,
        median_monthly_net=1200,
        worst_month_net=900,
        inflow_volatility=0.1,
        days_with_sales_ratio=0.95,
        customer_concentration=0.1,
        negative_months_ratio=0.0,
        inflow_outflow_ratio=1.3,
        months_observed=12,
        growth_trend=0.02,
    )
    defaults.update(overrides)
    return base_features(**defaults)


def test_annuity_factor():
    assert annuity_factor(0.0, 12) == 12
    assert annuity_factor(0.03, 12) == pytest.approx(9.954, abs=1e-3)


def test_instalment_capped_at_30_percent_of_median_net():
    f = strong()
    loan = recommend_loan(f, score_features(f))
    assert loan.decision == "approve"
    assert loan.instalment <= MAX_INSTALMENT_SHARE * f.median_monthly_net + 1e-6
    assert loan.amount == pytest.approx(
        loan.instalment * annuity_factor(loan.monthly_interest_rate, loan.tenor_months), abs=0.05
    )


def test_affordability_cap_holds_for_random_profiles():
    rng = random.Random(7)
    for _ in range(300):
        median = rng.uniform(-200, 5000)
        f = strong(
            avg_monthly_inflow=rng.uniform(200, 30000),
            median_monthly_net=median,
            worst_month_net=median * rng.uniform(-0.5, 1.0),
            inflow_volatility=rng.uniform(0, 1),
            negative_months_ratio=rng.uniform(0, 0.5),
        )
        score = score_features(f)
        loan = recommend_loan(f, score)
        if loan.decision == "decline":
            assert loan.amount == 0 and loan.instalment == 0
            continue
        assert loan.instalment <= MAX_INSTALMENT_SHARE * f.median_monthly_net + 0.01
        assert loan.instalment <= STRESS_SHARE_OF_WORST_MONTH * f.worst_month_net + 0.01
        assert loan.amount <= EXPOSURE_MULTIPLE * f.avg_monthly_inflow + 0.01
        assert loan.stress_test.passed
        assert loan.stress_test.worst_month_headroom >= 0


def test_stress_test_reduces_instalment_for_weak_worst_month():
    f = strong(median_monthly_net=1200, worst_month_net=200)
    loan = recommend_loan(f, score_features(f))
    assert loan.instalment <= 0.8 * 200 + 0.01
    assert any("weakest month" in n for n in loan.notes)


def test_negative_worst_month_declines():
    f = strong(worst_month_net=-50)
    loan = recommend_loan(f, score_features(f))
    assert loan.decision == "decline"
    assert "stress test" in loan.notes[0]


def test_band_e_declines():
    f = base_features(
        avg_monthly_inflow=300,
        negative_months_ratio=0.8,
        inflow_volatility=0.9,
        customer_concentration=0.9,
        growth_trend=-0.08,
    )
    score = score_features(f)
    assert score.band == "E"
    assert recommend_loan(f, score).decision == "decline"


def test_weaker_band_gets_shorter_tenor_and_lower_share():
    a = BAND_POLICY["A"]
    d = BAND_POLICY["D"]
    assert a[0] > d[0] and a[2] >= d[2] and a[1] < d[1]


def test_high_fraud_risk_refers():
    f = strong()
    loan = recommend_loan(f, score_features(f), fraud_risk="high")
    assert loan.decision == "refer"
    assert "manual review" in loan.notes[0]


def test_exposure_cap():
    f = strong(avg_monthly_inflow=1000, median_monthly_net=5000, worst_month_net=5000)
    loan = recommend_loan(f, score_features(f))
    assert loan.amount <= EXPOSURE_MULTIPLE * 1000
