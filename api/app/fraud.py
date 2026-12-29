"""Fraud and anomaly detection.

Six transparent rules catch well-known manipulation patterns in
mobile-money histories, two more check the statement file itself (running
balances that don't add up, and PDFs saved by an editing tool), and an
Isolation Forest over daily activity profiles surfaces anything unusual the
rules did not anticipate. Every flag carries a plain-language explanation
and the evidence behind it.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

GENERIC_PARTIES = {"UNKNOWN", "WALK-IN", "WALKIN", "CASH", "", "NAN"}

# Tunable thresholds (documented in docs/FRAUD_RULES.md)
ROUND_TRIP_WINDOW = pd.Timedelta(hours=72)
ROUND_TRIP_TOLERANCE = 0.03
ROUND_TRIP_MIN_PAIRS = 3
SPIKE_WINDOW_DAYS = 30
SPIKE_RATIO = 2.0
SPIKE_VS_PEAK = 1.25  # must also beat the best earlier window, so normal seasonal peaks are not flagged
VELOCITY_WINDOW = pd.Timedelta(minutes=60)
VELOCITY_MIN_TX = 20
DUPLICATE_WINDOW = pd.Timedelta(minutes=10)
DUPLICATE_MIN_GROUPS = 3
STRUCTURING_THRESHOLD = 1000.0
STRUCTURING_BAND = 0.10
STRUCTURING_MIN_TX = 4
NIGHT_HOURS = range(0, 5)
NIGHT_MIN_SHARE = 0.05
NIGHT_MIN_TX = 10
NIGHT_BURST_TX = 5  # overnight transactions that make a single night a "burst"
NIGHT_MIN_BURSTS = 3
ANOMALY_SCORE_CUTOFF = 0.66  # isolation-forest anomaly score (0.5 = normal, 1 = extreme)

BALANCE_BREAK_SHARE = 0.05  # share of rows whose running balance doesn't follow from the amounts
BALANCE_MIN_BREAKS = 2
EDIT_GAP = 600  # seconds between a PDF's creation and its last save that count as a later edit
# Tools people use to change a PDF after the bank or wallet produced it. Matched in Producer or Creator.
PDF_EDITORS = (
    "ilovepdf",
    "smallpdf",
    "sejda",
    "pdfescape",
    "pdf-xchange",
    "foxit phantompdf",
    "foxit pdf editor",
    "nitro",
    "pdfelement",
    "wondershare",
    "pdffiller",
    "dochub",
    "canva",
    "photoshop",
    "inkscape",
    "libreoffice",
    "microsoft® word",
    "microsoft word",
    "acrobat pro",
    "acrobat standard",
)

SEVERITY_ORDER = {"low": 1, "medium": 2, "high": 3}


@dataclass
class FraudFlag:
    rule: str
    title: str
    severity: str  # low | medium | high
    explanation: str
    evidence: list[str] = field(default_factory=list)
    count: int = 0


@dataclass
class FraudReport:
    risk_level: str  # none | low | medium | high
    flags: list[FraudFlag]

    def to_dict(self) -> dict:
        return asdict(self)


def _money(v: float) -> str:
    return f"{v:,.2f}"


def detect_round_tripping(df: pd.DataFrame) -> FraudFlag | None:
    """Money received from a party and sent straight back (or vice versa)."""
    pairs: list[tuple[str, pd.Timestamp, float]] = []
    named = df[~df["counterparty"].str.upper().isin(GENERIC_PARTIES)]
    two_way = set(named.loc[named["direction"] == "in", "counterparty"]) & set(
        named.loc[named["direction"] == "out", "counterparty"]
    )
    named = named[named["counterparty"].isin(two_way)]
    for party, grp in named.groupby("counterparty"):
        ins = grp[grp["direction"] == "in"]
        outs = grp[grp["direction"] == "out"]
        if ins.empty or outs.empty:
            continue
        used: set[int] = set()
        for _, tx_in in ins.iterrows():
            close = outs[(outs["timestamp"] - tx_in["timestamp"]).abs() <= ROUND_TRIP_WINDOW]
            for idx, tx_out in close.iterrows():
                if idx in used:
                    continue
                if abs(tx_out["amount"] - tx_in["amount"]) <= ROUND_TRIP_TOLERANCE * tx_in["amount"]:
                    used.add(idx)
                    pairs.append((str(party), tx_in["timestamp"], float(tx_in["amount"])))
                    break
    if len(pairs) < ROUND_TRIP_MIN_PAIRS:
        return None
    total = sum(p[2] for p in pairs)
    inflow = df.loc[df["direction"] == "in", "amount"].sum()
    share = total / inflow if inflow else 0.0
    parties = sorted({p[0] for p in pairs})
    severity = "high" if len(pairs) >= 6 or share >= 0.10 else "medium"
    return FraudFlag(
        rule="round_tripping",
        title="Round-tripping between the same counterparties",
        severity=severity,
        explanation=(
            f"{len(pairs)} payments totalling {_money(total)} ({share:.0%} of all inflows) were received from and "
            f"sent back to the same {len(parties)} counterpart{'y' if len(parties) == 1 else 'ies'} within 72 hours. "
            "Circular flows like this inflate apparent sales without real trade."
        ),
        evidence=[f"{p[1]:%Y-%m-%d %H:%M} {p[0]} {_money(p[2])} in and back out" for p in pairs[:5]],
        count=len(pairs),
    )


def detect_pre_application_spike(df: pd.DataFrame) -> FraudFlag | None:
    """Inflows jump sharply in the final weeks before the application."""
    ins = df[df["direction"] == "in"]
    if ins.empty:
        return None
    end = df["timestamp"].max()
    days_back = (end - ins["timestamp"]).dt.days
    window = (days_back // SPIKE_WINDOW_DAYS).astype(int)
    totals = ins.groupby(window)["amount"].sum()
    full_windows = int((end - df["timestamp"].min()).days // SPIKE_WINDOW_DAYS)
    prior = totals.reindex(range(1, full_windows), fill_value=0.0)
    if len(prior) < 3 or 0 not in totals.index:
        return None
    baseline = float(prior.median())
    peak = float(prior.max())
    recent = float(totals.loc[0])
    if baseline <= 0:
        return None
    ratio = recent / baseline
    if ratio < SPIKE_RATIO or recent < SPIKE_VS_PEAK * peak:
        return None
    return FraudFlag(
        rule="pre_application_spike",
        title="Sudden inflow spike just before application",
        severity="high" if ratio >= 3.0 else "medium",
        explanation=(
            f"Inflows in the last {SPIKE_WINDOW_DAYS} days ({_money(recent)}) are {ratio:.1f}x the typical "
            f"{SPIKE_WINDOW_DAYS}-day level ({_money(baseline)}) and {recent / peak:.1f}x the best earlier period, "
            "so it is not a normal seasonal peak. Short-term window dressing can make a business look larger than it is."
        ),
        evidence=[
            f"Last {SPIKE_WINDOW_DAYS} days: {_money(recent)}",
            f"Typical {SPIKE_WINDOW_DAYS} days: {_money(baseline)}",
            f"Best earlier {SPIKE_WINDOW_DAYS} days: {_money(peak)}",
        ],
        count=1,
    )


def _burst_windows(ts: pd.Series, window: pd.Timedelta, min_count: int) -> list[tuple[pd.Timestamp, int]]:
    t = ts.sort_values().to_numpy()
    if len(t) < min_count:
        return []
    ends = np.searchsorted(t, t + np.timedelta64(window), side="left")
    counts = ends - np.arange(len(t))
    bursts: list[tuple[pd.Timestamp, int]] = []
    i = 0
    while i < len(t):
        if counts[i] >= min_count:
            bursts.append((pd.Timestamp(t[i]), int(counts[i])))
            i = int(ends[i])  # skip past this window so bursts don't overlap
        else:
            i += 1
    return bursts


def detect_velocity_bursts(df: pd.DataFrame) -> FraudFlag | None:
    """Many transactions packed into a single hour."""
    bursts = _burst_windows(df["timestamp"], VELOCITY_WINDOW, VELOCITY_MIN_TX)
    if not bursts:
        return None
    hourly = df.groupby(df["timestamp"].dt.floor("h")).size()
    typical = float(hourly.median()) if len(hourly) else 1.0
    peak = max(b[1] for b in bursts)
    return FraudFlag(
        rule="velocity_burst",
        title="Transaction velocity bursts",
        severity="high" if len(bursts) >= 3 else "medium",
        explanation=(
            f"{len(bursts)} burst(s) of {VELOCITY_MIN_TX}+ transactions within 60 minutes (peak {peak}); a typical "
            f"active hour has about {typical:.0f}. Bursts like this often indicate scripted or split transfers."
        ),
        evidence=[f"{b[0]:%Y-%m-%d %H:%M}: {b[1]} transactions in 60 min" for b in bursts[:5]],
        count=len(bursts),
    )


def detect_duplicates(df: pd.DataFrame) -> FraudFlag | None:
    """Same amount, same party, same direction repeated within minutes."""
    named = df[~df["counterparty"].str.upper().isin(GENERIC_PARTIES)].sort_values("timestamp")
    named = named[named.duplicated(["counterparty", "direction", "amount"], keep=False)]
    groups: list[tuple[pd.Timestamp, str, float, int]] = []
    for (party, _direction, amount), grp in named.groupby(["counterparty", "direction", "amount"]):
        if len(grp) < 2:
            continue
        ts = grp["timestamp"].tolist()
        run_start, run_len = ts[0], 1
        for prev, cur in zip(ts, ts[1:], strict=False):
            if cur - prev <= DUPLICATE_WINDOW:
                run_len += 1
            else:
                if run_len >= 2:
                    groups.append((run_start, str(party), float(amount), run_len))
                run_start, run_len = cur, 1
        if run_len >= 2:
            groups.append((run_start, str(party), float(amount), run_len))
    if len(groups) < DUPLICATE_MIN_GROUPS:
        return None
    groups.sort(key=lambda g: g[0])
    extra = sum(g[3] - 1 for g in groups)
    return FraudFlag(
        rule="duplicate_transactions",
        title="Duplicate transactions",
        severity="high" if extra >= 10 else "medium",
        explanation=(
            f"{len(groups)} sets of identical transactions (same party, same amount) were repeated within "
            f"10 minutes, adding {extra} likely duplicate entries. Duplicates inflate turnover."
        ),
        evidence=[f"{g[0]:%Y-%m-%d %H:%M} {g[1]} {_money(g[2])} x{g[3]}" for g in groups[:5]],
        count=len(groups),
    )


def detect_structuring(df: pd.DataFrame) -> FraudFlag | None:
    """Amounts kept just under a reporting/limit threshold."""
    lo = STRUCTURING_THRESHOLD * (1 - STRUCTURING_BAND)
    near = df[(df["amount"] >= lo) & (df["amount"] < STRUCTURING_THRESHOLD)]
    if len(near) < STRUCTURING_MIN_TX:
        return None
    bursts = _burst_windows(near["timestamp"], pd.Timedelta(days=7), STRUCTURING_MIN_TX)
    if not bursts:
        return None
    total = int(sum(b[1] for b in bursts))
    return FraudFlag(
        rule="structuring",
        title="Structured amounts just below a limit",
        severity="high" if total >= 8 else "medium",
        explanation=(
            f"{total} transactions between {_money(lo)} and {_money(STRUCTURING_THRESHOLD)} were clustered within "
            f"7-day windows. Splitting payments to stay just under a limit is a classic structuring pattern."
        ),
        evidence=[f"Week of {b[0]:%Y-%m-%d}: {b[1]} near-limit transactions" for b in bursts[:5]],
        count=total,
    )


def detect_night_activity(df: pd.DataFrame) -> FraudFlag | None:
    """Unusual night-time activity (00:00-05:00): either a high share overall or repeated burst nights."""
    night = df[df["timestamp"].dt.hour.isin(NIGHT_HOURS)]
    if len(night) < NIGHT_MIN_TX:
        return None
    share = len(night) / len(df)
    per_night = night.groupby(night["timestamp"].dt.date).size().sort_values(ascending=False)
    burst_nights = per_night[per_night >= NIGHT_BURST_TX]
    if share < NIGHT_MIN_SHARE and len(burst_nights) < NIGHT_MIN_BURSTS:
        return None
    return FraudFlag(
        rule="night_bursts",
        title="Night-time transaction bursts",
        severity="high" if share >= 0.20 or len(burst_nights) >= 5 else "medium",
        explanation=(
            f"{len(night)} transactions ({share:.1%}) happened between 00:00 and 05:00, including "
            f"{len(burst_nights)} night(s) with {NIGHT_BURST_TX}+ transactions, when a retail business is normally "
            "closed. Night-time bursts are common in account takeover and money-mule activity."
        ),
        evidence=[f"{d}: {n} transactions overnight" for d, n in per_night.head(5).items()],
        count=int(len(night)),
    )


def daily_profile(df: pd.DataFrame) -> pd.DataFrame:
    """Per-day behavioural features used by the Isolation Forest (trading days only)."""
    df = df.sort_values("timestamp")
    day = df["timestamp"].dt.normalize()
    ins = df[df["direction"] == "in"]
    in_day = ins["timestamp"].dt.normalize()
    first_seen = ins.groupby("counterparty")["timestamp"].transform("min").dt.normalize()
    new_payer_value = ins["amount"].where(first_seen == in_day, 0.0)
    median_ticket = float(ins["amount"].median()) if len(ins) else 1.0
    profile = pd.DataFrame(
        {
            "tx": df.groupby(day).size(),
            "inflow": ins.groupby(in_day)["amount"].sum(),
            "new_payer_share": new_payer_value.groupby(in_day).sum() / ins.groupby(in_day)["amount"].sum(),
            "largest_vs_typical": ins.groupby(in_day)["amount"].max() / median_ticket,
            "night_share": df["timestamp"].dt.hour.isin(NIGHT_HOURS).groupby(day).mean(),
            "out_in_ratio": df["amount"].where(df["direction"] == "out", 0.0).groupby(day).sum()
            / ins.groupby(in_day)["amount"].sum(),
        }
    )
    profile = profile.dropna(subset=["inflow"]).fillna(0.0)
    # Skip the first 30 days: every payer is "new" while history is still building up.
    start = df["timestamp"].min().normalize() + pd.Timedelta(days=30)
    return profile[profile.index >= start]


def detect_anomalous_days(df: pd.DataFrame, random_state: int = 42) -> FraudFlag | None:
    """Isolation Forest over daily behaviour profiles (unsupervised)."""
    daily = daily_profile(df)
    if len(daily) < 30:
        return None
    X = np.column_stack(
        [
            np.log1p(daily["tx"]),
            np.log1p(daily["inflow"]),
            daily["new_payer_share"],
            np.log1p(daily["largest_vs_typical"]),
            daily["night_share"],
            np.log1p(daily["out_in_ratio"].clip(upper=20)),
        ]
    )
    model = IsolationForest(n_estimators=200, contamination="auto", random_state=random_state).fit(X)
    daily = daily.assign(anomaly=-model.score_samples(X))  # higher = more anomalous, ~0.5 normal
    flagged = daily[daily["anomaly"] >= ANOMALY_SCORE_CUTOFF].sort_values("anomaly", ascending=False)
    if flagged.empty:
        return None
    return FraudFlag(
        rule="anomalous_days",
        title="Unusual trading days (machine-learning check)",
        severity="medium" if len(flagged) >= 8 else "low",
        explanation=(
            f"An Isolation Forest compared each trading day (number of payments, value, share from first-time "
            f"payers, largest payment, night-time share, spending vs income) against this merchant's own normal "
            f"pattern and found {len(flagged)} highly unusual day(s). Worth a quick look, but not proof of wrongdoing."
        ),
        evidence=[
            f"{d:%Y-%m-%d}: {int(r.tx)} tx, in {_money(r.inflow)}, {r.new_payer_share:.0%} from new payers"
            for d, r in flagged.head(5).iterrows()
        ],
        count=int(len(flagged)),
    )


def detect_balance_breaks(df: pd.DataFrame) -> FraudFlag | None:
    check = df.attrs.get("balance_check")
    if not check or not check["breaks"]:
        return None
    share = check["breaks"] / max(check["rows"] - 1, 1)
    serious = check["breaks"] >= BALANCE_MIN_BREAKS and share >= BALANCE_BREAK_SHARE
    return FraudFlag(
        rule="balance_breaks",
        title="Running balance doesn't add up",
        severity="high" if serious else "low",
        explanation=(
            f"On {check['breaks']} of {check['rows']} rows the balance does not equal the previous balance "
            "plus or minus the amount. Genuine statements always add up; rows that don't suggest amounts "
            "were typed over or rows were removed."
            + ("" if serious else " A single break can be a bank rounding or a page split, so check it by eye.")
        ),
        evidence=list(check.get("examples", [])),
        count=int(check["breaks"]),
    )


def _seconds_between(a: str | None, b: str | None) -> float | None:
    if not a or not b:
        return None
    try:
        return (datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds()
    except ValueError:
        return None


def detect_edited_document(df: pd.DataFrame) -> FraudFlag | None:
    doc = df.attrs.get("document") or {}
    if doc.get("kind") != "pdf":
        return None
    evidence: list[str] = []
    severity = "low"
    made_with = f"{doc.get('producer', '')} {doc.get('creator', '')}".lower()
    editor = next((name for name in PDF_EDITORS if name in made_with), None)
    if editor:
        severity = "medium"
        evidence.append(f"Made or saved with: {(doc.get('producer') or doc.get('creator'))}")
    gap = _seconds_between(doc.get("created"), doc.get("modified"))
    if gap is not None and gap > EDIT_GAP:
        severity = "medium"
        evidence.append(f"Created {doc['created']}, last changed {doc['modified']}")
    if doc.get("saves", 0) > 1:
        evidence.append(f"Saved {doc['saves']} times (each save after the first adds a new section to the file)")
    if not evidence:
        return None
    if editor and gap is not None and gap > EDIT_GAP:
        severity = "high"
    return FraudFlag(
        rule="edited_document",
        title="Statement file may have been edited",
        severity=severity,
        explanation=(
            "The PDF's own details show it was changed after it was first made, or made with a PDF editor rather "
            "than exported by the bank or wallet. Ask for the statement straight from the bank, or check it on "
            "the bank's portal."
        ),
        evidence=evidence,
        count=len(evidence),
    )


RULES = (
    detect_round_tripping,
    detect_pre_application_spike,
    detect_velocity_bursts,
    detect_duplicates,
    detect_structuring,
    detect_night_activity,
    detect_anomalous_days,
    detect_balance_breaks,
    detect_edited_document,
)


def overall_risk(flags: list[FraudFlag]) -> str:
    if not flags:
        return "none"
    high = sum(f.severity == "high" for f in flags)
    medium = sum(f.severity == "medium" for f in flags)
    if high or medium >= 2:
        return "high"
    if medium:
        return "medium"
    return "low"


def detect_fraud(df: pd.DataFrame) -> FraudReport:
    flags = [flag for rule in RULES if (flag := rule(df)) is not None]
    flags.sort(key=lambda f: SEVERITY_ORDER[f.severity], reverse=True)
    return FraudReport(risk_level=overall_risk(flags), flags=flags)
