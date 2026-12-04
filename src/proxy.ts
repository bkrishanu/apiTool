import { NextResponse, type NextRequest } from "next/server";
import { isValidSession, SESSION_COOKIE } from "@/lib/server/session";

/**
 * Password gate. When FERRY_PASSWORD is set, every page and API route (except the login
 * flow and static assets) requires a valid session cookie.
 */
export async function proxy(request: NextRequest) {
  if (await isValidSession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: { code: "UNAUTHORIZED", message: "Sign in required." } }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (request.nextUrl.pathname !== "/") url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|signup|recover|api/auth|_next/static|_next/image|favicon.ico|icon.svg|icon|apple-icon|manifest.webmanifest|icons/|aep/).*)"],
};
