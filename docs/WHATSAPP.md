# WhatsApp assistant

Merchants use WhatsApp to check their score, see their offer, follow their application, read their repayment
schedule, send a new statement and ask for a call-back. Loan officers see the same conversation inside the
console, and officer decisions are sent back to the merchant automatically.

The bot runs in three modes, chosen with `WHATSAPP_PROVIDER`:

| Mode | What it does | Needs |
|---|---|---|
| `simulator` (default) | Full bot logic, database and audit trail. **Never sends a real message.** Use the console's WhatsApp page. | Nothing |
| `meta` | WhatsApp Cloud API. Start with Meta's **free test number**, move to a dedicated business number later. | A Meta developer account |
| `twilio` | Twilio's WhatsApp sandbox or a Twilio sender. | A Twilio account |

## What a merchant can do

| Message | Reply |
|---|---|
| `Hi` | Welcome and a consent request. Nothing is processed until they reply **YES**. |
| `YES` / `NO` (also `HONGU`, `KWETE`) | Records or refuses consent, with a timestamp. |
| `1` | Credit score, band and the main reasons for and against. |
| `2` | Current offer (amount, tenor, instalment) or tips to improve. |
| `3` | Application status with the reference. |
| `4` | Repayment schedule once a loan is approved. |
| `5` + attach a CSV/JSON statement | Scores it and opens a new application for an officer. |
| `6` | Flags the application for an officer call-back. |
| `DEMO` | Links a sample merchant so the flow can be shown without real data. |
| `HELP` | The menu. |
| `STOP` | Opts out. No more messages are sent, and it is recorded in the audit trail. |

When an officer approves, declines, refers or disburses, the merchant gets a message if they opted in. WhatsApp only allows
free-form messages within **24 hours** of the merchant's last message. Outside that window the API uses the approved
template named in `WHATSAPP_DECISION_TEMPLATE`, or records in the audit trail that no message was sent.

## Security and privacy

- Every inbound webhook is checked against the provider's signature (`X-Hub-Signature-256` for Meta, `X-Twilio-Signature`
  for Twilio) before anything is read. Unsigned or wrongly signed calls are rejected.
- Messages are de-duplicated by provider message id, so retries never double-process.
- Statements are limited to 5 MB and to CSV, JSON or TXT. Media is only downloaded from the provider's own hosts.
- Tokens and secrets come from environment variables only. They are never logged or returned by the API.
- Phone numbers are masked in lists and only shown in full on the application itself.

## Set up the Meta test number (free)

Use a **separate number**. Do not register a number that is already in use on WhatsApp or WhatsApp Business:
registering it with the Cloud API removes it from the WhatsApp app on that phone.

1. Create a Meta developer account at developers.facebook.com and create an app of type **Business** with the
   **WhatsApp** product added.
2. In **WhatsApp > API Setup**, Meta gives you a free **test phone number** and a temporary access token. Note the
   **Phone number ID**.
3. Add up to five recipient numbers that may receive test messages (for example a spare SIM). Each one confirms with a
   code from Meta.
4. Set the API environment:
   ```env
   WHATSAPP_PROVIDER=meta
   WHATSAPP_TOKEN=<access token>
   WHATSAPP_PHONE_NUMBER_ID=<phone number id>
   WHATSAPP_APP_SECRET=<App settings > Basic > App secret>
   WHATSAPP_VERIFY_TOKEN=<any long random string you choose>
   PUBLIC_BASE_URL=https://<your-api-host>
   ```
5. In **WhatsApp > Configuration**, set the webhook to `https://<your-api-host>/webhooks/whatsapp/meta`, enter the same
   verify token, and subscribe to the **messages** field.
6. Send `Hi` from one of the recipient numbers to the test number. The conversation appears on the console's WhatsApp
   page.
7. Optional: create a message template for decisions (two body parameters: reference and status), get it approved, and
   set `WHATSAPP_DECISION_TEMPLATE` to its name.

The temporary token expires after 24 hours. For a lasting setup, create a **system user** token in Meta Business
Settings. A real business number needs Meta business verification and a number that is not on WhatsApp today.

## Twilio alternative

1. In the Twilio console, open **Messaging > Try it out > WhatsApp sandbox** and join the sandbox from a phone.
2. Set `WHATSAPP_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_WHATSAPP_FROM=whatsapp:+14155238886`
   (the sandbox number), plus `PUBLIC_BASE_URL`.
3. Set the sandbox's **When a message comes in** URL to `https://<your-api-host>/webhooks/whatsapp/twilio`.

## Local testing with a public URL

Webhooks need a public https address. For local work, run the API and expose it with a tunnel such as
`cloudflared tunnel --url http://localhost:8000`, then use that address as `PUBLIC_BASE_URL` and in the webhook settings.

## Hosting note

The demo stores data in SQLite. On serverless hosts the file lives in a temporary folder and resets between cold starts,
which is fine for a demo. For real use, run the API on a host with a persistent disk (the Docker setup mounts a volume)
or move storage to a managed Postgres database.
