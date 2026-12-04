import { randomBytes } from "node:crypto";
import { prisma } from "./db";

/**
 * Mobile ⇄ Desktop bridge. Events fan out through an in-process pub/sub to SSE streams.
 * Single-node by design (one showroom PC / one container). For multi-instance hosting, swap
 * `publish`/`subscribe` for Redis pub/sub or Postgres LISTEN/NOTIFY — the API surface stays the same.
 */
export type BridgeEvent =
  | { type: "MOBILE_CONNECTED"; at: string }
  | { type: "UPLOAD_STARTED"; at: string; pages: number; sourceType: string }
  | { type: "PURCHASE_PARSED"; at: string; purchaseIds: string[]; warnings: string[] }
  | { type: "PARSE_FAILED"; at: string; error: string }
  | { type: "VOICE_TRANSCRIPT"; at: string; text: string }
  | { type: "VOICE_RESULT"; at: string; result: unknown }
  | { type: "PING"; at: string };

type Listener = (e: BridgeEvent) => void;
const g = globalThis as unknown as { __bridge?: Map<string, Set<Listener>> };
const channels: Map<string, Set<Listener>> = (g.__bridge ??= new Map());

export function subscribe(token: string, fn: Listener) {
  const set = channels.get(token) ?? new Set<Listener>();
  set.add(fn);
  channels.set(token, set);
  return () => { set.delete(fn); if (!set.size) channels.delete(token); };
}

export async function publish(token: string, e: BridgeEvent) {
  channels.get(token)?.forEach((fn) => { try { fn(e); } catch { /* listener closed */ } });
  if (e.type !== "PING") {
    await prisma.bridgeSession.update({ where: { sessionToken: token }, data: { lastPayloadJson: e as object } }).catch(() => undefined);
  }
}

export const SESSION_TTL_MIN = 30;

export async function createBridgeSession() {
  const token = randomBytes(24).toString("base64url");
  return prisma.bridgeSession.create({ data: { sessionToken: token, expiresAt: new Date(Date.now() + SESSION_TTL_MIN * 60_000) } });
}

/** Validates a token and slides its expiry window forward. Throws for unknown/expired tokens. */
export async function requireSession(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new BridgeAuthError();
  const s = await prisma.bridgeSession.findUnique({ where: { sessionToken: token } });
  if (!s || s.expiresAt < new Date()) throw new BridgeAuthError();
  await prisma.bridgeSession.update({ where: { id: s.id }, data: { expiresAt: new Date(Date.now() + SESSION_TTL_MIN * 60_000) } });
  return s;
}

export class BridgeAuthError extends Error {
  constructor() { super("Pairing session expired or invalid — scan a fresh QR code on the desktop"); }
}
