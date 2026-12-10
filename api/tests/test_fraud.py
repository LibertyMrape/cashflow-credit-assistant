import pandas as pd
import pytest
from conftest import make_df, steady_rows

from app import fraud

T0 = pd.Timestamp("2026-03-10 10:00")


def with_extra(extra, months=6):
    return make_df(steady_rows(months=months) + extra)


RULES = [
    fraud.detect_round_tripping,
    fraud.detect_pre_application_spike,
    fraud.detect_velocity_bursts,
    fraud.detect_duplicates,
    fraud.detect_structuring,
    fraud.detect_night_activity,
]


@pytest.mark.parametrize("rule", RULES, ids=lambda r: r.__name__)
def test_rules_quiet_on_clean_data(rule, steady_df, healthy_df):
    assert rule(steady_df) is None
    assert rule(healthy_df) is None


def test_healthy_merchant_overall_risk_is_low(healthy_df):
    report = fraud.detect_fraud(healthy_df)
    assert report.risk_level in {"none", "low"}


# --- round-tripping -------------------------------------------------------


def test_round_tripping_flagged():
    extra = []
    for i in range(4):
        ts = T0 + pd.Timedelta(days=7 * i)
        extra += [(ts, 500, "in", "P2P-777"), (ts + pd.Timedelta(hours=20), 495, "out", "P2P-777")]
    flag = fraud.detect_round_tripping(with_extra(extra))
    assert flag is not None and flag.count == 4
    assert "P2P-777" in flag.evidence[0]


def test_round_tripping_ignores_unmatched_amounts_and_slow_returns():
    extra = []
    for i in range(4):
        ts = T0 + pd.Timedelta(days=14 * i)
        extra += [(ts, 500, "in", "P2P-777"), (ts + pd.Timedelta(hours=20), 250, "out", "P2P-777")]
        extra += [(ts, 300, "in", "P2P-888"), (ts + pd.Timedelta(days=5), 300, "out", "P2P-888")]
    assert fraud.detect_round_tripping(with_extra(extra)) is None


# --- pre-application spike -------------------------------------------------


def test_pre_application_spike_flagged():
    rows = steady_rows(months=6)
    end = max(r[0] for r in rows)
    extra = [(end - pd.Timedelta(days=i), 400, "in", f"NEW-{i}") for i in range(25)]
    flag = fraud.detect_pre_application_spike(make_df(rows + extra))
    assert flag is not None
    assert flag.severity in {"medium", "high"}


def test_seasonal_peak_is_not_a_spike():
    rows = steady_rows(months=6)
    end = max(r[0] for r in rows)
    # Same uplift last month AND four months earlier: a recurring peak, not window dressing.
    extra = [(end - pd.Timedelta(days=i), 400, "in", f"NEW-{i}") for i in range(25)]
    extra += [(end - pd.Timedelta(days=120 + i), 400, "in", f"OLD-{i}") for i in range(25)]
    assert fraud.detect_pre_application_spike(make_df(rows + extra)) is None


# --- velocity bursts --------------------------------------------------------


def test_velocity_burst_flagged():
    extra = [(T0 + pd.Timedelta(minutes=i), 15, "in", f"V-{i}") for i in range(25)]
    flag = fraud.detect_velocity_bursts(with_extra(extra))
    assert flag is not None and flag.count == 1


def test_velocity_below_threshold_not_flagged():
    extra = [(T0 + pd.Timedelta(minutes=4 * i), 15, "in", f"V-{i}") for i in range(15)]
    assert fraud.detect_velocity_bursts(with_extra(extra)) is None


# --- duplicates ---------------------------------------------------------------


def test_duplicates_flagged():
    extra = []
    for g in range(3):
        ts = T0 + pd.Timedelta(days=g * 3)
        extra += [(ts + pd.Timedelta(minutes=2 * k), 88.8, "in", f"D-{g}") for k in range(3)]
    flag = fraud.detect_duplicates(with_extra(extra))
    assert flag is not None and flag.count == 3


def test_same_amount_hours_apart_is_not_duplicate():
    extra = []
    for g in range(3):
        ts = T0 + pd.Timedelta(days=g * 3)
        extra += [(ts + pd.Timedelta(hours=2 * k), 88.8, "in", f"D-{g}") for k in range(3)]
    assert fraud.detect_duplicates(with_extra(extra)) is None


# --- structuring --------------------------------------------------------------


def test_structuring_flagged():
    extra = [(T0 + pd.Timedelta(hours=12 * i), 960 + 5 * i, "in", f"S-{i}") for i in range(5)]
    flag = fraud.detect_structuring(with_extra(extra))
    assert flag is not None and flag.count >= 5


def test_spread_out_near_limit_amounts_not_flagged():
    extra = [(T0 + pd.Timedelta(days=12 * i), 970, "in", f"S-{i}") for i in range(5)]
    assert fraud.detect_structuring(with_extra(extra)) is None


# --- night bursts -------------------------------------------------------------


def test_night_bursts_flagged():
    extra = []
    for n in range(4):
        night = pd.Timestamp("2026-02-01") + pd.Timedelta(days=10 * n, hours=2)
        extra += [(night + pd.Timedelta(minutes=5 * k), 40, "in", f"N-{n}-{k}") for k in range(6)]
    flag = fraud.detect_night_activity(with_extra(extra))
    assert flag is not None and flag.count == 24


def test_occasional_night_sales_not_flagged():
    extra = []
    for n in range(2):
        night = pd.Timestamp("2026-02-01") + pd.Timedelta(days=10 * n, hours=2)
        extra += [(night + pd.Timedelta(minutes=5 * k), 40, "in", f"N-{n}-{k}") for k in range(6)]
    assert fraud.detect_night_activity(with_extra(extra)) is None


# --- isolation forest -----------------------------------------------------------


def test_isolation_forest_finds_injected_day():
    weird_day = pd.Timestamp("2026-04-15")
    extra = [(weird_day + pd.Timedelta(hours=1, minutes=k), 900, "in", f"W-{k}") for k in range(12)]
    flag = fraud.detect_anomalous_days(with_extra(extra))
    assert flag is not None
    assert any("2026-04-15" in e for e in flag.evidence)


# --- end to end -----------------------------------------------------------------


def test_fraudulent_sample_triggers_every_rule(fraud_df):
    report = fraud.detect_fraud(fraud_df)
    rules = {f.rule for f in report.flags}
    assert {
        "round_tripping",
        "pre_application_spike",
        "velocity_burst",
        "duplicate_transactions",
        "structuring",
        "night_bursts",
    } <= rules
    assert report.risk_level == "high"
    assert all(f.explanation and f.evidence for f in report.flags)


@pytest.mark.parametrize(
    "severities,expected",
    [([], "none"), (["low"], "low"), (["medium"], "medium"), (["medium", "medium"], "high"), (["high"], "high")],
)
def test_overall_risk(severities, expected):
    flags = [fraud.FraudFlag(rule="r", title="t", severity=s, explanation="e") for s in severities]
    assert fraud.overall_risk(flags) == expected
