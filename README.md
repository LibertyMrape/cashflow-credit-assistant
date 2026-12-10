<div align="center">

# Cash-Flow Credit Assistant

**Explainable credit scores, safe loan offers and fraud flags for African small businesses — built from the sales and mobile-money records they already have.**

[![CI](https://github.com/LibertyMrape/cashflow-credit-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/LibertyMrape/cashflow-credit-assistant/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Tests](https://img.shields.io/badge/tests-92%20passing-brightgreen)](api/tests)

**[▶ Try the live demo](https://cashflow-credit-assistant.vercel.app)** · [API docs](https://cashflow-credit-api.vercel.app/docs)

![Dashboard for a healthy grocery merchant](docs/screenshots/dashboard-healthy.png)

</div>

## The problem

Most micro-merchants in Africa — tuckshops, salons, market stalls, agro-dealers — have **no formal credit history**. Banks
can't score them, so they are either refused or pushed to expensive informal lenders. Yet these businesses generate rich
financial data every day: **point-of-sale records and mobile-money transactions**.

This project turns that data into a lending decision a loan officer can trust *and* a merchant can understand:

- a **credit score (300–850)** with plain-language reasons,
- a **loan offer sized to be safe**, never more than 30% of a typical month's surplus and still payable in the worst month,
- **fraud and anomaly flags** for manipulated statements (round-tripping, window dressing, structuring…), each with evidence.

> Independent concept project for African SMEs. All data is synthetic. Not financial advice.

## Features

| | |
|---|---|
| 📥 **Flexible ingestion** | CSV or JSON from mobile-money statements or sales logs. Recognises common column names (`date`/`time`, `type`=credit/debit, signed amounts, `customer`/`msisdn`…). |
| 📊 **Cash-flow features** | Avg monthly inflow, volatility, growth trend, seasonality, in/out ratio, trading days, customer concentration, loss-making months. |
| 🧮 **Transparent scorecard** | Additive logistic scorecard: every point is attributable to one factor, monotonic by construction (tested). |
| 🗣️ **Reason codes** | Top drivers up and down (`CF01`–`CF09`) in plain English, plus a points-by-factor chart. |
| 💰 **Safe loan sizing** | Instalment ≤ 30% of median net cash flow, worst-month stress test, exposure limit, risk-based tenor & price. |
| 🚩 **Fraud detection** | Six explainable rules + an Isolation Forest over daily behaviour; high risk turns an offer into a manual referral. |
| ✍️ **Merchant narrative** | Deterministic "explain it simply" text that works offline; optionally rewritten by an LLM if `OPENAI_API_KEY` is set. |
| 🧪 **Synthetic data generator** | Seeded, realistic merchant archetypes: healthy, seasonal, risky and fraudulent. |
| 🖥️ **Dashboard** | Next.js + Tailwind + Recharts: score gauge, loan card, cash-flow chart, reason codes, fraud evidence, CSV upload. |

## Screenshots

| Seasonal agro-dealer (band B, approved) | Risky vegetable stall (band E, declined) |
|---|---|
| ![Seasonal merchant](docs/screenshots/seasonal-merchant.png) | ![Risky merchant declined](docs/screenshots/risky-merchant-declined.png) |

| Fraud flags with evidence | Upload your own CSV |
|---|---|
| ![Fraud flags](docs/screenshots/fraud-flags.png) | ![CSV upload](docs/screenshots/csv-upload.png) |

Screenshots were captured from the running app with Playwright ([`scripts/capture_screenshots.py`](scripts/capture_screenshots.py)).

### What the sample merchants get

Real output of the API for the bundled synthetic merchants:

| Merchant | Profile | Score | Decision | Offer | Fraud risk |
|---|---|---|---|---|---|
| Tendai's Corner Grocery (Harare) | healthy | **770** (A) | approve | $3,270 · 12 mo · $319/mo | low |
| Amina Beauty Studio (Nairobi) | healthy | **759** (A) | approve | $4,790 · 12 mo · $467/mo | low |
| Chipo Agro-Inputs (Mutare) | seasonal | **706** (B) | approve | $2,900 · 9 mo · $372/mo | low |
| Joseph Fresh Vegetables (Lusaka) | risky | **393** (E) | decline | — | low |
| QuickCash Phone Accessories (Kampala) | fraudulent | **787** (A) | **refer** | $3,100 indicative, withheld | **high** (6 rules fired) |

The last row is the point of the fraud layer: inflated, circular inflows make the fraudulent merchant *look* like the
best borrower, and only the fraud checks stop an automated offer.

## Architecture

```mermaid
flowchart LR
    subgraph Web["web/ · Next.js 16 (App Router, TS, Tailwind, Recharts)"]
        UI[Dashboard<br/>pick sample · upload CSV/JSON]
    end

    subgraph API["api/ · FastAPI + pydantic v2"]
        IN[ingest.py<br/>normalise columns] --> FE[features.py<br/>cash-flow features]
        FE --> SC[scoring.py<br/>logistic scorecard<br/>+ reason codes]
        IN --> FR[fraud.py<br/>6 rules + IsolationForest]
        SC --> LO[loan.py<br/>affordability cap<br/>+ stress test]
        FR --> LO
        SC & LO & FR --> NA[narrative.py<br/>template / optional LLM]
    end

    DATA[(data/samples<br/>synthetic CSVs)] --> IN
    GEN[synth.py<br/>seeded generator] --> DATA
    UI -- "GET /api/samples/{id}/assessment<br/>POST /api/assess/upload" --> API
    NA -. "only if OPENAI_API_KEY" .-> LLM[(LLM API)]
```

## How scoring works

1. **Features** are computed per calendar month from the transactions (see table in [docs/SCORING.md](docs/SCORING.md)).
2. Each of nine factors is transformed to a bounded value and compared with a *typical acceptable merchant*:
   `points = 40 × weight × (value − reference)`.
3. **Score = 600 + Σ points**, clamped to 300–850. A merchant exactly at every reference scores 600 (≈ 8% probability of default).
   Because the model is additive, the reason codes are exact rather than approximations.
4. Weight signs follow credit logic, so the score is **monotonic** in every feature — verified by a test that sweeps each feature.
5. The **band** (A–E) sets tenor and price; the **loan** is the largest amount whose instalment stays within 30% of the median
   monthly surplus, ≤ 80% of the worst month's surplus, and ≤ 1.5× average monthly sales.
6. **Fraud** risk *high* converts any offer into a manual referral. Rules and thresholds: [docs/FRAUD_RULES.md](docs/FRAUD_RULES.md).

Why expert weights and not a trained black box? There is no public repayment data for informal merchants, and a model
trained on synthetic labels would just learn the generator. The scorecard structure is ready to be re-fitted with a
sign-constrained logistic regression once real outcomes exist.

## Quickstart

### Option A — Docker

```bash
docker compose up --build
# web → http://localhost:3000   api docs → http://localhost:8000/docs
# ports busy? API_PORT=8100 WEB_PORT=3100 docker compose up --build
```

### Option B — Local (Python 3.12 + Node 22)

```bash
# API
cd api
python -m venv .venv
source .venv/bin/activate          # Windows (Git Bash): source .venv/Scripts/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000

# Web (second terminal)
cd web
npm install
npm run dev                        # http://localhost:3000
```

Configuration lives in [`.env.example`](.env.example). Everything works **offline with no API keys**; set
`OPENAI_API_KEY` only if you want the LLM-written merchant explanation. If the API runs elsewhere, set
`NEXT_PUBLIC_API_URL` before building the web app.

A `Makefile` wraps the common commands: `make setup`, `make api`, `make web`, `make test`, `make lint`, `make samples`.

### Tests & checks

```bash
cd api && pytest                    # 92 tests: ingestion, features, monotonicity, loan caps, every fraud rule, API
cd api && ruff check . && ruff format --check .
cd web && npm run lint && npm run build
```

### Regenerate the synthetic data

```bash
python api/scripts/generate_samples.py            # deterministic, identical to the committed files
python api/scripts/generate_samples.py --seed 7   # a different random draw
```

## API

Interactive docs at `http://localhost:8000/docs` (OpenAPI generated from the pydantic models).

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness + whether the LLM narrative is enabled |
| GET | `/api/samples` | List the synthetic sample merchants |
| GET | `/api/samples/{id}/assessment` | Full assessment of a sample merchant |
| POST | `/api/assess` | Assess a JSON list of transactions |
| POST | `/api/assess/upload` | Assess an uploaded CSV / JSON file (multipart) |

```bash
curl http://localhost:8000/health
# {"status":"ok","version":"0.1.0","llm_enabled":false}

curl http://localhost:8000/api/samples/quickcash-electronics/assessment
# {"score": {"score": 787, "band": "A", "probability_of_default": 0.0008, ...},
#  "loan":  {"decision": "refer", "amount": 3100.0, "tenor_months": 12, "instalment": 302.21,
#            "notes": ["Offer withheld pending manual review of the fraud flags below."]},
#  "fraud": {"risk_level": "high", "flags": [{"rule": "round_tripping", "severity": "high", ...}, ...]}, ...}

curl -F file=@data/samples/amina-salon.csv -F merchant_name="Amina Beauty Studio" -F currency=KES \
     http://localhost:8000/api/assess/upload

curl -X POST http://localhost:8000/api/assess -H "Content-Type: application/json" -d '{
  "merchant_name": "Demo Shop",
  "transactions": [
    {"timestamp": "2026-01-03T10:15:00", "amount": 12.5, "direction": "in",  "counterparty": "CUST-001"},
    {"timestamp": "2026-01-04T09:00:00", "amount": 80,   "direction": "out", "counterparty": "SUP-01"}
  ]
}'   # needs at least 10 transactions
```

### Input format

Minimum columns: a **date/timestamp** and an **amount**. Optional: `direction` (`in`/`out`, `credit`/`debit`, or use signed
amounts), `counterparty`, `channel`, `description`.

```csv
timestamp,amount,direction,counterparty,channel,description
2026-03-01 09:14:02,4.20,in,CUST-4821-007,mobile_money,Customer payment
2026-03-01 15:40:00,212.50,out,SUP-311,mobile_money,Stock purchase
```

## Project structure

```
cashflow-credit-assistant/
├── api/                  FastAPI service
│   ├── app/              ingest · features · scoring · loan · fraud · narrative · synth · main
│   ├── scripts/          generate_samples.py
│   └── tests/            pytest suite (92 tests)
├── web/                  Next.js dashboard (App Router, TypeScript, Tailwind, Recharts)
├── data/samples/         synthetic merchant CSVs + index.json
├── docs/                 SCORING.md · FRAUD_RULES.md · screenshots/
├── scripts/              capture_screenshots.py (Playwright)
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Roadmap

- [ ] Re-fit scorecard weights with sign-constrained logistic regression on real (consented) repayment outcomes
- [ ] Fairness checks across business type, region and gender of owner
- [ ] Parsers for real statement exports (PDF/CSV) from common mobile-money and POS providers
- [ ] Multi-currency normalisation and inflation adjustment
- [ ] Repayment simulation over the offered tenor using the merchant's own cash-flow distribution
- [ ] Loan-officer workflow: notes, overrides and an audit trail
- [ ] Merchant-facing narrative in local languages (Shona, Swahili, Ndebele, …)

## Disclaimer

This is an **independent portfolio/concept project**. It is **not financial advice** and not a production credit model.
All merchants, names, phone-style identifiers and transactions are **synthetic** and generated by `api/app/synth.py`; any
resemblance to real businesses is coincidental. Weights and thresholds are illustrative and would need validation on real
data, regulatory review and fairness testing before any real-world use.

## Author

**Liberty Murape** — developer interested in practical, explainable ML for financial inclusion in Africa.

- GitHub: [@LibertyMrape](https://github.com/LibertyMrape)

If this project is useful or interesting, a ⭐ is appreciated. Issues and suggestions are welcome.

## License

[MIT](LICENSE) © 2026 Liberty Murape
