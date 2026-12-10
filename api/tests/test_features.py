import pandas as pd
import pytest
from conftest import make_df, steady_rows

from app.features import compute_features, monthly_summary


def test_monthly_summary_totals(steady_df):
    monthly = monthly_summary(steady_df)
    assert monthly["inflow"].sum() == pytest.approx(steady_df.loc[steady_df.direction == "in", "amount"].sum())
    assert (monthly["net"] == monthly["inflow"] - monthly["outflow"]).all()


def test_monthly_summary_fills_gaps():
    rows = [(pd.Timestamp("2026-01-05") + pd.Timedelta(days=i), 10, "in", "A") for i in range(10)]
    rows += [(pd.Timestamp("2026-04-05") + pd.Timedelta(days=i), 10, "in", "A") for i in range(10)]
    monthly = monthly_summary(make_df(rows))
    assert list(monthly["month"]) == ["2026-01", "2026-02", "2026-03", "2026-04"]
    assert monthly.loc[1, "inflow"] == 0


def test_steady_merchant_features():
    df = make_df(steady_rows(months=6, daily_in=100, daily_out=70, start="2026-01-01"))
    f = compute_features(df)
    assert f.days_with_sales_ratio == pytest.approx(1.0)
    assert f.inflow_outflow_ratio == pytest.approx(100 / 70, rel=1e-3)
    assert f.negative_months_ratio == 0
    assert f.unique_customers == 50
    assert f.customer_concentration == pytest.approx(3 / 50, abs=0.01)
    assert f.months_observed == 6
    assert f.worst_month_net < f.median_monthly_net


def test_growth_trend_sign():
    up, down = [], []
    for m in range(6):
        for d in range(20):
            ts = pd.Timestamp(2026, m + 1, d + 1, 10)
            up.append((ts, 100 * (1.1**m), "in", f"C{d}"))
            down.append((ts, 100 * (0.9**m), "in", f"C{d}"))
    assert compute_features(make_df(up)).growth_trend > 0.05
    assert compute_features(make_df(down)).growth_trend < -0.05


def test_volatility_and_seasonality():
    rows = []
    for m in range(6):
        amount = 300 if m % 2 else 100
        rows += [(pd.Timestamp(2026, m + 1, d + 1, 10), amount, "in", f"C{d}") for d in range(20)]
    f = compute_features(make_df(rows))
    assert f.inflow_volatility == pytest.approx(0.5, abs=1e-3)
    assert f.seasonality_index == pytest.approx(3.0)


def test_concentration_single_payer():
    rows = [(pd.Timestamp("2026-01-01") + pd.Timedelta(days=i), 50, "in", "BIG-BUYER") for i in range(30)]
    assert compute_features(make_df(rows)).customer_concentration == pytest.approx(1.0)


def test_negative_months_detected():
    rows = steady_rows(months=3, daily_in=100, daily_out=60)
    rows += [(pd.Timestamp("2026-02-10 12:00"), 5000, "out", "SUP-0")]
    f = compute_features(make_df(rows))
    assert f.negative_months_ratio > 0
    assert f.worst_month_net < 0


def test_healthy_sample_is_sane(healthy_df):
    f = compute_features(healthy_df)
    assert f.months_observed == 12
    assert f.avg_monthly_inflow > f.avg_monthly_outflow
    assert 0 < f.inflow_volatility < 0.3
    assert f.days_with_sales_ratio > 0.9
