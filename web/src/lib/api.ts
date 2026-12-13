import type {
  Application,
  ApplicationSummary,
  AuditEvent,
  DecisionAction,
  Health,
  PortfolioSummary,
  SampleSummary,
  Schedule,
  Simulation,
  WaMessage,
  WaSession,
  WhatsAppStatus,
} from "./types";

/**
 * All calls go through the console's own server route (/api/backend/...), which forwards
 * them to the FastAPI service and adds the officer API key on the server. The key never
 * reaches the browser.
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

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { cache: "no-store", ...init });
  } catch {
    throw new ApiError("Can't reach the credit service. Check your connection and try again.", 0);
  }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
      else if (Array.isArray(body?.detail)) detail = body.detail.map((d: { msg: string }) => d.msg).join("; ");
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(detail, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  health: () => call<Health>("/health"),
  samples: () => call<SampleSummary[]>("/api/samples"),
  portfolio: () => call<PortfolioSummary>("/api/portfolio/summary"),
  applications: (params: { status?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.q) qs.set("q", params.q);
    const s = qs.toString();
    return call<ApplicationSummary[]>(`/api/applications${s ? `?${s}` : ""}`);
  },
  application: (id: string) => call<Application>(`/api/applications/${encodeURIComponent(id)}`),
  createFromSample: (sample_id: string, phone?: string) =>
    call<Application>("/api/applications", json({ sample_id, phone: phone || null })),
  createFromUpload: (form: FormData) => call<Application>("/api/applications/upload", { method: "POST", body: form }),
  decide: (id: string, body: { action: DecisionAction; amount?: number; tenor_months?: number; reason?: string }) =>
    call<{ application: Application; whatsapp: Record<string, unknown> }>(
      `/api/applications/${encodeURIComponent(id)}/decision`,
      json(body),
    ),
  callbackDone: (id: string) =>
    call<Application>(`/api/applications/${encodeURIComponent(id)}/callback/done`, { method: "POST" }),
  audit: (id: string) => call<AuditEvent[]>(`/api/applications/${encodeURIComponent(id)}/audit`),
  schedule: (id: string) => call<Schedule>(`/api/applications/${encodeURIComponent(id)}/schedule`),
  simulate: (id: string, amount: number, tenor_months: number) =>
    call<Simulation>(`/api/applications/${encodeURIComponent(id)}/simulate`, json({ amount, tenor_months })),
  conversation: (id: string) => call<WaMessage[]>(`/api/applications/${encodeURIComponent(id)}/conversation`),
  waStatus: () => call<WhatsAppStatus>("/api/whatsapp/status"),
  waConversations: () => call<WaSession[]>("/api/whatsapp/conversations"),
  waConversation: (phone: string) =>
    call<{ session: WaSession | null; messages: WaMessage[] }>(`/api/whatsapp/conversations/${encodeURIComponent(phone)}`),
  waReset: (phone: string) => call<void>(`/api/whatsapp/conversations/${encodeURIComponent(phone)}`, { method: "DELETE" }),
  waSend: (form: FormData) => call<{ phone: string; replies: string[] }>("/api/whatsapp/simulate", { method: "POST", body: form }),
};
