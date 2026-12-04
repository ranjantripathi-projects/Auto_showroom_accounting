import { isValidStateCode } from "./states";

const CP = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** 2 state + 5 alpha PAN + 4 digit + 1 alpha + 1 entity (1-9,A-Z) + 'Z' (or other for special regs) + check */
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z][A-Z0-9][0-9A-Z]$/;

/** GSTN modulus-36 (Luhn mod N) check character for the first 14 characters. */
export function gstinCheckChar(first14: string): string {
  let factor = 2;
  let total = 0;
  for (let i = first14.length - 1; i >= 0; i--) {
    const cp = CP.indexOf(first14[i]);
    if (cp < 0) throw new Error(`Invalid GSTIN character '${first14[i]}'`);
    let addend = factor * cp;
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / 36) + (addend % 36);
    total += addend;
  }
  return CP[(36 - (total % 36)) % 36];
}

export type GstinCheck = { valid: true; stateCode: string; pan: string } | { valid: false; reason: string };

export function validateGstin(raw: string | null | undefined): GstinCheck {
  const g = (raw ?? "").trim().toUpperCase();
  if (g.length !== 15) return { valid: false, reason: "GSTIN must be exactly 15 characters" };
  if (!GSTIN_RE.test(g)) return { valid: false, reason: "GSTIN format is invalid" };
  const state = g.slice(0, 2);
  if (!isValidStateCode(state)) return { valid: false, reason: `Unknown state code ${state}` };
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return { valid: false, reason: "GSTIN checksum digit does not match" };
  return { valid: true, stateCode: state, pan: g.slice(2, 12) };
}

export const normalizeGstin = (g: string | null | undefined) => {
  const v = (g ?? "").replace(/\s+/g, "").toUpperCase();
  return v.length ? v : null;
};
