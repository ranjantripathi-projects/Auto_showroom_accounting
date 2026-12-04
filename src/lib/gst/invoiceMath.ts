import { D, Decimal, r2, sum, type Num } from "../money";
import { validateGstin } from "./gstin";

/**
 * Pure invoice calculator shared by the billing desk (live preview) and the server (authoritative).
 * Pure-agent pass-throughs (RTO, 3rd-party insurance) carry no GST, are excluded from GSTR-1 value,
 * from revenue and from profit — they are only added to the amount collected.
 */

export type LineType = "VEHICLE" | "PART_OR_ACCESSORY" | "SERVICE_LABOR" | "RTO_PASS_THROUGH" | "INSURANCE_PASS_THROUGH";
export const PASS_THROUGH: LineType[] = ["RTO_PASS_THROUGH", "INSURANCE_PASS_THROUGH"];
export const isPassThrough = (t: LineType) => PASS_THROUGH.includes(t);

export interface LineInput {
  lineType: LineType;
  description: string;
  hsnSac?: string | null;
  quantity: Num;
  unitPrice: Num; // per unit
  discount?: Num; // absolute, on the line
  gstRate: Num; // percent
  priceIncludesTax?: boolean;
  unitCost?: Num; // landed cost per unit (for profit)
  vehicleId?: string | null;
  partId?: string | null;
}

export interface ComputedLine extends LineInput {
  quantity: Decimal;
  unitPrice: Decimal;
  discount: Decimal;
  gstRate: Decimal;
  taxableValue: Decimal;
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  totalAmount: Decimal;
  unitCost: Decimal;
  lineNetProfit: Decimal;
}

export interface InvoiceContext {
  sellerStateCode: string;
  placeOfSupply: string;
  customerGstin?: string | null;
  b2clThreshold: Num; // ₹1,00,000 since 01-Aug-2024
  tcsVehicleThreshold: Num; // ₹10,00,000
  tcsRate: Num; // 1 (%)
  cashLimit269ST: Num; // ₹2,00,000
  payments?: { cash?: Num; upi?: Num; bank?: Num; finance?: Num };
  priorCashSameCustomerSameDay?: Num;
}

export type SaleType = "B2B" | "B2CL" | "B2CS";

export interface ComputedInvoice {
  lines: ComputedLine[];
  interState: boolean;
  saleType: SaleType;
  taxableTotal: Decimal;
  cgstTotal: Decimal;
  sgstTotal: Decimal;
  igstTotal: Decimal;
  gstInvoiceValue: Decimal;
  passThroughTotal: Decimal;
  tcsAmount: Decimal;
  roundOff: Decimal;
  grandTotal: Decimal;
  netProfit: Decimal;
  paymentTotal: Decimal;
  paymentDifference: Decimal;
  flags: ComplianceFlag[];
}

export interface ComplianceFlag {
  code: "SEC_269ST_CASH" | "TCS_206C_1F" | "INVALID_GSTIN" | "PAYMENT_MISMATCH" | "NEGATIVE_MARGIN";
  severity: "BLOCKER" | "WARNING" | "INFO";
  message: string;
}

export function computeLine(input: LineInput, interState: boolean): ComputedLine {
  const qty = D(input.quantity);
  const unitPrice = D(input.unitPrice);
  const discount = D(input.discount);
  const unitCost = D(input.unitCost);
  const gross = qty.mul(unitPrice).minus(discount);
  if (gross.isNegative()) throw new Error(`Discount exceeds line value for "${input.description}"`);

  if (isPassThrough(input.lineType)) {
    const amt = r2(gross);
    return {
      ...input, quantity: qty, unitPrice, discount, gstRate: new Decimal(0), unitCost: new Decimal(0),
      taxableValue: new Decimal(0), cgst: new Decimal(0), sgst: new Decimal(0), igst: new Decimal(0),
      totalAmount: amt, lineNetProfit: new Decimal(0),
    };
  }

  const rate = D(input.gstRate);
  const taxable = input.priceIncludesTax ? r2(gross.mul(100).div(rate.plus(100))) : r2(gross);
  let cgst = new Decimal(0), sgst = new Decimal(0), igst = new Decimal(0);
  if (interState) {
    igst = r2(taxable.mul(rate).div(100));
  } else {
    cgst = r2(taxable.mul(rate).div(200));
    sgst = cgst;
  }
  const total = taxable.plus(cgst).plus(sgst).plus(igst);
  // Service labour has no inventory cost; profit = taxable value − landed cost of goods.
  const lineNetProfit = r2(taxable.minus(unitCost.mul(qty)));
  return {
    ...input, quantity: qty, unitPrice, discount, gstRate: rate, unitCost,
    taxableValue: taxable, cgst, sgst, igst, totalAmount: total, lineNetProfit,
  };
}

export function classifySale(opts: {
  customerGstin?: string | null; interState: boolean; gstInvoiceValue: Num; b2clThreshold: Num;
}): SaleType {
  if (opts.customerGstin && validateGstin(opts.customerGstin).valid) return "B2B";
  if (opts.interState && D(opts.gstInvoiceValue).gt(D(opts.b2clThreshold))) return "B2CL";
  return "B2CS";
}

export function computeInvoice(lines: LineInput[], ctx: InvoiceContext): ComputedInvoice {
  const interState = ctx.sellerStateCode !== ctx.placeOfSupply;
  const computed = lines.map((l) => computeLine(l, interState));
  const taxed = computed.filter((l) => !isPassThrough(l.lineType));
  const passed = computed.filter((l) => isPassThrough(l.lineType));

  const taxableTotal = sum(taxed.map((l) => l.taxableValue));
  const cgstTotal = sum(taxed.map((l) => l.cgst));
  const sgstTotal = sum(taxed.map((l) => l.sgst));
  const igstTotal = sum(taxed.map((l) => l.igst));
  const gstInvoiceValue = taxableTotal.plus(cgstTotal).plus(sgstTotal).plus(igstTotal);
  const passThroughTotal = sum(passed.map((l) => l.totalAmount));
  const flags: ComplianceFlag[] = [];

  // TCS u/s 206C(1F): motor vehicle whose value exceeds ₹10 lakh → TCS on sale consideration.
  let tcsAmount = new Decimal(0);
  for (const v of computed.filter((l) => l.lineType === "VEHICLE")) {
    const perUnitValue = v.totalAmount.div(v.quantity.isZero() ? 1 : v.quantity);
    if (perUnitValue.gt(D(ctx.tcsVehicleThreshold))) {
      tcsAmount = tcsAmount.plus(r2(v.totalAmount.mul(D(ctx.tcsRate)).div(100)));
    }
  }
  if (tcsAmount.gt(0)) {
    flags.push({ code: "TCS_206C_1F", severity: "INFO", message: `TCS @${D(ctx.tcsRate)}% u/s 206C(1F) collected: ₹${tcsAmount.toFixed(2)} (vehicle value > ₹10,00,000). Buyer PAN required.` });
  }

  const preRound = gstInvoiceValue.plus(passThroughTotal).plus(tcsAmount);
  const grandTotal = preRound.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const roundOff = grandTotal.minus(preRound);

  const saleType = classifySale({ customerGstin: ctx.customerGstin, interState, gstInvoiceValue, b2clThreshold: ctx.b2clThreshold });
  if (ctx.customerGstin && !validateGstin(ctx.customerGstin).valid) {
    const res = validateGstin(ctx.customerGstin);
    flags.push({ code: "INVALID_GSTIN", severity: "BLOCKER", message: `Buyer GSTIN invalid: ${"reason" in res ? res.reason : ""}` });
  }

  const p = ctx.payments ?? {};
  const cash = D(p.cash);
  const paymentTotal = cash.plus(D(p.upi)).plus(D(p.bank)).plus(D(p.finance));
  const paymentDifference = grandTotal.minus(paymentTotal);
  if (!paymentDifference.isZero()) {
    flags.push({ code: "PAYMENT_MISMATCH", severity: "BLOCKER", message: `Payment split ₹${paymentTotal.toFixed(2)} ≠ invoice total ₹${grandTotal.toFixed(2)}` });
  }

  const cumulativeCash = cash.plus(D(ctx.priorCashSameCustomerSameDay));
  if (cumulativeCash.gte(D(ctx.cashLimit269ST))) {
    flags.push({
      code: "SEC_269ST_CASH", severity: "WARNING",
      message: `Section 269ST: cash of ₹${cumulativeCash.toFixed(2)} from this customer/transaction is ≥ ₹2,00,000. Receiving this is prohibited; penalty u/s 271DA equals the amount received. Collect the excess via UPI/bank/finance.`,
    });
  }

  const netProfit = sum(taxed.map((l) => l.lineNetProfit));
  if (netProfit.isNegative()) {
    flags.push({ code: "NEGATIVE_MARGIN", severity: "WARNING", message: `Deal is loss-making by ₹${netProfit.abs().toFixed(2)}` });
  }

  return {
    lines: computed, interState, saleType, taxableTotal, cgstTotal, sgstTotal, igstTotal, gstInvoiceValue,
    passThroughTotal, tcsAmount, roundOff, grandTotal, netProfit, paymentTotal, paymentDifference, flags,
  };
}

/** GSTN rule 46: ≤16 chars, alphanumerics plus '/' and '-', unique per FY. */
export const INVOICE_NO_RE = /^[A-Za-z0-9/-]{1,16}$/;
export const isValidInvoiceNumber = (s: string) => INVOICE_NO_RE.test(s) && !/^0+$/.test(s.replace(/[/-]/g, ""));

/** Indian FY label "2026-27" for a date. */
export function financialYearOf(d: Date): string {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

export function formatInvoiceNumber(prefix: string, fy: string, seq: number): string {
  const fyShort = fy.slice(2, 4) + fy.slice(5, 7); // 2026-27 → 2627
  const s = `${prefix}/${fyShort}/${String(seq).padStart(5, "0")}`;
  if (!isValidInvoiceNumber(s)) throw new Error(`Invoice number ${s} violates GSTN format (max 16 chars)`);
  return s;
}
