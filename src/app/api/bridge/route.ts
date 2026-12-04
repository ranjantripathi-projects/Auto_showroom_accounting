import { NextResponse, type NextRequest } from "next/server";
import { createBridgeSession } from "@/server/bridge";
import { route } from "@/server/http";

export const runtime = "nodejs";

/** Desktop creates a short-lived pairing session; the QR encodes /mobile/<token>. */
export const POST = route(async (req: NextRequest) => {
  const s = await createBridgeSession();
  const base = process.env.PUBLIC_BASE_URL ?? req.nextUrl.origin;
  return NextResponse.json({ token: s.sessionToken, expiresAt: s.expiresAt, url: `${base.replace(/\/$/, "")}/mobile/${s.sessionToken}` });
});
