# Deploying for a pilot lender

The live demo runs on Vercel as two projects: the API (`api/`, FastAPI) and the console (`web/`, Next.js).
Everything below is set in each project's **Settings > Environment Variables**, then redeployed.

## 1. Give the API a real database

Serverless instances each get their own empty SQLite file, so without Postgres applications, users and the audit trail
can disappear between requests.

1. Create a Postgres database. Any provider works (Neon and Supabase both have free tiers, and Neon can be added from
   the Vercel Marketplace, which fills in the variable for you).
2. On the **API** project set `DATABASE_URL` to the **pooled** connection string, e.g.
   `postgresql://user:password@host/dbname?sslmode=require`.
3. Redeploy and open `/health`: it should show `"database": "ok"` and `"database_engine": "postgres"`.

The schema is created on first start and upgraded in place; nothing needs running by hand.

## 2. Turn the demo into a lender's instance

| Variable | Demo | Pilot lender |
|---|---|---|
| `SEED_DEMO_DATA` | `true` | `false` |
| `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` | unset | the lender's first admin (10+ character password) |
| `SESSION_SECRET` | any long random string | a different long random string |
| `WHATSAPP_PROVIDER` | `simulator` | `simulator`, or `meta` on Meta's test number (see WHATSAPP.md) |

Use a separate Vercel project (and database) per pilot lender, so one lender never sees another's borrowers.

## 3. Before real borrower data

- Written consent from each borrower whose statement is uploaded (the console asks for it on every upload).
- Check the lender's data-protection obligations under Zimbabwe's Cyber and Data Protection Act before going live.
- Keep `OPENAI_API_KEY` unset unless the lender agrees to borrower summaries being sent to that provider.

## 4. After the pilot starts

Ask officers to record each disbursed loan's repayment status monthly. After 60 to 90 days, download
`/api/outcomes.csv` (signed in) to compare the score with real repayments and re-fit the weights (see SCORING.md).
