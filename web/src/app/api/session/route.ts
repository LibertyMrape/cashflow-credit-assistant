import { NextResponse, type NextRequest } from "next/server";

import { callApi, clearedSessionCookie, SESSION_COOKIE, sessionCookie } from "@/lib/server/backend";
import type { LoginResponse, User } from "@/lib/types";

/**
 * Session route. POST signs in through the API and keeps the token in an httpOnly cookie;
 * DELETE signs out; GET returns the signed-in user or 401. The token is never sent to the
 * browser's JavaScript.
 */

const SIGNED_OUT = { detail: "Please sign in." };
const MAX_SESSION_SECONDS = 60 * 60 * 24; // never trust an expiry further out than a day

function forwardedFor(request: NextRequest): HeadersInit | undefined {
  const fwd = request.headers.get("x-forwarded-for");
  return fwd ? { "x-forwarded-for": fwd } : undefined;
}

async function detailOf(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    /* empty or non-JSON body */
  }
  return fallback;
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json(SIGNED_OUT, { status: 401, headers: { "cache-control": "no-store" } });

  const result = await callApi("/api/auth/me", { token, headers: forwardedFor(request) });
  if (!result.ok) return result.response;
  const res = result.response;
  if (res.status === 401) {
    const out = NextResponse.json(SIGNED_OUT, { status: 401, headers: { "cache-control": "no-store" } });
    out.cookies.set(clearedSessionCookie());
    return out;
  }
  if (!res.ok) return NextResponse.json({ detail: await detailOf(res, "Could not load your account.") }, { status: res.status });
  const user = (await res.json()) as User;
  return NextResponse.json({ user }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: NextRequest) {
  let email: unknown;
  let password: unknown;
  try {
    ({ email, password } = await request.json());
  } catch {
    return NextResponse.json({ detail: "Enter your email and password." }, { status: 400 });
  }
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return NextResponse.json({ detail: "Enter your email and password." }, { status: 400 });
  }

  const result = await callApi("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", ...forwardedFor(request) },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (!result.ok) return result.response;
  const res = result.response;
  if (!res.ok) {
    const fallback = res.status === 429 ? "Too many sign-in attempts. Wait a minute and try again." : "Email or password is incorrect.";
    const headers = new Headers();
    const retry = res.headers.get("retry-after");
    if (retry) headers.set("retry-after", retry);
    return NextResponse.json({ detail: await detailOf(res, fallback) }, { status: res.status, headers });
  }

  const { token, expires_at, user } = (await res.json()) as LoginResponse;
  const expires = new Date(expires_at).getTime();
  const seconds = Number.isFinite(expires) ? (expires - Date.now()) / 1000 : 12 * 60 * 60;
  const out = NextResponse.json({ user }, { headers: { "cache-control": "no-store" } });
  out.cookies.set(sessionCookie(token, Math.min(seconds, MAX_SESSION_SECONDS)));
  return out;
}

export async function DELETE(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    // Revoke on the API; the cookie is cleared whatever the answer, so signing out always works.
    await callApi("/api/auth/logout", { method: "POST", token, headers: forwardedFor(request) });
  }
  const out = new NextResponse(null, { status: 204 });
  out.cookies.set(clearedSessionCookie());
  return out;
}
