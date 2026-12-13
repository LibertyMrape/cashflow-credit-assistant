/**
 * Shared server-side access to the FastAPI service, used by the BFF proxy (/api/backend) and
 * the session route (/api/session). Runs only on the server: the API address, the Vercel
 * protection bypass and the session token never reach browser JavaScript.
 */

export const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8100").replace(/\/$/, "");
export const SESSION_COOKIE = "cca_session";
const DEV = process.env.NODE_ENV !== "production";
const TIMEOUT_MS = 30_000;

/** Secure cookies everywhere except development; SESSION_COOKIE_SECURE=false allows plain-HTTP intranet installs. */
export const COOKIE_SECURE = process.env.SESSION_COOKIE_SECURE ? process.env.SESSION_COOKIE_SECURE !== "false" : !DEV;

/** In development, say exactly what is wrong; in production, keep internal addresses private. */
export function unreachable(reason: string): Response {
  const detail = DEV
    ? `${reason} The console expects the API at ${API_URL}. Start it with "uvicorn app.main:app --reload --port 8100" in the api folder, or set API_URL.`
    : "The credit service is not reachable right now.";
  return Response.json({ detail }, { status: 502 });
}

/**
 * Headers every call to the API carries. With a session token the API acts as that user.
 * The service key (API_KEY) is deliberately not forwarded on browser traffic: the contract
 * treats a service key as an admin, so adding it would give every visitor admin rights.
 */
export function apiHeaders(token?: string | null, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (process.env.API_PROTECTION_BYPASS) headers.set("x-vercel-protection-bypass", process.env.API_PROTECTION_BYPASS);
  return headers;
}

export type ApiResult = { ok: true; response: Response } | { ok: false; response: Response };

/** Calls the API and turns network failures and foreign answers into a JSON 502. */
export async function callApi(path: string, init: RequestInit & { token?: string | null } = {}): Promise<ApiResult> {
  const { token, headers, ...rest } = init;
  let upstream: Response;
  try {
    upstream = await fetch(`${API_URL}${path}`, {
      ...rest,
      headers: apiHeaders(token, headers),
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    return { ok: false, response: unreachable(timedOut ? "The API did not answer in time." : "Nothing is answering at the API address.") };
  }
  // Every API response is JSON (or empty, or a CSV export). Anything else means a different program is on that port.
  const type = upstream.headers.get("content-type") ?? "";
  if (upstream.status !== 204 && !type.includes("application/json") && !type.includes("text/csv")) {
    return { ok: false, response: unreachable("A different program is answering at the API address.") };
  }
  return { ok: true, response: upstream };
}

/** Cookie attributes for the session cookie; maxAge in seconds. */
export function sessionCookie(token: string, maxAge: number) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: "lax" as const,
    path: "/",
    maxAge: Math.max(0, Math.floor(maxAge)),
  };
}

export function clearedSessionCookie() {
  return { ...sessionCookie("", 0), expires: new Date(0) };
}
