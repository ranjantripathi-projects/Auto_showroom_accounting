import { randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { prisma } from "./db";
import { SESSION_COOKIE, verifySession, type Session } from "@/lib/session";

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [algo, saltHex, hashHex] = stored.split("$");
  if (algo !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const got = await scrypt(pw, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, got);
}

/**
 * Login. If no users exist yet, the APP_USER / APP_PASSWORD from .env becomes the first OWNER account
 * (so a fresh install needs no extra setup step).
 */
export async function authenticate(username: string, password: string) {
  const uname = username.trim().toLowerCase();
  if ((await prisma.user.count()) === 0) {
    const envUser = (process.env.APP_USER ?? "owner").toLowerCase(), envPass = process.env.APP_PASSWORD ?? "";
    if (!envPass || uname !== envUser || password !== envPass) return null;
    return prisma.user.create({ data: { name: "Owner", username: envUser, passwordHash: await hashPassword(envPass), role: "OWNER" } });
  }
  const user = await prisma.user.findUnique({ where: { username: uname } });
  if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) return null;
  return user;
}

export async function currentUser(): Promise<Session | null> {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
}

export async function requireOwner(): Promise<Session> {
  const s = await currentUser();
  if (s?.role !== "OWNER") throw new Error("Only the owner can do this");
  return s;
}
