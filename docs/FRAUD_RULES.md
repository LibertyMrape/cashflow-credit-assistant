# Fraud & anomaly rules

Implemented in [`api/app/fraud.py`](../api/app/fraud.py). Each rule returns a flag with a **severity**, a plain-language
**explanation** and concrete **evidence** (timestamps, counterparties, amounts), or nothing. Thresholds are module-level
constants so they are easy to tune.

| Rule | What it catches | Trigger (defaults) | Severity |
|---|---|---|---|
| `round_tripping` | Money received from a party and sent straight back to the same party (inflated turnover) | ≥ 3 in/out pairs with the same counterparty, amounts within 3%, within 72 h | high if ≥ 6 pairs or ≥ 10% of inflow, else medium |
| `pre_application_spike` | Window dressing just before applying | Last 30 days of inflow ≥ 2× the median earlier 30-day window **and** ≥ 1.25× the best earlier window (so normal seasonal peaks are not flagged) | high if ≥ 3×, else medium |
| `velocity_burst` | Scripted or split transfers | ≥ 20 transactions inside any 60-minute window | high if ≥ 3 bursts, else medium |
| `duplicate_transactions` | Same payment recorded repeatedly | ≥ 3 groups of identical (party, direction, amount) within 10 minutes | high if ≥ 10 extra entries, else medium |
| `structuring` | Splitting payments to stay under a limit | ≥ 4 amounts in [900, 1,000) within 7 days | high if ≥ 8, else medium |
| `night_bursts` | Account takeover / mule activity | ≥ 10 transactions between 00:00–05:00 and either ≥ 5% of all activity or ≥ 3 nights with 5+ transactions | high if ≥ 20% or ≥ 5 burst nights, else medium |
| `anomalous_days` | Anything unusual the rules did not anticipate | Isolation Forest anomaly score ≥ 0.66 on a per-day profile | medium if ≥ 8 days, else low |
| `balance_breaks` | Amounts typed over or rows deleted in a statement | The statement has a running-balance column and a row's balance ≠ previous balance ± amount (2 cent tolerance; oldest-first and newest-first both tried) | high if ≥ 2 breaks and ≥ 5% of rows, else low |
| `edited_document` | A PDF changed after the bank or wallet produced it | Producer or Creator names a PDF editor (iLovePDF, Smallpdf, Sejda, Word, Acrobat Pro…), or the last save is more than 10 minutes after creation; repeated saves are noted | high if an editor **and** a later save, medium if either, low if only repeated saves |

Generic counterparties (`UNKNOWN`, `WALK-IN`, `CASH`) are excluded from the counterparty-based rules.

The last two rules look at the statement **file**, not the transactions, so they only run on uploads: `balance_breaks` needs a
balance column, `edited_document` needs a PDF. A PDF's metadata can be stripped or faked, so a clean result is not proof
that a statement is genuine; a flag is a reason to ask for the statement straight from the bank.

## Isolation Forest (machine-learning check)

Each trading day is described by six behavioural features relative to the merchant itself:

* number of transactions (log)
* value of inflows (log)
* share of inflow from first-time payers
* largest payment ÷ the merchant's median ticket (log)
* share of transactions at night
* outflow ÷ inflow

The first 30 days are skipped (every payer is "new" while the history builds up). An `IsolationForest`
(200 trees, fixed `random_state`) is fitted per merchant and days with an anomaly score ≥ 0.66 are reported. Because the
model is unsupervised and per-merchant, it is labelled as *worth a look, not proof* and on its own can only raise the
overall risk to *low* or *medium*.

## Overall risk level

| Level | Condition | Effect on the loan |
|---|---|---|
| none | no flags | — |
| low | only low-severity flags | — |
| medium | exactly one medium flag | approve with a "verify flagged transactions" note |
| high | any high flag, or ≥ 2 medium flags | **refer** to a loan officer; no automated offer |

## Tests

`tests/test_fraud.py` checks every rule twice: once with the pattern injected into a clean merchant (must flag) and once
with a near-miss that should *not* flag (e.g. same amounts hours apart, a recurring seasonal peak, occasional night
sales). It also asserts that the healthy sample raises nothing beyond *low* and that the fraudulent sample trips all six
rules.
