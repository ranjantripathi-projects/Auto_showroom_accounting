import Decimal from "decimal.js";

/** All currency maths goes through decimal.js — never JS floats. */
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Num = Decimal | string | number | { toString(): string };

export const D = (v: Num | null | undefined): Decimal =>
  v === null || v === undefined || v === "" ? new Decimal(0) : new Decimal(v.toString());

export const r2 = (v: Num): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export const sum = (vals: Num[]): Decimal => vals.reduce<Decimal>((a, v) => a.plus(D(v)), new Decimal(0));

/** JSON-safe number with exactly 2dp (GSTN schema expects numbers, not strings). */
export const n2 = (v: Num): number => Number(r2(v).toFixed(2));

const inrFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrFmt0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export const inr = (v: Num, decimals = true): string =>
  "₹" + (decimals ? inrFmt.format(Number(r2(v).toFixed(2))) : inrFmt0.format(Number(r2(v).toFixed(0))));

/** "1.25 lakh" / "2.4 crore" style for voice answers. */
export const inrWords = (v: Num): string => {
  const x = D(v);
  if (x.abs().gte(1e7)) return `${x.div(1e7).toDecimalPlaces(2).toString()} crore rupaye`;
  if (x.abs().gte(1e5)) return `${x.div(1e5).toDecimalPlaces(2).toString()} lakh rupaye`;
  return `${inrFmt0.format(Number(x.toFixed(0)))} rupaye`;
};
