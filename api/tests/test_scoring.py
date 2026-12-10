from dataclasses import replace

import pytest

from app.features import CashFlowFeatures
from app.scoring import BASE_SCORE, FACTORS, MAX_SCORE, MIN_SCORE, band_for, score_features


def base_features(**overrides) -> CashFlowFeatures:
    f = CashFlowFeatures(
        months_observed=6,
        period_start="2026-01-01",
        period_end="2026-06-30",
        transaction_count=1000,
        total_inflow=6000.0,
        total_outflow=5217.0,
        avg_monthly_inflow=1000.0,
        avg_monthly_outflow=870.0,
        median_monthly_net=130.0,
        worst_month_net=60.0,
        best_month_net=200.0,
        inflow_volatility=0.30,
        growth_trend=0.0,
        seasonality_index=1.6487,  # exp(0.5) -> reference
        inflow_outflow_ratio=1.15,
        days_with_sales_ratio=0.60,
        customer_concentration=0.30,
        unique_customers=100,
        negative_months_ratio=0.10,
        avg_ticket_size=6.0,
    )
    return replace(f, **overrides)


def test_reference_merchant_scores_base():
    result = score_features(base_features())
    assert result.score == BASE_SCORE
    assert all(abs(c.points) < 0.5 for c in result.contributions)


def test_points_are_additive():
    f = base_features(avg_monthly_inflow=3000, inflow_volatility=0.5, days_with_sales_ratio=0.9)
    result = score_features(f)
    assert result.score == pytest.approx(BASE_SCORE + sum(c.points for c in result.contributions), abs=1)


# (feature, low value, high value, expected direction of score as the feature increases)
MONOTONIC_CASES = [
    ("avg_monthly_inflow", 200.0, 20000.0, +1),
    ("inflow_volatility", 0.05, 1.0, -1),
    ("growth_trend", -0.08, 0.08, +1),
    ("seasonality_index", 1.0, 6.0, -1),
    ("inflow_outflow_ratio", 0.85, 1.5, +1),
    ("days_with_sales_ratio", 0.1, 1.0, +1),
    ("customer_concentration", 0.05, 0.95, -1),
    ("negative_months_ratio", 0.0, 0.8, -1),
    ("months_observed", 2, 12, +1),
]


@pytest.mark.parametrize("feature,lo,hi,sign", MONOTONIC_CASES)
def test_score_is_monotonic_in_each_feature(feature, lo, hi, sign):
    steps = 25
    values = [lo + (hi - lo) * i / (steps - 1) for i in range(steps)]
    if feature == "months_observed":
        values = [int(round(v)) for v in values]
    scores = [score_features(base_features(**{feature: v})).score for v in values]
    diffs = [b - a for a, b in zip(scores, scores[1:], strict=False)]
    if sign > 0:
        assert all(d >= 0 for d in diffs), scores
    else:
        assert all(d <= 0 for d in diffs), scores
    assert scores[0] != scores[-1], f"{feature} has no effect on the score"


def test_weight_signs_match_credit_logic():
    signs = {f.key: (1 if f.weight > 0 else -1) for f in FACTORS}
    assert signs == {
        "income_level": 1,
        "volatility": -1,
        "growth": 1,
        "seasonality": -1,
        "inflow_outflow": 1,
        "trading_days": 1,
        "concentration": -1,
        "negative_months": -1,
        "history_length": 1,
    }


def test_score_bounds_extremes():
    best = base_features(
        avg_monthly_inflow=1e6,
        inflow_volatility=0,
        growth_trend=0.5,
        seasonality_index=1,
        inflow_outflow_ratio=5,
        days_with_sales_ratio=1,
        customer_concentration=0,
        negative_months_ratio=0,
        months_observed=24,
    )
    worst = base_features(
        avg_monthly_inflow=1,
        inflow_volatility=5,
        growth_trend=-0.5,
        seasonality_index=50,
        inflow_outflow_ratio=0.1,
        days_with_sales_ratio=0,
        customer_concentration=1,
        negative_months_ratio=1,
        months_observed=1,
    )
    assert score_features(best).score == MAX_SCORE
    assert score_features(worst).score == MIN_SCORE
    assert score_features(best).probability_of_default < score_features(worst).probability_of_default


def test_reason_codes_are_ordered_and_signed():
    f = base_features(avg_monthly_inflow=8000, negative_months_ratio=0.5, customer_concentration=0.8)
    result = score_features(f)
    assert result.positive_reasons[0].factor == "income_level"
    assert result.negative_reasons[0].factor == "negative_months"
    assert all(r.points > 0 for r in result.positive_reasons)
    assert all(r.points < 0 for r in result.negative_reasons)
    assert [r.points for r in result.negative_reasons] == sorted(r.points for r in result.negative_reasons)
    assert "50%" in result.negative_reasons[0].explanation


@pytest.mark.parametrize(
    "score,band", [(850, "A"), (720, "A"), (719, "B"), (660, "B"), (600, "C"), (540, "D"), (539, "E"), (300, "E")]
)
def test_bands(score, band):
    assert band_for(score)[0] == band
