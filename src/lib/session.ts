/**
 * Signed session cookie, verifiable in middleware (edge) and in server code.
 * Format: base64url(JSON payload) + "." + base64url(HMAC-SHA256).
 * Uses Web Crypto only, so the same code runs in every Next.js runtime.
 */
export type Role = "OWNER" | "STAFF";
export interface Session { uid: string; name: string; role: Role; exp: number }

export const SESSION_COOKIE = "tvs_session";
export const SESSION_HOURS = 12;

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** SESSION_SECRET if set; otherwise derived from other private settings so non-technical installs work out of the box. */
function secretMaterial() {
  return process.env.SESSION_SECRET || `tvs-dms|${process.env.APP_PASSWORD ?? ""}|${process.env.DATABASE_URL ?? ""}`;
}
async function key() {
  return crypto.subtle.importKey("raw", enc.encode(secretMaterial()), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signSession(s: Omit<Session, "exp">): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ ...s, exp: Date.now() + SESSION_HOURS * 3600_000 })));
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(payload));
  return `${payload}.${b64url(sig)}`;
}

export async function verifySession(token: string | undefined | null): Promise<Session | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await key(), fromB64url(sig), enc.encode(payload));
    if (!ok) return null;
    const s = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as Session;
    return s.exp > Date.now() && (s.role === "OWNER" || s.role === "STAFF") ? s : null;
  } catch {
    return null;
  }
}

/** Pages & APIs a STAFF user may use. Everything else is owner-only. */
export function staffAllowed(pathname: string, method: string): boolean {
  if (pathname === "/billing" || pathname === "/invoices" || /^\/invoices\/[^/]+\/print$/.test(pathname)) return true;
  if (pathname === "/api/sales" || pathname === "/api/sales/preview") return method === "POST";
  if (pathname === "/api/search") return true;
  if (pathname === "/api/auth/logout") return true;
  return false;
}
