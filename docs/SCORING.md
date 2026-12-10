# How the score works

The Cash-Flow Credit Assistant uses a **transparent logistic scorecard**. Every point on the score can be traced back to one
cash-flow fact about the merchant, which is what makes the reason codes honest rather than decorative.

## 1. Features

Computed in [`api/app/features.py`](../api/app/features.py) from the normalised transaction table.

| Feature | Definition |
|---|---|
| `avg_monthly_inflow` | Mean money-in per calendar month (empty months count as zero) |
| `median_monthly_net` | Median of (inflow − outflow) per month — the "typical surplus" |
| `worst_month_net` | Lowest monthly net cash flow — used for the stress test |
| `inflow_volatility` | Coefficient of variation (σ / μ) of monthly inflow |
| `growth_trend` | Slope of a linear fit to monthly inflow, divided by mean inflow (≈ % growth per month) |
| `seasonality_index` | Best month's inflow ÷ weakest month's inflow |
| `inflow_outflow_ratio` | Total money in ÷ total money out |
| `days_with_sales_ratio` | Share of calendar days with at least one inflow |
| `customer_concentration` | Share of inflow coming from the top-3 payers |
| `negative_months_ratio` | Share of months where outflow exceeded inflow |
| `months_observed` | Length of history |

## 2. Scorecard

For each factor *i* a bounded transform *xᵢ* is computed (logs / clipping keep one extreme value from dominating), then:

```
logit(P(good)) = b0 + Σ wᵢ · (xᵢ − refᵢ)
score          = clamp(600 + 40 · Σ wᵢ · (xᵢ − refᵢ), 300, 850)
PD             = 1 / (1 + exp(b0 + Σ wᵢ · (xᵢ − refᵢ)))      with b0 = ln(0.92 / 0.08)
```

* `refᵢ` describes a *typical acceptable merchant*; a merchant exactly at every reference scores **600** with ≈ 8% PD.
* 40 points ≈ one unit of log-odds (≈ 28 points to double the odds of repayment).
* Because the model is additive, **each factor's points are exact**: `pointsᵢ = 40 · wᵢ · (xᵢ − refᵢ)`.

| Code | Factor | Transform *x* | Reference | Weight | Points range |
|---|---|---|---|---|---|
| CF01 | Monthly sales level | log₁₀(avg monthly inflow), clipped 2 – 4.5 | 3.0 (≈ 1,000/month) | +1.2 | −48 … +72 |
| CF02 | Income stability | volatility, clipped 0 – 1.2 | 0.30 | −2.5 | −90 … +30 |
| CF03 | Sales trend | growth per month, clipped ±10% | 0 | +12 | −48 … +48 |
| CF04 | Seasonality | ln(peak/trough), clipped 0 – 2 | 0.5 | −0.5 | −30 … +10 |
| CF05 | Money in vs money out | in/out ratio, clipped 0.8 – 1.6 | 1.15 | +3.0 | −42 … +54 |
| CF06 | Trading consistency | days-with-sales ratio | 0.60 | +2.5 | −60 … +40 |
| CF07 | Customer diversity | top-3 payer share | 0.30 | −2.0 | −56 … +24 |
| CF08 | Loss-making months | negative-month share | 0.10 | −3.0 | −108 … +12 |
| CF09 | Length of history | months, clipped 1 – 12 | 6 | +0.12 | −24 … +29 |

**Monotonicity by construction.** Weight signs are fixed by credit logic (more income → better, more volatility → worse,
…) and every transform is non-decreasing, so the score can never move the "wrong" way. This is enforced by
`tests/test_scoring.py::test_score_is_monotonic_in_each_feature`, which sweeps each feature across its range.

**Why expert weights instead of a trained model?** There is no public repayment data for informal African merchants, and
training on synthetic labels would only teach the model the generator's assumptions. The scorecard is therefore
expert-calibrated and documented. Once real outcomes exist, the same structure can be re-fitted with a
sign-constrained logistic regression without changing the explanation machinery.

## 3. Reason codes

Contributions are sorted by points. The three largest positive contributions become *"Helping the score"* and the three
most negative become *"Holding it back"* (the adverse-action reasons). Each carries a code, the measured value and a
plain-language sentence, e.g.:

> **CF08 Loss-making months −108 pts** — Spending exceeded income in 100% of months.

## 4. Bands

| Band | Score | Label | Tenor | Monthly rate | Instalment cap |
|---|---|---|---|---|---|
| A | 720 – 850 | Low risk | 12 months | 2.5% | 30% of median net |
| B | 660 – 719 | Moderate-low risk | 9 months | 3.0% | 30% |
| C | 600 – 659 | Moderate risk | 6 months | 3.5% | 25% |
| D | 540 – 599 | Elevated risk | 3 months | 4.0% | 20% |
| E | 300 – 539 | High risk | — | — | Decline |

## 5. Safe loan sizing

Implemented in [`api/app/loan.py`](../api/app/loan.py):

1. **Affordability cap** — instalment ≤ band share (max **30%**) × median monthly net cash flow.
2. **Worst-month stress test** — instalment ≤ 80% of the worst observed month's net cash flow, so the merchant could still
   pay in their weakest month. A negative worst month means no offer.
3. **Exposure limit** — principal ≤ 1.5 × average monthly inflow.
4. **Principal** = instalment × annuity factor(rate, tenor), rounded down to the nearest 10; minimum loan 50.
5. **Fraud gate** — if fraud risk is *high* the offer becomes **refer** (manual review); *medium* adds a verification note.

The response also reports a *revenue-shock headroom*: median net − 20% of average inflow − instalment.

`tests/test_loan.py` checks 300 random merchant profiles and asserts that every non-declined offer respects the 30% cap,
the stress test and the exposure limit.
