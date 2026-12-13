import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends signed-out visitors to the sign-in page. Only checks that the session cookie exists;
 * the API validates the token on every call and the console returns to /login on a 401.
 */
const SESSION_COOKIE = "cca_session";

export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ detail: "Please sign in." }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(`${pathname}${search}`)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Everything except the sign-in page, the session route, the public health check,
    // Next internals and static files (anything with a file extension).
    "/((?!login|api/session|api/backend/health|_next/static|_next/image|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
