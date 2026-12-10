"""Cash-flow feature engineering.

Every feature is a plain, explainable statistic of the merchant's
transaction history; nothing here is a black box.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd


@dataclass
class CashFlowFeatures:
    months_observed: int
    period_start: str
    period_end: str
    transaction_count: int
    total_inflow: float
    total_outflow: float
    avg_monthly_inflow: float
    avg_monthly_outflow: float
    median_monthly_net: float
    worst_month_net: float
    best_month_net: float
    inflow_volatility: float  # coefficient of variation of monthly inflow
    growth_trend: float  # fitted monthly growth of inflow, as a share of the mean
    seasonality_index: float  # peak month inflow / trough month inflow
    inflow_outflow_ratio: float
    days_with_sales_ratio: float  # share of calendar days with at least one inflow
    customer_concentration: float  # share of inflow from the top 3 payers
    unique_customers: int
    negative_months_ratio: float
    avg_ticket_size: float

    def to_dict(self) -> dict:
        return asdict(self)


def monthly_summary(df: pd.DataFrame) -> pd.DataFrame:
    """Inflow, outflow and net per calendar month (missing months are zero)."""
    month = df["timestamp"].dt.to_period("M")
    signed = df.assign(month=month)
    pivot = signed.pivot_table(
        index="month", columns="direction", values="amount", aggfunc="sum", fill_value=0.0
    ).reindex(columns=["in", "out"], fill_value=0.0)
    full_range = pd.period_range(month.min(), month.max(), freq="M")
    pivot = pivot.reindex(full_range, fill_value=0.0)
    out = pd.DataFrame(
        {
            "month": [str(p) for p in pivot.index],
            "inflow": pivot["in"].to_numpy(dtype=float),
            "outflow": pivot["out"].to_numpy(dtype=float),
        }
    )
    out["net"] = out["inflow"] - out["outflow"]
    return out


def _growth_trend(inflows: np.ndarray) -> float:
    if len(inflows) < 3 or inflows.mean() <= 0:
        return 0.0
    x = np.arange(len(inflows), dtype=float)
    slope = np.polyfit(x, inflows, 1)[0]
    return float(slope / inflows.mean())


def compute_features(df: pd.DataFrame) -> CashFlowFeatures:
    monthly = monthly_summary(df)
    inflow = monthly["inflow"].to_numpy()
    net = monthly["net"].to_numpy()

    ins = df[df["direction"] == "in"]
    outs = df[df["direction"] == "out"]
    total_in = float(ins["amount"].sum())
    total_out = float(outs["amount"].sum())

    mean_in = float(inflow.mean()) if len(inflow) else 0.0
    volatility = float(inflow.std(ddof=0) / mean_in) if mean_in > 0 else 0.0
    positive = inflow[inflow > 0]
    seasonality = float(positive.max() / positive.min()) if len(positive) else 1.0

    start = df["timestamp"].min().normalize()
    end = df["timestamp"].max().normalize()
    calendar_days = max(1, (end - start).days + 1)
    sales_days = ins["timestamp"].dt.normalize().nunique()

    by_payer = ins.groupby("counterparty")["amount"].sum().sort_values(ascending=False)
    concentration = float(by_payer.head(3).sum() / total_in) if total_in > 0 else 1.0

    return CashFlowFeatures(
        months_observed=int(len(monthly)),
        period_start=start.date().isoformat(),
        period_end=end.date().isoformat(),
        transaction_count=int(len(df)),
        total_inflow=round(total_in, 2),
        total_outflow=round(total_out, 2),
        avg_monthly_inflow=round(mean_in, 2),
        avg_monthly_outflow=round(float(monthly["outflow"].mean()), 2),
        median_monthly_net=round(float(np.median(net)), 2),
        worst_month_net=round(float(net.min()), 2),
        best_month_net=round(float(net.max()), 2),
        inflow_volatility=round(volatility, 4),
        growth_trend=round(_growth_trend(inflow), 4),
        seasonality_index=round(seasonality, 3),
        inflow_outflow_ratio=round(total_in / total_out, 4) if total_out > 0 else 10.0,
        days_with_sales_ratio=round(min(1.0, sales_days / calendar_days), 4),
        customer_concentration=round(concentration, 4),
        unique_customers=int(ins["counterparty"].nunique()),
        negative_months_ratio=round(float((net < 0).mean()), 4),
        avg_ticket_size=round(total_in / len(ins), 2) if len(ins) else 0.0,
    )
