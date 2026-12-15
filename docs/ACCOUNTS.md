# Accounts, profiles and permissions: API contract

Shared contract between the FastAPI service (`api/`) and the Next.js console (`web/`).
All bodies are JSON. Errors are `{"detail": "<plain sentence>"}`. Times are ISO-8601 UTC strings.

## Authentication

- The console never stores tokens in JavaScript. Next.js route `POST /api/session` calls the API login,
  then sets an httpOnly, `Secure` (in production), `SameSite=Lax` cookie `cca_session` holding the token.
  `DELETE /api/session` logs out and clears the cookie. The BFF proxy (`/api/backend/...`) reads the cookie and
  sends `Authorization: Bearer <token>` to the API.
- The existing service key (`x-api-key`, from `OFFICER_API_KEYS`) keeps working for scripts and server-to-server
  calls; with a service key the actor is taken from `x-officer` and treated as role `admin`.
- Sessions: random 32-byte token, only its SHA-256 is stored, expiry 12 hours (`SESSION_TTL_HOURS`), sliding
  `last_seen_at`. Logout and password change revoke sessions.
- Serverless hosting (Vercel): set `SESSION_SECRET` to a long random value. Tokens then also carry an
  HMAC-SHA256-signed email and expiry, so an instance whose `/tmp` database never saw the login still accepts
  them. Such an instance can't see a revocation made elsewhere, so the token stays valid there until it expires.
- Passwords: `hashlib.scrypt` (n=2**14, r=8, p=1, 16-byte salt), constant-time compare, min length 10.
- Login is rate limited per IP and per email (5 per minute), same error for unknown email and wrong password.

### Endpoints

| Method | Path | Who | Body → Response |
|---|---|---|---|
| POST | `/api/auth/login` | public | `{email, password}` → `{token, expires_at, user}` (401 `"Email or password is incorrect."`) |
| POST | `/api/auth/logout` | signed in | → 204 |
| GET | `/api/auth/me` | signed in | → `User` |
| PATCH | `/api/me` | signed in | `{name?, title?, phone?, branch?}` → `User` |
| POST | `/api/me/password` | signed in | `{current_password, new_password}` → 204 (other sessions revoked) |
| GET | `/api/users` | admin | → `User[]` |
| POST | `/api/users` | admin | `{email, name, role, password, title?, phone?, branch?, approval_limit?}` → `User` (409 if email taken) |
| PATCH | `/api/users/{id}` | admin | `{name?, role?, title?, phone?, branch?, approval_limit?, active?}` → `User` (an admin cannot demote or deactivate themself) |
| GET | `/api/merchants?q=` | signed in | → `MerchantSummary[]` |
| GET | `/api/merchants/{id}` | signed in | → `MerchantProfile` |
| GET | `/api/settings` | signed in | → `OrgSettings` |
| PATCH | `/api/settings` | admin | partial `OrgSettings` → `OrgSettings` |

`/health`, `/api/samples*`, `/api/auth/login`, `/api/assess*` (stateless scoring) and the WhatsApp webhooks stay public.
Everything else under `/api/` needs a session or a service key (401 `"Please sign in."`).

### Types

```ts
type Role = "admin" | "officer" | "viewer";
interface User {
  id: number; email: string; name: string; initials: string; role: Role;
  title: string | null; phone: string | null; branch: string | null;
  approval_limit: number | null;          // USD; null = no limit (admins)
  active: boolean; created_at: string; last_login_at: string | null;
}
interface MerchantSummary {
  id: string;                              // stable slug of the normalised merchant name
  name: string; phone: string | null; sector: string | null; location: string | null;
  applications: number; latest_status: AppStatus; latest_score: number | null; latest_band: string | null;
  total_approved: number; total_disbursed: number; currency: string;
  whatsapp_consent: boolean; last_activity_at: string;
}
interface MerchantProfile extends MerchantSummary {
  application_list: ApplicationSummary[];   // newest first
  whatsapp: { phone: string; consent: boolean; opted_out: boolean; last_message_at: string | null } | null;
  timeline: AuditEvent[];                   // newest first, max 50, across all their applications
}
interface OrgSettings {
  organisation_name: string; currency: string; default_tenor_months: number;
  officer_approval_limit: number;           // default for new officers
  whatsapp_provider: string;                // read only
}
```

`ApplicationSummary`, `AppStatus` and `AuditEvent` are the existing types. `AuditEvent` gains
`actor_role: Role | null`, and its `actor` is the signed-in user's name.

## Permissions

| Action | viewer | officer | admin |
|---|---|---|---|
| See portfolio, applications, merchants, audit | yes | yes | yes |
| Create assessments (sample, upload) | no | yes | yes |
| Refer, decline, withdraw, call-back done | no | yes | yes |
| Approve or disburse | no | up to their `approval_limit` | any amount |
| WhatsApp simulator send and reset | no | yes | yes |
| Manage users and settings | no | no | yes |

Refusals are 403 with a sentence the console can show, e.g.
`"This approval is above your limit of USD 5,000. An admin needs to approve it."`
`GET /api/applications/{id}` adds `permissions: {can_decide: boolean, actions: DecisionAction[], reason: string | null}`
for the current user, so the console can hide or disable buttons without re-implementing the rules.

## Demo accounts

When `SEED_DEMO_DATA=true` (default) three accounts are created once:

| Email | Password | Role | Limit |
|---|---|---|---|
| `admin@cashflow.demo` | `DemoAdmin#2026` | admin | none |
| `officer@cashflow.demo` | `DemoOfficer#2026` | officer | 5,000 |
| `viewer@cashflow.demo` | `DemoViewer#2026` | viewer | none |

The login page offers one-click "Try as admin / officer / viewer" buttons in demo mode (`GET /health` reports
`demo_accounts: true` when they exist). Real deployments set `SEED_DEMO_DATA=false` and create the first admin
with `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`.
