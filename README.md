<div align="center">

# Cash-Flow Credit Assistant

**A loan officer console and WhatsApp assistant for African small-business lending: explainable credit scores, safe loan offers, fraud checks and a full audit trail, built from the sales and mobile-money records merchants already have.**

[![CI](https://github.com/LibertyMrape/cashflow-credit-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/LibertyMrape/cashflow-credit-assistant/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Tests](https://img.shields.io/badge/tests-194%20passing-brightgreen)](api/tests)

**[▶ Try the live demo](https://cashflow-credit-assistant.vercel.app)** · [API docs](https://cashflow-credit-api.vercel.app/docs)

![Loan officer console: portfolio overview](docs/screenshots/console-overview.png)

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

**For loan officers (web console)**

| | |
|---|---|
| 📈 **Portfolio overview** | Applications, approval rate, approved and disbursed volume, pipeline by status, risk mix and a "needs attention" queue. |
| 🗂️ **Applications** | Every application from the web and WhatsApp, with status filters, search and CSV export (formula-safe). |
| ⚖️ **Decisions with guard rails** | Approve, decline, refer, disburse or withdraw. Going beyond the model needs a written reason and is flagged as an override; the 1.5× sales exposure limit cannot be overridden. |
| 🔍 **What-if simulator** | Try another amount or tenor and see each affordability check pass or fail before deciding. |
| 📅 **Repayment schedule** | Month-by-month amortisation for the approved terms. |
| 📉 **Repayment outcomes** | Mark disbursed loans paying on time, late, defaulted (with a note) or repaid. The overview shows portfolio at risk; `/api/outcomes.csv` exports score, features and outcome per loan, without names or phones, for re-fitting the scorecard. |
| 🧾 **Audit trail** | Every action, who took it, when and why, including WhatsApp consent and notifications. Printable report. |
| 🌗 **Mature UI** | Design tokens, light and dark themes, keyboard and screen-reader friendly, responsive down to phones. |

**For merchants (WhatsApp)**

| | |
|---|---|
| 💬 **Self-service** | Score, offer, status, repayment schedule, apply with a statement, request an officer call-back. |
| ✅ **Consent first** | Nothing is processed before the merchant replies YES; STOP opts out at any time. |
| 🔔 **Decision alerts** | Officer decisions reach the merchant automatically, within WhatsApp's 24-hour rules. |
| 🧪 **Simulator** | The whole bot runs inside the console without a WhatsApp account and never sends real messages. Meta Cloud API and Twilio are drop-in. |

**Scoring engine (API)**

| | |
|---|---|
| 📥 **Flexible ingestion** | PDF, Excel, Word, CSV or JSON from bank and mobile-money statements or sales logs. Recognises common column names (`date`/`time`, `type`=credit/debit, signed amounts, `customer`/`msisdn`…). |
| 🧮 **Transparent scorecard** | Additive logistic scorecard over nine cash-flow factors: every point is attributable, monotonic by construction (tested). |
| 💰 **Safe loan sizing** | Instalment ≤ 30% of median net cash flow, worst-month stress test, exposure limit, risk-based tenor and price. |
| 🚩 **Fraud detection** | Six explainable rules on the transactions, two on the statement file (running balances that don't add up, PDFs saved by an editor), plus an Isolation Forest over daily behaviour; high risk turns an offer into a manual referral. |
| ✍️ **Merchant narrative** | Plain-language explanation that works offline; optionally rewritten by an LLM if `OPENAI_API_KEY` is set. |
| 🔐 **Security** | Optional officer API keys, rate limits, signed webhooks, security headers, request ids, no PII in logs. |

## Screenshots

| Application review | Fraud referral |
|---|---|
| ![Application detail](docs/screenshots/application-detail.png) | ![Fraud referral](docs/screenshots/application-fraud-referral.png) |

| WhatsApp assistant (simulator) | Decision with written reason |
|---|---|
| ![WhatsApp assistant](docs/screenshots/whatsapp-assistant.png) | ![Decision dialog](docs/screenshots/decision-dialog.png) |

| Applications | New assessment |
|---|---|
| ![Applications](docs/screenshots/console-applications.png) | ![New assessment](docs/screenshots/new-assessment.png) |

| Activity log | Dark theme |
|---|---|
| ![Activity log](docs/screenshots/activity-log.png) | ![Dark theme](docs/screenshots/console-dark.png) |

| Phone: overview | Phone: WhatsApp chat |
|---|---|
| <img src="docs/screenshots/mobile.png" alt="Phone layout" width="320"> | <img src="docs/screenshots/mobile-whatsapp.png" alt="WhatsApp chat on a phone" width="320"> |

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
    subgraph Web["web/ · Next.js 16 console"]
        UI[Overview · Applications · Detail<br/>New assessment · WhatsApp]
        BFF[/api/backend proxy<br/>adds officer key server-side/]
        UI --> BFF
    end

    subgraph API["api/ · FastAPI + pydantic v2"]
        SEC[security.py<br/>API keys · rate limits · headers] --> APPS
        APPS[applications.py<br/>workflow · overrides · audit<br/>schedule · what-if] --> ENGINE
        subgraph ENGINE[Scoring engine]
            IN[ingest] --> FE[features] --> SC[scorecard + reasons]
            IN --> FR[fraud rules + IsolationForest]
            SC & FR --> LO[loan sizing + stress test] --> NA[narrative]
        end
        BOT[whatsapp/bot.py<br/>consent · menu · statements<br/>decision alerts] --> APPS
        APPS --> DB[(SQLite<br/>applications · audit<br/>sessions · messages)]
        BOT --> DB
    end

    BFF --> SEC
    WA((Merchant on<br/>WhatsApp)) -- signed webhook --> PROV[providers.py<br/>simulator · Meta · Twilio] --> BOT
    BOT -- replies, alerts --> PROV
    NA -. "only if OPENAI_API_KEY" .-> LLM[(LLM API)]
```

The browser never calls the API directly: the console's own server forwards requests and adds the officer key, so
secrets stay on the server.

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
uvicorn app.main:app --reload --port 8100

# Web (second terminal)
cd web
npm install
npm run dev                        # http://localhost:3000
```

Configuration lives in [`.env.example`](.env.example). Data is kept in SQLite by default; set `DATABASE_URL` to a
Postgres connection string for any hosted deployment (on Vercel each instance has its own throwaway SQLite file, so
without it applications do not persist). [docs/DEPLOY.md](docs/DEPLOY.md) has the pilot checklist. Everything works **offline with no API keys**: the console opens
with five demo applications and the WhatsApp bot runs in simulator mode. Set `OPENAI_API_KEY` only if you want the
LLM-written merchant explanation. If the API runs elsewhere, set `API_URL` for the web server. The console keeps the sign-in in an http-only
`cca_session` cookie that is Secure outside development (`SESSION_COOKIE_SECURE=false` allows plain-HTTP intranet installs).

Everyone signs in. With `SEED_DEMO_DATA=true` (the default) three demo accounts are created once:

| Email | Password | Role | Approval limit |
|---|---|---|---|
| `admin@cashflow.demo` | `DemoAdmin#2026` | admin | none |
| `officer@cashflow.demo` | `DemoOfficer#2026` | officer | USD 5,000 |
| `viewer@cashflow.demo` | `DemoViewer#2026` | viewer | none |

Viewers can see everything but change nothing; officers open applications, refer, decline, withdraw and approve or
disburse up to their limit; admins approve any amount and manage users and settings. For a real deployment set
`SEED_DEMO_DATA=false` and create the first admin with `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`.
Scripts can still use a service key from `OFFICER_API_KEYS` (acting as admin). The full contract is in
[docs/ACCOUNTS.md](docs/ACCOUNTS.md). To connect real WhatsApp, follow [docs/WHATSAPP.md](docs/WHATSAPP.md).

On Windows, `powershell -ExecutionPolicy Bypass -File scripts\dev.ps1` sets everything up and opens the API and the console in two windows (add `-ApiPort 8200 -WebPort 3200` if those ports are taken).

A `Makefile` wraps the common commands: `make setup`, `make api`, `make web`, `make test`, `make lint`, `make samples`.

### Tests & checks

```bash
cd api && pytest                    # 194 tests (add CCA_TEST_DATABASE_URL=postgresql://... to run them on Postgres too): engine, fraud rules, officer workflow, accounts and permissions, WhatsApp
cd api && ruff check . && ruff format --check .
cd web && npm run lint && npm run build
```

### Regenerate the synthetic data

```bash
python api/scripts/generate_samples.py            # deterministic, identical to the committed files
python api/scripts/generate_samples.py --seed 7   # a different random draw
```

## API

Interactive docs at `http://127.0.0.1:8100/docs` (or `:8000` under Docker) (OpenAPI generated from the pydantic models).

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness, database, auth mode, WhatsApp provider and `demo_accounts` |
| POST | `/api/auth/login` · `/api/auth/logout` | Sign in (returns a session token) and out |
| GET, PATCH | `/api/auth/me` · `/api/me` | Your profile; `POST /api/me/password` changes your password |
| GET, POST, PATCH | `/api/users` · `/api/users/{id}` | User management (admin) |
| GET | `/api/merchants` · `/api/merchants/{id}` | Merchant profiles derived from their applications |
| GET, PATCH | `/api/settings` | Organisation settings (admin to change) |
| GET | `/api/samples` | List the synthetic sample merchants |
| GET | `/api/samples/{id}/assessment` | Full assessment of a sample merchant |
| POST | `/api/assess` | Assess a JSON list of transactions |
| POST | `/api/assess/upload` | Assess an uploaded CSV / JSON file (multipart) |
| GET | `/api/portfolio/summary` | Portfolio KPIs, pipeline and risk mix |
| GET, POST | `/api/applications` | List (filter by `status`, search `q`) or open one from a sample |
| POST | `/api/applications/upload` | Open an application from a statement (consent required) |
| GET | `/api/applications/{id}` | Application with its full assessment and allowed actions |
| POST | `/api/applications/{id}/decision` | Approve, decline, refer, disburse or withdraw |
| POST | `/api/applications/{id}/simulate` | What-if on amount and tenor |
| GET | `/api/applications/{id}/schedule` · `/audit` · `/conversation` | Repayment schedule, audit trail, WhatsApp thread |
| POST | `/api/applications/{id}/callback/done` | Close a merchant call-back request |
| GET | `/api/whatsapp/status` · `/conversations` | Provider setup and conversations |
| POST | `/api/whatsapp/simulate` | Talk to the bot as a merchant, no real message sent |
| GET, POST | `/webhooks/whatsapp/meta` | Meta Cloud API verification and signed inbound messages |
| POST | `/webhooks/whatsapp/twilio` | Twilio signed inbound messages |

Everything under `/api/` except samples, `/api/assess*` and login needs `Authorization: Bearer <token>` from
`/api/auth/login`, or a service key: `X-API-Key` (from `OFFICER_API_KEYS`) plus `X-Officer` for the audit-trail name.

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

Upload the statement the bank, wallet or till already gives you: **PDF, Excel (.xlsx), Word (.docx), CSV** or JSON, up to
10 MB, in the console or as a WhatsApp document. The file type is read from the file itself, so a missing or wrong
extension is fine.

The importer finds the transaction table on its own: title rows, page headers repeated across a PDF, closing-balance
lines and several sheets or tables are skipped or joined. It needs a **date** and either an **amount** or separate
**money-in and money-out** columns (`Debit`/`Credit`, `Paid in`/`Paid out`, `Withdrawals`/`Deposits`). Optional:
`direction` (`in`/`out`, `credit`/`debit`, or use signed amounts), `counterparty`, `channel`, `description`.
Amounts like `1,250.50`, `$4.20`, `(212.50)` and `300.00 CR` are understood, and dates such as `13/03/2026` are read
day-first. Scanned PDFs (pictures of pages) and old `.xls`/`.doc` files are refused with a clear message.

```csv
timestamp,amount,direction,counterparty,channel,description
2026-03-01 09:14:02,4.20,in,CUST-4821-007,mobile_money,Customer payment
2026-03-01 15:40:00,212.50,out,SUP-311,mobile_money,Stock purchase
```

## Project structure

```
cashflow-credit-assistant/
├── api/                  FastAPI service
│   ├── app/              engine (ingest · features · scoring · loan · fraud · narrative · synth)
│   │                     console (applications · db · security · config · main)
│   │   └── whatsapp/     bot · providers (simulator, Meta, Twilio)
│   ├── scripts/          generate_samples.py
│   └── tests/            pytest suite (194 tests)
├── web/                  Next.js 16 officer console (App Router, TypeScript, Tailwind 4, Recharts)
├── data/samples/         synthetic merchant CSVs + index.json
├── docs/                 SCORING.md · FRAUD_RULES.md · WHATSAPP.md · screenshots/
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
- [x] Loan-officer workflow: decisions, overrides with reasons and an audit trail
- [x] WhatsApp assistant for merchants (simulator, Meta Cloud API, Twilio)
- [x] Repayment schedule and what-if simulation
- [ ] Officer sign-in with roles (maker and checker) instead of shared API keys
- [x] Postgres storage for multi-instance hosting (`DATABASE_URL`)
- [x] Repayment outcomes, portfolio at risk and an outcomes export for re-fitting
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
