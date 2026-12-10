"""Parse and normalise merchant transaction data.

Accepts CSV or JSON exports with flexible column names (typical of
mobile-money statements and point-of-sale sales logs) and returns a
canonical DataFrame with the columns:

    timestamp (datetime64), amount (float, > 0), direction ("in" | "out"),
    counterparty (str), channel (str), description (str)
"""

from __future__ import annotations

import io
import json
from collections.abc import Iterable
from typing import Any

import pandas as pd

CANONICAL_COLUMNS = ["timestamp", "amount", "direction", "counterparty", "channel", "description"]

_ALIASES: dict[str, list[str]] = {
    "timestamp": ["timestamp", "datetime", "date_time", "date", "transaction_date", "time_stamp", "created_at"],
    "time": ["time", "transaction_time"],
    "amount": ["amount", "value", "amt", "transaction_amount", "total"],
    "direction": ["direction", "type", "dr_cr", "flow", "transaction_type", "credit_debit"],
    "counterparty": ["counterparty", "party", "customer", "payer", "payee", "msisdn", "account", "other_party"],
    "channel": ["channel", "source", "method", "payment_method"],
    "description": ["description", "details", "narration", "memo", "reference", "note"],
}

_IN_WORDS = {"in", "credit", "cr", "inflow", "received", "receive", "sale", "sales", "deposit", "c"}
_OUT_WORDS = {"out", "debit", "dr", "outflow", "sent", "send", "payment", "withdrawal", "purchase", "expense", "d"}


class IngestError(ValueError):
    """Raised when uploaded data cannot be interpreted."""


def _find(columns: Iterable[str], key: str) -> str | None:
    lookup = {c.strip().lower(): c for c in columns}
    for alias in _ALIASES[key]:
        if alias in lookup:
            return lookup[alias]
    return None


def normalise(df: pd.DataFrame) -> pd.DataFrame:
    """Map an arbitrary transaction table onto the canonical schema."""
    if df is None or df.empty:
        raise IngestError("No transactions found in the uploaded data.")

    ts_col = _find(df.columns, "timestamp")
    amt_col = _find(df.columns, "amount")
    if ts_col is None or amt_col is None:
        raise IngestError(
            "Data must include a date/timestamp column and an amount column. "
            f"Found columns: {', '.join(map(str, df.columns))}"
        )

    ts = df[ts_col].astype(str)
    time_col = _find(df.columns, "time")
    if time_col is not None and time_col != ts_col:
        ts = ts + " " + df[time_col].astype(str)
    timestamp = pd.to_datetime(ts, errors="coerce", utc=False, format="mixed")

    amount = pd.to_numeric(df[amt_col].astype(str).str.replace(r"[,\s$]", "", regex=True), errors="coerce")

    dir_col = _find(df.columns, "direction")
    if dir_col is not None:
        words = df[dir_col].astype(str).str.strip().str.lower()
        direction = pd.Series(
            ["in" if w in _IN_WORDS else "out" if w in _OUT_WORDS else None for w in words],
            index=df.index,
        )
        # Fall back to the amount sign where the direction word is unknown.
        direction = direction.fillna(amount.map(lambda a: "out" if pd.notna(a) and a < 0 else "in"))
    else:
        direction = amount.map(lambda a: "out" if pd.notna(a) and a < 0 else "in")

    def _text(key: str, default: str) -> pd.Series:
        col = _find(df.columns, key)
        if col is None:
            return pd.Series(default, index=df.index)
        return df[col].fillna(default).astype(str).str.strip().replace("", default)

    out = pd.DataFrame(
        {
            "timestamp": timestamp,
            "amount": amount.abs(),
            "direction": direction,
            "counterparty": _text("counterparty", "UNKNOWN"),
            "channel": _text("channel", "mobile_money"),
            "description": _text("description", ""),
        }
    )
    out = out.dropna(subset=["timestamp", "amount"])
    out = out[out["amount"] > 0]
    if out.empty:
        raise IngestError("No valid rows: check the date and amount columns.")
    if len(out) < 10:
        raise IngestError("At least 10 valid transactions are required for an assessment.")
    return out.sort_values("timestamp").reset_index(drop=True)


def from_csv_bytes(content: bytes) -> pd.DataFrame:
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as exc:  # pragma: no cover - pandas error types vary
        raise IngestError(f"Could not parse CSV: {exc}") from exc
    return normalise(df)


def from_records(records: list[dict[str, Any]]) -> pd.DataFrame:
    return normalise(pd.DataFrame.from_records(records))


def from_json_bytes(content: bytes) -> pd.DataFrame:
    try:
        payload = json.loads(content.decode("utf-8-sig"))
    except Exception as exc:
        raise IngestError(f"Could not parse JSON: {exc}") from exc
    if isinstance(payload, dict):
        payload = payload.get("transactions", payload.get("data"))
    if not isinstance(payload, list):
        raise IngestError("JSON must be a list of transactions or an object with a 'transactions' list.")
    return from_records(payload)


def from_upload(filename: str, content: bytes) -> pd.DataFrame:
    name = (filename or "").lower()
    if name.endswith(".json"):
        return from_json_bytes(content)
    if name.endswith(".csv") or name.endswith(".txt") or not name:
        return from_csv_bytes(content)
    raise IngestError("Unsupported file type: upload a .csv or .json file.")
