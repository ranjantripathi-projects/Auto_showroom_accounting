import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, staffAllowed, verifySession } from "@/lib/session";

/**
 * Everyone signs in (Owner or Staff). Staff are limited to the billing desk, invoice list and printing.
 * The phone companion and bridge endpoints stay open but are scoped by an unguessable, expiring token.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  if (pathname === "/login" || pathname === "/api/auth/login") return NextResponse.next();
  if (pathname.startsWith("/mobile/") || /^\/api\/bridge\/[^/]+(\/upload|\/transcribe)?$/.test(pathname)) return NextResponse.next();

  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    if (isApi) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (session.role === "STAFF" && !staffAllowed(pathname, req.method)) {
    if (isApi) return NextResponse.json({ error: "Not allowed for staff accounts" }, { status: 403 });
    return NextResponse.redirect(new URL("/billing", req.url));
  }
  return NextResponse.next();
}

// Node.js runtime: reads the same .env as the API routes, so session signing keys always match.
export const config = { runtime: "nodejs", matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
