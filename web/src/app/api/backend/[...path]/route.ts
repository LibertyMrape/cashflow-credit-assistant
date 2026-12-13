import type { NextRequest } from "next/server";

import { callApi, clearedSessionCookie, SESSION_COOKIE } from "@/lib/server/backend";

/**
 * Backend-for-frontend proxy. The browser only ever talks to this route; it forwards the call
 * to the FastAPI service with `Authorization: Bearer <session>` taken from the httpOnly
 * cookie. Only the API's own public roots are allowed through. When the API answers 401 the
 * session is over, so the cookie is cleared.
 */

const ALLOWED_ROOTS = new Set(["api", "health"]);
const FORWARD_REQUEST_HEADERS = ["content-type", "accept", "x-request-id"];
const FORWARD_RESPONSE_HEADERS = ["content-type", "content-disposition", "retry-after", "x-request-id"];
const MAX_BODY = 11 * 1024 * 1024;

async function proxy(request: NextRequest, ctx: RouteContext<"/api/backend/[...path]">): Promise<Response> {
  const { path } = await ctx.params;
  if (!path.length || !ALLOWED_ROOTS.has(path[0]) || path.some((p) => p === ".." || p === "." || p.includes("/"))) {
    return Response.json({ detail: "Not found" }, { status: 404 });
  }

  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) headers.set("x-forwarded-for", fwd);

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY) return Response.json({ detail: "Upload is too large." }, { status: 413 });
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const result = await callApi(`/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`, {
    method: request.method,
    headers,
    body,
    token,
  });
  if (!result.ok) return result.response;
  const upstream = result.response;

  const out = new Headers();
  for (const name of FORWARD_RESPONSE_HEADERS) {
    const v = upstream.headers.get(name);
    if (v) out.set(name, v);
  }
  out.set("cache-control", "no-store");
  const response = new Response(upstream.status === 204 ? null : upstream.body, { status: upstream.status, headers: out });
  if (upstream.status === 401 && token) {
    const c = clearedSessionCookie();
    response.headers.append(
      "set-cookie",
      `${c.name}=; Path=${c.path}; Max-Age=0; Expires=${c.expires.toUTCString()}; HttpOnly; SameSite=Lax${c.secure ? "; Secure" : ""}`,
    );
  }
  return response;
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
