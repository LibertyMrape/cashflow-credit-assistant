import type { NextRequest } from "next/server";

/**
 * Backend-for-frontend proxy. The browser only ever talks to this route; it forwards the
 * call to the FastAPI service and adds server-side secrets (the officer API key and, for
 * protected preview deployments, the Vercel protection bypass). Only the API's own public
 * paths are allowed through.
 */

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const ALLOWED_ROOTS = new Set(["api", "health"]);
const FORWARD_REQUEST_HEADERS = ["content-type", "accept", "x-request-id"];
const FORWARD_RESPONSE_HEADERS = ["content-type", "retry-after", "x-request-id", "cache-control"];
const MAX_BODY = 11 * 1024 * 1024;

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
    upstream = await fetch(target, { method: request.method, headers, body, cache: "no-store", redirect: "manual" });
  } catch {
    return Response.json({ detail: "The credit service is not reachable right now." }, { status: 502 });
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
