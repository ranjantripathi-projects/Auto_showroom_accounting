import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { route } from "@/server/http";
import { authenticate } from "@/server/auth";
import { audit } from "@/server/db";
import { SESSION_COOKIE, SESSION_HOURS, signSession } from "@/lib/session";

export const runtime = "nodejs";

const failures = new Map<string, { n: number; until: number }>();

export const POST = route(async (req: NextRequest) => {
  const { username, password } = z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(200) }).parse(await req.json());
  const key = username.toLowerCase();
  const f = failures.get(key);
  if (f && f.until > Date.now()) return NextResponse.json({ error: "Too many wrong attempts. Try again in a few minutes." }, { status: 429 });

  const user = await authenticate(username, password);
  if (!user) {
    const n = (f?.n ?? 0) + 1;
    failures.set(key, { n, until: n >= 5 ? Date.now() + 5 * 60_000 : 0 });
    return NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
  }
  failures.delete(key);
  await audit("LOGIN", "User", user.id, undefined, user.username);
  const res = NextResponse.json({ role: user.role, name: user.name });
  res.cookies.set(SESSION_COOKIE, await signSession({ uid: user.id, name: user.name, role: user.role }), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_HOURS * 3600, secure: req.nextUrl.protocol === "https:",
  });
  return res;
});
