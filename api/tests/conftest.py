from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import ingest  # noqa: E402
from app.synth import generate_merchant  # noqa: E402


def make_df(rows: list[tuple]) -> pd.DataFrame:
    """rows: (timestamp, amount, direction, counterparty)"""
    return ingest.normalise(pd.DataFrame(rows, columns=["timestamp", "amount", "direction", "counterparty"]))


def steady_rows(months: int = 6, daily_in: float = 100.0, daily_out: float = 70.0, start: str = "2026-01-01"):
    """A simple, perfectly steady merchant: one sale per day from rotating customers."""
    rows = []
    for i, day in enumerate(pd.date_range(start, periods=months * 30, freq="D")):
        rows.append((day + pd.Timedelta(hours=10), daily_in, "in", f"CUST-{i % 50:03d}"))
        rows.append((day + pd.Timedelta(hours=15), daily_out, "out", f"SUP-{i % 3}"))
    return rows


@pytest.fixture(scope="session")
def healthy_df() -> pd.DataFrame:
    return ingest.normalise(generate_merchant("tendai-grocery"))


@pytest.fixture(scope="session")
def fraud_df() -> pd.DataFrame:
    return ingest.normalise(generate_merchant("quickcash-electronics"))


@pytest.fixture()
def steady_df() -> pd.DataFrame:
    return make_df(steady_rows())
