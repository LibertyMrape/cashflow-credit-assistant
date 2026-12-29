import type {
  ActivityEvent,
  Application,
  ApplicationSummary,
  AuditEvent,
  DecisionAction,
  Health,
  MerchantProfile,
  MerchantSummary,
  OrgSettings,
  PortfolioSummary,
  PortfolioTrends,
  RepaymentStatus,
  ProfileUpdate,
  SampleSummary,
  Schedule,
  Simulation,
  User,
  UserCreate,
  UserUpdate,
  WaMessage,
  WaSession,
  WhatsAppStatus,
} from "./types";

/**
 * All calls go through the console's own server routes. /api/backend/... forwards to the
 * FastAPI service with the session token from the httpOnly cookie; /api/session signs in
 * and out. No token or key ever reaches browser JavaScript.
 */
const BASE = "/api/backend";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Sends the browser to the sign-in page, keeping where the user was. */
export function redirectToLogin() {
  if (typeof window === "undefined") return;
  const { pathname, search } = window.location;
  if (pathname === "/login") return;
  const next = `${pathname}${search}`;
  // A full navigation on purpose: it drops every piece of client state from the ended session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login${next && next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`);
}

async function errorDetail(res: Response): Promise<string> {
  let detail = `${res.status} ${res.statusText}`.trim();
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") detail = body.detail;
    else if (Array.isArray(body?.detail)) detail = body.detail.map((d: { msg: string }) => d.msg).join("; ");
  } catch {
    /* non-JSON error body */
  }
  return detail;
}

async function request<T>(url: string, init: RequestInit | undefined, opts: { redirectOn401: boolean }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", credentials: "same-origin", ...init });
  } catch {
    throw new ApiError("Can't reach the credit service. Check your connection and try again.", 0);
  }
  if (!res.ok) {
    const detail = await errorDetail(res);
    if (res.status === 401 && opts.redirectOn401) redirectToLogin();
    throw new ApiError(detail, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

const call = <T>(path: string, init?: RequestInit) => request<T>(`${BASE}${path}`, init, { redirectOn401: true });

const send = (method: "POST" | "PATCH" | "DELETE", body?: unknown): RequestInit => ({
  method,
  headers: body === undefined ? undefined : { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const json = (body: unknown) => send("POST", body);

const enc = encodeURIComponent;

export const session = {
  /** Current user, or null when signed out. Never redirects. */
  current: async (): Promise<User | null> => {
    try {
      const r = await request<{ user: User }>("/api/session", undefined, { redirectOn401: false });
      return r.user;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  },
  signIn: (email: string, password: string) =>
    request<{ user: User }>("/api/session", json({ email, password }), { redirectOn401: false }),
  signOut: () => request<void>("/api/session", { method: "DELETE" }, { redirectOn401: false }),
};

export const api = {
  health: () => request<Health>(`${BASE}/health`, undefined, { redirectOn401: false }),
  samples: () => call<SampleSummary[]>("/api/samples"),
  portfolio: () => call<PortfolioSummary>("/api/portfolio/summary"),
  trends: (days: number) => call<PortfolioTrends>(`/api/portfolio/trends?days=${days}`),
  activity: (params: { limit?: number; action?: string; q?: string; since?: string } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    return call<ActivityEvent[]>(`/api/activity${qs.size ? `?${qs}` : ""}`);
  },
  applications: (params: { status?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.q) qs.set("q", params.q);
    const s = qs.toString();
    return call<ApplicationSummary[]>(`/api/applications${s ? `?${s}` : ""}`);
  },
  application: (id: string) => call<Application>(`/api/applications/${enc(id)}`),
  createFromSample: (sample_id: string, phone?: string) =>
    call<Application>("/api/applications", json({ sample_id, phone: phone || null })),
  createFromUpload: (form: FormData) => call<Application>("/api/applications/upload", { method: "POST", body: form }),
  decide: (id: string, body: { action: DecisionAction; amount?: number; tenor_months?: number; reason?: string }) =>
    call<{ application: Application; whatsapp: Record<string, unknown> }>(`/api/applications/${enc(id)}/decision`, json(body)),
  recordRepayment: (id: string, status: RepaymentStatus, note?: string) =>
    call<Application>(`/api/applications/${enc(id)}/repayment`, json({ status, note: note || null })),
  callbackDone: (id: string) => call<Application>(`/api/applications/${enc(id)}/callback/done`, { method: "POST" }),
  audit: (id: string) => call<AuditEvent[]>(`/api/applications/${enc(id)}/audit`),
  schedule: (id: string) => call<Schedule>(`/api/applications/${enc(id)}/schedule`),
  simulate: (id: string, amount: number, tenor_months: number) =>
    call<Simulation>(`/api/applications/${enc(id)}/simulate`, json({ amount, tenor_months })),
  conversation: (id: string) => call<WaMessage[]>(`/api/applications/${enc(id)}/conversation`),
  waStatus: () => call<WhatsAppStatus>("/api/whatsapp/status"),
  waConversations: () => call<WaSession[]>("/api/whatsapp/conversations"),
  waConversation: (phone: string) =>
    call<{ session: WaSession | null; messages: WaMessage[] }>(`/api/whatsapp/conversations/${enc(phone)}`),
  waReset: (phone: string) => call<void>(`/api/whatsapp/conversations/${enc(phone)}`, { method: "DELETE" }),
  waSend: (form: FormData) => call<{ phone: string; replies: string[] }>("/api/whatsapp/simulate", { method: "POST", body: form }),

  // Accounts and profiles (docs/ACCOUNTS.md)
  me: () => call<User>("/api/auth/me"),
  updateMe: (body: ProfileUpdate) => call<User>("/api/me", send("PATCH", body)),
  // A wrong current password must show as a form error, not end the session, so no redirect here.
  changePassword: (current_password: string, new_password: string) =>
    request<void>(`${BASE}/api/me/password`, json({ current_password, new_password }), { redirectOn401: false }),
  users: () => call<User[]>("/api/users"),
  createUser: (body: UserCreate) => call<User>("/api/users", json(body)),
  updateUser: (id: number, body: UserUpdate) => call<User>(`/api/users/${id}`, send("PATCH", body)),
  merchants: (q?: string) => call<MerchantSummary[]>(`/api/merchants${q ? `?q=${enc(q)}` : ""}`),
  merchant: (id: string) => call<MerchantProfile>(`/api/merchants/${enc(id)}`),
  settings: () => call<OrgSettings>("/api/settings"),
  updateSettings: (body: Partial<Omit<OrgSettings, "whatsapp_provider">>) => call<OrgSettings>("/api/settings", send("PATCH", body)),
};

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
