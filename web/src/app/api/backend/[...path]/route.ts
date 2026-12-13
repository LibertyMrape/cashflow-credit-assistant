import type { NextRequest } from "next/server";

/**
 * Backend-for-frontend proxy. The browser only ever talks to this route; it forwards the
 * call to the FastAPI service and adds server-side secrets (the officer API key and, for
 * protected preview deployments, the Vercel protection bypass). Only the API's own public
 * paths are allowed through.
 */

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8100").replace(/\/$/, "");
const ALLOWED_ROOTS = new Set(["api", "health"]);
const FORWARD_REQUEST_HEADERS = ["content-type", "accept", "x-request-id"];
const FORWARD_RESPONSE_HEADERS = ["content-type", "retry-after", "x-request-id", "cache-control"];
const MAX_BODY = 11 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const DEV = process.env.NODE_ENV !== "production";

/** In development, say exactly what is wrong; in production, keep internal addresses private. */
function unreachable(reason: string): Response {
  const detail = DEV
    ? `${reason} The console expects the API at ${API_URL}. Start it with "uvicorn app.main:app --reload --port 8100" in the api folder, or set API_URL.`
    : "The credit service is not reachable right now.";
  return Response.json({ detail }, { status: 502 });
}

async function proxy(request: NextRequest, ctx: RouteContext<"/api/backend/[...path]">): Promise<Response> {
  const { path } = await ctx.params;
  if (!path.length || !ALLOWED_ROOTS.has(path[0]) || path.some((p) => p === ".." || p === "." || p.includes("/"))) {
    return Response.json({ detail: "Not found" }, { status: 404 });
  }

  const target = `${API_URL}/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  if (process.env.API_KEY) headers.set("x-api-key", process.env.API_KEY);
  headers.set("x-officer", process.env.OFFICER_NAME ?? "Demo officer");
  if (process.env.API_PROTECTION_BYPASS) headers.set("x-vercel-protection-bypass", process.env.API_PROTECTION_BYPASS);
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) headers.set("x-forwarded-for", fwd);

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY) return Response.json({ detail: "Upload is too large." }, { status: 413 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    return unreachable(timedOut ? "The API did not answer in time." : "Nothing is answering at the API address.");
  }

  // Every API response is JSON (or empty). Anything else means a different program is on that port.
  const type = upstream.headers.get("content-type") ?? "";
  if (upstream.status !== 204 && !type.includes("application/json") && !type.includes("text/csv")) {
    return unreachable("A different program is answering at the API address.");
  }

  const out = new Headers();
  for (const name of FORWARD_RESPONSE_HEADERS) {
    const v = upstream.headers.get(name);
    if (v) out.set(name, v);
  }
  out.set("cache-control", "no-store");
  return new Response(upstream.status === 204 ? null : upstream.body, { status: upstream.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
export const DELETE = proxy;
