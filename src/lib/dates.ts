/**
 * Business dates are stored as Postgres DATE (UTC midnight). The business runs on IST, so we
 * convert "now" to the IST calendar day before storing, and read DATE columns via UTC getters.
 */
const IST_OFFSET_MIN = 330;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function istToday(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

export const pad2 = (n: number) => String(n).padStart(2, "0");

/** dd-mm-yyyy (GSTN JSON "idt") */
export const gstDate = (d: Date) => `${pad2(d.getUTCDate())}-${pad2(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
/** dd-MMM-yyyy (GST Offline Tool Excel) */
export const excelGstDate = (d: Date) => `${pad2(d.getUTCDate())}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
export const displayDate = (d: Date) => `${pad2(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** "MMYYYY" → [start, endExclusive) as UTC-midnight dates */
export function periodRange(period: string): { start: Date; end: Date } {
  if (!/^(0[1-9]|1[0-2])\d{4}$/.test(period)) throw new Error(`Invalid period ${period}; expected MMYYYY`);
  const m = Number(period.slice(0, 2)) - 1;
  const y = Number(period.slice(2));
  return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
}

export const periodOf = (d: Date) => `${pad2(d.getUTCMonth() + 1)}${d.getUTCFullYear()}`;
export const periodLabel = (p: string) => `${MONTHS[Number(p.slice(0, 2)) - 1]} ${p.slice(2)}`;

export function parseLooseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const t = s.trim();
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1])));
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return null;
}
