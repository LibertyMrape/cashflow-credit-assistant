"""Synthetic merchant generator.

Produces realistic-looking (but entirely fictional) sales and
mobile-money histories for four archetypes: healthy, seasonal, risky and
fraudulent. Output is fully deterministic for a given seed.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

END_DATE = pd.Timestamp("2026-11-30")


@dataclass(frozen=True)
class MerchantProfile:
    id: str
    name: str
    business_type: str
    location: str
    profile: str  # healthy | seasonal | risky | fraudulent
    description: str
    seed: int
    avg_ticket: float
    daily_tx: float
    open_prob: float
    monthly_trend: float  # multiplicative growth per month
    seasonal: tuple[float, ...]  # multiplier per calendar month Jan..Dec
    noise: float  # sd of random month-level shock
    customers: int
    zipf: float
    cost_ratio: float
    rent: float

    def meta(self) -> dict:
        d = asdict(self)
        return {k: d[k] for k in ("id", "name", "business_type", "location", "profile", "description")}


FLAT = (1.0,) * 12

PROFILES: tuple[MerchantProfile, ...] = (
    MerchantProfile(
        "tendai-grocery",
        "Tendai's Corner Grocery",
        "Neighbourhood grocery (tuckshop)",
        "Harare, Zimbabwe",
        "healthy",
        "Busy daily trade, many small customers, steady growth.",
        101,
        avg_ticket=4.8,
        daily_tx=32,
        open_prob=0.96,
        monthly_trend=1.015,
        seasonal=(0.95, 0.97, 1.0, 1.0, 0.98, 0.97, 0.98, 1.0, 1.0, 1.02, 1.04, 1.15),
        noise=0.04,
        customers=650,
        zipf=0.7,
        cost_ratio=0.77,
        rent=180,
    ),
    MerchantProfile(
        "amina-salon",
        "Amina Beauty Studio",
        "Hair & beauty salon",
        "Nairobi, Kenya",
        "healthy",
        "Loyal repeat clients, closed Sundays, growing bookings.",
        202,
        avg_ticket=12.5,
        daily_tx=13,
        open_prob=0.86,
        monthly_trend=1.02,
        seasonal=(0.92, 0.95, 1.0, 1.05, 0.98, 0.95, 0.95, 0.98, 1.0, 1.02, 1.05, 1.2),
        noise=0.05,
        customers=260,
        zipf=0.8,
        cost_ratio=0.62,
        rent=250,
    ),
    MerchantProfile(
        "chipo-agro",
        "Chipo Agro-Inputs",
        "Seed & fertiliser dealer",
        "Mutare, Zimbabwe",
        "seasonal",
        "Strong planting-season peaks (Oct–Jan), quiet dry season.",
        303,
        avg_ticket=28.0,
        daily_tx=6.5,
        open_prob=0.9,
        monthly_trend=1.005,
        seasonal=(1.6, 1.1, 0.8, 0.6, 0.55, 0.5, 0.55, 0.7, 1.1, 1.8, 2.2, 2.0),
        noise=0.06,
        customers=320,
        zipf=0.75,
        cost_ratio=0.74,
        rent=120,
    ),
    MerchantProfile(
        "joseph-veg",
        "Joseph Fresh Vegetables",
        "Market vegetable stall",
        "Lusaka, Zambia",
        "risky",
        "Shrinking, irregular sales that depend on a few bulk buyers.",
        404,
        avg_ticket=9.0,
        daily_tx=9,
        open_prob=0.55,
        monthly_trend=0.94,
        seasonal=FLAT,
        noise=0.30,
        customers=18,
        zipf=1.4,
        cost_ratio=0.97,
        rent=90,
    ),
    MerchantProfile(
        "quickcash-electronics",
        "QuickCash Phone Accessories",
        "Phone accessories kiosk",
        "Kampala, Uganda",
        "fraudulent",
        "Looks profitable on paper, but inflows are inflated by circular and suspicious transfers.",
        505,
        avg_ticket=6.0,
        daily_tx=24,
        open_prob=0.92,
        monthly_trend=1.01,
        seasonal=FLAT,
        noise=0.05,
        customers=300,
        zipf=0.8,
        cost_ratio=0.8,
        rent=150,
    ),
)

PROFILE_BY_ID = {p.id: p for p in PROFILES}


def _rows_for_sales(p: MerchantProfile, rng: np.random.Generator, months: int) -> list[dict]:
    start = (END_DATE - pd.DateOffset(months=months)) + pd.Timedelta(days=1)
    days = pd.date_range(start, END_DATE, freq="D")
    ranks = np.arange(1, p.customers + 1)
    weights = 1.0 / ranks**p.zipf
    weights /= weights.sum()
    customer_ids = [f"CUST-{rng.integers(1000, 9999)}-{i:03d}" for i in range(p.customers)]

    month_shock: dict[pd.Period, float] = {}
    rows: list[dict] = []
    for day in days:
        period = day.to_period("M")
        if period not in month_shock:
            month_shock[period] = max(0.3, rng.normal(1.0, p.noise))
        if p.business_type.startswith("Hair") and day.day_of_week == 6:
            continue
        if rng.random() > p.open_prob:
            continue
        months_in = (period - start.to_period("M")).n
        level = (
            p.daily_tx
            * p.monthly_trend**months_in
            * p.seasonal[day.month - 1]
            * month_shock[period]
            * (1.25 if day.day_of_week == 5 else 1.0)
        )
        n = rng.poisson(level)
        for _ in range(n):
            hour = float(np.clip(rng.normal(13.0, 3.0), 6.5, 20.5))
            ts = day + pd.Timedelta(hours=hour) + pd.Timedelta(seconds=int(rng.integers(0, 59)))
            amount = round(float(rng.lognormal(np.log(p.avg_ticket), 0.45)), 2)
            rows.append(
                {
                    "timestamp": ts,
                    "amount": max(0.5, amount),
                    "direction": "in",
                    "counterparty": customer_ids[rng.choice(p.customers, p=weights)],
                    "channel": "mobile_money" if rng.random() < 0.7 else "pos",
                    "description": "Customer payment",
                }
            )
    return rows


def _rows_for_expenses(p: MerchantProfile, sales: pd.DataFrame, rng: np.random.Generator) -> list[dict]:
    rows: list[dict] = []
    monthly = sales.set_index("timestamp")["amount"].resample("MS").sum()
    suppliers = [f"SUP-{rng.integers(100, 999)}" for _ in range(4)]
    for month_start, inflow in monthly.items():
        cost = inflow * p.cost_ratio * rng.normal(1.0, 0.03)
        if cost <= 0:
            continue
        parts = int(rng.integers(5, 10))  # roughly two restocks a week
        split = rng.dirichlet(np.ones(parts) * 4) * cost
        days_in_month = month_start.days_in_month
        for amt in split:
            day = month_start + pd.Timedelta(days=int(rng.integers(0, days_in_month)))
            ts = day + pd.Timedelta(hours=float(rng.uniform(8, 17)))
            rows.append(
                {
                    "timestamp": ts,
                    "amount": round(float(amt), 2),
                    "direction": "out",
                    "counterparty": suppliers[int(rng.integers(0, len(suppliers)))],
                    "channel": "mobile_money",
                    "description": "Stock purchase",
                }
            )
    months = sales["timestamp"].dt.to_period("M").unique()
    for period in months:
        first = period.to_timestamp()
        rows.append(
            {
                "timestamp": first + pd.Timedelta(days=1, hours=10),
                "amount": float(p.rent),
                "direction": "out",
                "counterparty": "LANDLORD",
                "channel": "mobile_money",
                "description": "Shop rent",
            }
        )
        rows.append(
            {
                "timestamp": first + pd.Timedelta(days=int(rng.integers(5, 20)), hours=11),
                "amount": round(float(rng.uniform(15, 45)), 2),
                "direction": "out",
                "counterparty": "UTILITY-POWER",
                "channel": "mobile_money",
                "description": "Electricity token",
            }
        )
    return rows


def _inject_fraud(rows: list[dict], rng: np.random.Generator) -> None:
    def add(ts, amount, direction, party, desc, channel="mobile_money"):
        rows.append(
            {
                "timestamp": ts,
                "amount": round(float(amount), 2),
                "direction": direction,
                "counterparty": party,
                "channel": channel,
                "description": desc,
            }
        )

    # 1. Round-tripping: money in from a party and back out to the same party within 48h.
    partners = ["P2P-5531", "P2P-7720", "P2P-1904"]
    for i in range(10):
        ts = END_DATE - pd.Timedelta(days=int(rng.integers(5, 330)), hours=int(rng.integers(0, 10)))
        amount = rng.uniform(400, 850)
        party = partners[i % 3]
        add(ts, amount, "in", party, "Transfer received")
        add(ts + pd.Timedelta(hours=float(rng.uniform(2, 40))), amount * 0.99, "out", party, "Transfer sent")

    # 2. Pre-application spike: large inflows from new parties in the last 30 days.
    for _ in range(40):
        ts = END_DATE - pd.Timedelta(days=float(rng.uniform(0, 28))) + pd.Timedelta(hours=12)
        add(ts, rng.uniform(250, 480), "in", f"P2P-{rng.integers(2000, 2999)}", "Transfer received")

    # 3. Structuring: repeated amounts just under 1,000.
    base = END_DATE - pd.Timedelta(days=45)
    for _ in range(9):
        add(
            base + pd.Timedelta(days=float(rng.uniform(0, 5))),
            rng.uniform(950, 995),
            "in",
            f"P2P-{rng.integers(3000, 3999)}",
            "Transfer received",
        )

    # 4. Night-time bursts.
    for _ in range(6):
        night = (END_DATE - pd.Timedelta(days=int(rng.integers(1, 120)))).normalize()
        for _ in range(int(rng.integers(6, 11))):
            add(
                night + pd.Timedelta(hours=float(rng.uniform(1, 3.5))),
                rng.uniform(20, 120),
                "in",
                f"P2P-{rng.integers(4000, 4999)}",
                "Transfer received",
            )

    # 5. Velocity bursts: dozens of small transfers within 45 minutes.
    for _ in range(2):
        start = (END_DATE - pd.Timedelta(days=int(rng.integers(10, 90)))).normalize() + pd.Timedelta(hours=15)
        for _ in range(26):
            add(
                start + pd.Timedelta(minutes=float(rng.uniform(0, 45))),
                rng.uniform(5, 30),
                "in",
                f"P2P-{rng.integers(5000, 5999)}",
                "Transfer received",
            )

    # 6. Duplicates: identical payments repeated within minutes.
    for _ in range(4):
        ts = END_DATE - pd.Timedelta(days=int(rng.integers(5, 200))) + pd.Timedelta(hours=10)
        amount = round(rng.uniform(60, 150), 2)
        party = f"P2P-{rng.integers(6000, 6999)}"
        for k in range(3):
            add(ts + pd.Timedelta(minutes=2 * k), amount, "in", party, "Transfer received")


def generate_merchant(profile: MerchantProfile | str, months: int = 12, seed: int | None = None) -> pd.DataFrame:
    """Generate a full transaction history for one merchant profile."""
    p = PROFILE_BY_ID[profile] if isinstance(profile, str) else profile
    rng = np.random.default_rng(p.seed if seed is None else seed)
    sales_rows = _rows_for_sales(p, rng, months)
    sales = pd.DataFrame(sales_rows)
    rows = sales_rows + _rows_for_expenses(p, sales, rng)
    if p.profile == "fraudulent":
        _inject_fraud(rows, rng)
    df = pd.DataFrame(rows)
    df = df[df["timestamp"] <= END_DATE + pd.Timedelta(hours=23, minutes=59)]
    df = df.sort_values("timestamp").reset_index(drop=True)
    df.insert(0, "transaction_id", [f"TX{p.seed:03d}{i:06d}" for i in range(len(df))])
    return df
