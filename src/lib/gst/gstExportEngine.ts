import { createHash } from "node:crypto";
import * as XLSX from "xlsx";
import { D, Decimal, n2, sum, type Num } from "../money";
import { excelGstDate, gstDate, periodRange } from "../dates";
import { validateGstin } from "./gstin";
import { INVOICE_NO_RE, isPassThrough, type LineType, type SaleType } from "./invoiceMath";
import { DEFAULT_HSN_RATES, isServiceCode, UQC_LABEL } from "./rates";
import { posLabel } from "./states";

// ───────────────────────── Input shapes (decoupled from Prisma) ─────────────────────────

export interface ExportLine {
  lineType: LineType;
  hsnSac: string | null;
  description: string;
  quantity: Num;
  gstRate: Num;
  taxableValue: Num;
  cgst: Num;
  sgst: Num;
  igst: Num;
  totalAmount?: Num;
}

export interface ExportInvoice {
  invoiceNumber: string;
  invoiceDate: Date;
  customerName: string;
  customerGstin: string | null;
  placeOfSupply: string;
  saleType: SaleType;
  status: "ISSUED" | "CANCELLED";
  gstInvoiceValue: Num;
  lines: ExportLine[];
}

export interface ExportSettings {
  gstin: string;
  stateCode: string;
  legalName: string;
  hsnDescriptions?: Record<string, string>;
}

export interface HealthIssue {
  severity: "ERROR" | "WARNING";
  code: string;
  ref: string;
  message: string;
}

const taxedLines = (inv: ExportInvoice) => inv.lines.filter((l) => !isPassThrough(l.lineType));
const issued = (invs: ExportInvoice[]) => invs.filter((i) => i.status === "ISSUED");

/** Group an invoice's taxed lines by rate → one itm per rate (GSTN requirement). */
function itemsByRate(inv: ExportInvoice) {
  const map = new Map<string, { rt: Decimal; txval: Decimal; iamt: Decimal; camt: Decimal; samt: Decimal }>();
  for (const l of taxedLines(inv)) {
    const key = D(l.gstRate).toFixed(2);
    const cur = map.get(key) ?? { rt: D(l.gstRate), txval: new Decimal(0), iamt: new Decimal(0), camt: new Decimal(0), samt: new Decimal(0) };
    cur.txval = cur.txval.plus(D(l.taxableValue));
    cur.iamt = cur.iamt.plus(D(l.igst));
    cur.camt = cur.camt.plus(D(l.cgst));
    cur.samt = cur.samt.plus(D(l.sgst));
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => a.rt.comparedTo(b.rt));
}

// ───────────────────────── Pre-filing health check ─────────────────────────

export function runHealthCheck(
  period: string,
  invoices: ExportInvoice[],
  ctx: { pendingPurchaseBills: { invoiceNumber: string; supplier: string }[]; periodLocked: boolean },
): HealthIssue[] {
  const issues: HealthIssue[] = [];
  const { start, end } = periodRange(period);
  if (ctx.periodLocked) issues.push({ severity: "WARNING", code: "PERIOD_FILED", ref: period, message: "Period is already locked as FILED; exports reflect the locked data." });

  const seen = new Set<string>();
  for (const inv of invoices) {
    const ref = inv.invoiceNumber;
    if (inv.invoiceDate < start || inv.invoiceDate >= end) issues.push({ severity: "ERROR", code: "OUT_OF_PERIOD", ref, message: "Invoice date outside the selected period" });
    if (!INVOICE_NO_RE.test(inv.invoiceNumber)) issues.push({ severity: "ERROR", code: "INVOICE_NO_FORMAT", ref, message: "Invoice number must be ≤16 chars using only A-Z, 0-9, '/' and '-'" });
    if (seen.has(inv.invoiceNumber.toUpperCase())) issues.push({ severity: "ERROR", code: "DUPLICATE_INVOICE_NO", ref, message: "Duplicate invoice number (GSTN treats numbers case-insensitively)" });
    seen.add(inv.invoiceNumber.toUpperCase());
    if (inv.status !== "ISSUED") continue;
    if (inv.saleType === "B2B") {
      const chk = validateGstin(inv.customerGstin);
      if (!chk.valid) issues.push({ severity: "ERROR", code: "INVALID_BUYER_GSTIN", ref, message: `B2B invoice with invalid GSTIN '${inv.customerGstin ?? ""}': ${chk.reason}` });
    }
    for (const l of taxedLines(inv)) {
      if (!l.hsnSac || !/^\d{4,8}$/.test(l.hsnSac)) issues.push({ severity: "ERROR", code: "MISSING_HSN", ref, message: `Line "${l.description}" has missing/invalid HSN/SAC` });
      if (D(l.quantity).lte(0)) issues.push({ severity: "ERROR", code: "BAD_QTY", ref, message: `Line "${l.description}" has non-positive quantity` });
      const intra = D(l.igst).isZero();
      if (intra && !D(l.cgst).equals(D(l.sgst))) issues.push({ severity: "ERROR", code: "CGST_SGST_MISMATCH", ref, message: `CGST ≠ SGST on "${l.description}"` });
    }
  }
  for (const p of ctx.pendingPurchaseBills) {
    issues.push({ severity: "WARNING", code: "PURCHASE_PENDING_REVIEW", ref: p.invoiceNumber, message: `Purchase bill from ${p.supplier} is still PENDING_REVIEW — its ITC is excluded from GSTR-3B` });
  }
  return issues;
}

// ───────────────────────── GSTR-1 JSON ─────────────────────────

interface HsnRow { hsn_sc: string; desc: string; uqc: string; qty: Decimal; rt: Decimal; txval: Decimal; iamt: Decimal; camt: Decimal; samt: Decimal }

function hsnSummary(invoices: ExportInvoice[], settings: ExportSettings): HsnRow[] {
  const map = new Map<string, HsnRow>();
  for (const inv of invoices) {
    for (const l of taxedLines(inv)) {
      const code = l.hsnSac ?? "";
      const key = `${code}|${D(l.gstRate).toFixed(2)}`;
      const service = isServiceCode(code);
      const cur = map.get(key) ?? {
        hsn_sc: code,
        desc: (settings.hsnDescriptions?.[code] ?? DEFAULT_HSN_RATES.find((r) => r.code === code)?.description ?? l.description).slice(0, 30),
        uqc: service ? "NA" : (DEFAULT_HSN_RATES.find((r) => r.code === code)?.uqc ?? "NOS"),
        qty: new Decimal(0), rt: D(l.gstRate), txval: new Decimal(0), iamt: new Decimal(0), camt: new Decimal(0), samt: new Decimal(0),
      };
      if (!service) cur.qty = cur.qty.plus(D(l.quantity));
      cur.txval = cur.txval.plus(D(l.taxableValue));
      cur.iamt = cur.iamt.plus(D(l.igst));
      cur.camt = cur.camt.plus(D(l.cgst));
      cur.samt = cur.samt.plus(D(l.sgst));
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => a.hsn_sc.localeCompare(b.hsn_sc) || a.rt.comparedTo(b.rt));
}

const hsnJson = (rows: HsnRow[]) =>
  rows.map((r, i) => ({
    num: i + 1, hsn_sc: r.hsn_sc, desc: r.desc, uqc: r.uqc, qty: Number(r.qty.toFixed(2)), rt: n2(r.rt),
    txval: n2(r.txval), iamt: n2(r.iamt), camt: n2(r.camt), samt: n2(r.samt), csamt: 0,
  }));

/** Document series = invoice number with its trailing running number removed. */
function docIssue(invoices: ExportInvoice[]) {
  const series = new Map<string, ExportInvoice[]>();
  for (const inv of invoices) {
    const key = inv.invoiceNumber.replace(/\d+$/, "");
    series.set(key, [...(series.get(key) ?? []), inv]);
  }
  const docs = [...series.values()].map((list, i) => {
    const sorted = [...list].sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber, "en", { numeric: true }));
    const cancel = list.filter((x) => x.status === "CANCELLED").length;
    return { num: i + 1, from: sorted[0].invoiceNumber, to: sorted[sorted.length - 1].invoiceNumber, totnum: list.length, cancel, net_issue: list.length - cancel };
  });
  return docs.length ? { doc_det: [{ doc_num: 1, doc_typ: "Invoices for outward supply", docs }] } : undefined;
}

export function buildGstr1Json(settings: ExportSettings, period: string, invoices: ExportInvoice[]) {
  const live = issued(invoices);

  const b2bMap = new Map<string, ExportInvoice[]>();
  for (const inv of live.filter((i) => i.saleType === "B2B")) {
    const ctin = inv.customerGstin!.toUpperCase();
    b2bMap.set(ctin, [...(b2bMap.get(ctin) ?? []), inv]);
  }
  const b2b = [...b2bMap.entries()].map(([ctin, invs]) => ({
    ctin,
    inv: invs.map((inv) => ({
      inum: inv.invoiceNumber, idt: gstDate(inv.invoiceDate), val: n2(inv.gstInvoiceValue), pos: inv.placeOfSupply,
      rchrg: "N", inv_typ: "R",
      itms: itemsByRate(inv).map((it, k) => ({
        num: k + 1,
        itm_det: { txval: n2(it.txval), rt: n2(it.rt), iamt: n2(it.iamt), camt: n2(it.camt), samt: n2(it.samt), csamt: 0 },
      })),
    })),
  }));

  const b2clMap = new Map<string, ExportInvoice[]>();
  for (const inv of live.filter((i) => i.saleType === "B2CL")) b2clMap.set(inv.placeOfSupply, [...(b2clMap.get(inv.placeOfSupply) ?? []), inv]);
  const b2cl = [...b2clMap.entries()].map(([pos, invs]) => ({
    pos,
    inv: invs.map((inv) => ({
      inum: inv.invoiceNumber, idt: gstDate(inv.invoiceDate), val: n2(inv.gstInvoiceValue),
      itms: itemsByRate(inv).map((it, k) => ({ num: k + 1, itm_det: { txval: n2(it.txval), rt: n2(it.rt), iamt: n2(it.iamt), csamt: 0 } })),
    })),
  }));

  const b2csMap = new Map<string, { sply_ty: "INTRA" | "INTER"; pos: string; rt: Decimal; txval: Decimal; iamt: Decimal; camt: Decimal; samt: Decimal }>();
  for (const inv of live.filter((i) => i.saleType === "B2CS")) {
    const sply_ty = inv.placeOfSupply === settings.stateCode ? "INTRA" : "INTER";
    for (const it of itemsByRate(inv)) {
      const key = `${sply_ty}|${inv.placeOfSupply}|${it.rt.toFixed(2)}`;
      const cur = b2csMap.get(key) ?? { sply_ty, pos: inv.placeOfSupply, rt: it.rt, txval: new Decimal(0), iamt: new Decimal(0), camt: new Decimal(0), samt: new Decimal(0) };
      cur.txval = cur.txval.plus(it.txval); cur.iamt = cur.iamt.plus(it.iamt); cur.camt = cur.camt.plus(it.camt); cur.samt = cur.samt.plus(it.samt);
      b2csMap.set(key, cur);
    }
  }
  const b2cs = [...b2csMap.values()].map((r) => ({
    sply_ty: r.sply_ty, pos: r.pos, typ: "OE", rt: n2(r.rt), txval: n2(r.txval),
    ...(r.sply_ty === "INTER" ? { iamt: n2(r.iamt) } : { camt: n2(r.camt), samt: n2(r.samt) }), csamt: 0,
  }));

  // Table 12 (Phase-III, from May-2025): HSN summary split into B2B and B2C tabs.
  const hsn_b2b = hsnJson(hsnSummary(live.filter((i) => i.saleType === "B2B"), settings));
  const hsn_b2c = hsnJson(hsnSummary(live.filter((i) => i.saleType !== "B2B"), settings));

  const out: Record<string, unknown> = { gstin: settings.gstin, fp: period, version: "GST3.2.2", hash: "hash" };
  if (b2b.length) out.b2b = b2b;
  if (b2cl.length) out.b2cl = b2cl;
  if (b2cs.length) out.b2cs = b2cs;
  if (hsn_b2b.length || hsn_b2c.length) out.hsn = { ...(hsn_b2b.length ? { hsn_b2b } : {}), ...(hsn_b2c.length ? { hsn_b2c } : {}) };
  const di = docIssue(invoices);
  if (di) out.doc_issue = di;
  return out;
}

export const gstr1FileName = (gstin: string, period: string) => `GSTR1_${gstin}_${period}.json`;
export const snapshotHash = (obj: unknown) => createHash("sha256").update(JSON.stringify(obj)).digest("hex");

// ───────────────────────── GSTR-1 Offline Tool Excel ─────────────────────────

function sheetWithSummary(summaryTitle: string, summary: (string | number)[][], header: string[], rows: (string | number)[][]) {
  // Offline tool layout: rows 1–3 summary, row 4 headers, data from row 5.
  const aoa: (string | number)[][] = [[summaryTitle], ...summary];
  while (aoa.length < 3) aoa.push([]);
  aoa.push(header, ...rows);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = header.map((h) => ({ wch: Math.max(14, h.length + 2) }));
  return ws;
}

export function buildGstr1Workbook(settings: ExportSettings, period: string, invoices: ExportInvoice[]): Buffer {
  const live = issued(invoices);
  const wb = XLSX.utils.book_new();

  // b2b
  const b2bRows: (string | number)[][] = [];
  for (const inv of live.filter((i) => i.saleType === "B2B")) {
    for (const it of itemsByRate(inv)) {
      b2bRows.push([inv.customerGstin!, inv.customerName, inv.invoiceNumber, excelGstDate(inv.invoiceDate), n2(inv.gstInvoiceValue), posLabel(inv.placeOfSupply), "N", "", "Regular B2B", "", n2(it.rt), n2(it.txval), 0]);
    }
  }
  XLSX.utils.book_append_sheet(wb, sheetWithSummary("Summary For B2B, SEZ, DE (4A, 4B, 6B, 6C)",
    [["No. of Recipients", "", "No. of Invoices", "", "Total Invoice Value", "", "", "", "", "", "", "Total Taxable Value", "Total Cess"],
     [new Set(b2bRows.map((r) => r[0])).size, "", new Set(b2bRows.map((r) => r[2])).size, "", n2(sum(live.filter((i) => i.saleType === "B2B").map((i) => i.gstInvoiceValue))), "", "", "", "", "", "", n2(sum(b2bRows.map((r) => r[11]))), 0]],
    ["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount"],
    b2bRows), "b2b");

  // b2cl
  const b2clRows: (string | number)[][] = [];
  for (const inv of live.filter((i) => i.saleType === "B2CL")) {
    for (const it of itemsByRate(inv)) b2clRows.push([inv.invoiceNumber, excelGstDate(inv.invoiceDate), n2(inv.gstInvoiceValue), posLabel(inv.placeOfSupply), "", n2(it.rt), n2(it.txval), 0, ""]);
  }
  XLSX.utils.book_append_sheet(wb, sheetWithSummary("Summary For B2CL(5)",
    [["No. of Invoices", "", "Total Inv Value", "", "", "", "Total Taxable Value", "Total Cess"],
     [new Set(b2clRows.map((r) => r[0])).size, "", n2(sum(live.filter((i) => i.saleType === "B2CL").map((i) => i.gstInvoiceValue))), "", "", "", n2(sum(b2clRows.map((r) => r[6]))), 0]],
    ["Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"],
    b2clRows), "b2cl");

  // b2cs (aggregated from JSON builder to guarantee identical numbers)
  const json = buildGstr1Json(settings, period, invoices) as { b2cs?: { pos: string; rt: number; txval: number }[] };
  const b2csRows = (json.b2cs ?? []).map((r) => ["OE", posLabel(r.pos), "", r.rt, r.txval, 0, ""]);
  XLSX.utils.book_append_sheet(wb, sheetWithSummary("Summary For B2CS(7)",
    [["", "", "", "", "Total Taxable  Value", "Total Cess", ""], ["", "", "", "", n2(sum(b2csRows.map((r) => r[4]))), 0, ""]],
    ["Type", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"],
    b2csRows), "b2cs");

  // cdnr (credit/debit notes not issued by this module — header-only sheet keeps the template valid)
  XLSX.utils.book_append_sheet(wb, sheetWithSummary("Summary For CDNR(9B)", [["No. of Recipients", "", "No. of Notes", "", "", "", "", "", "Total Note Value", "", "", "Total Taxable Value", "Total Cess"]],
    ["GSTIN/UIN of Recipient", "Receiver Name", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Reverse Charge", "Note Supply Type", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"], []), "cdnr");

  // hsn(b2b) / hsn(b2c)
  const hsnHeader = ["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"];
  const hsnRows = (rows: HsnRow[]) => rows.map((r) => [r.hsn_sc, r.desc, UQC_LABEL[r.uqc] ?? "NA", Number(r.qty.toFixed(2)), n2(r.txval.plus(r.iamt).plus(r.camt).plus(r.samt)), n2(r.rt), n2(r.txval), n2(r.iamt), n2(r.camt), n2(r.samt), 0]);
  for (const [name, subset] of [["hsn(b2b)", live.filter((i) => i.saleType === "B2B")], ["hsn(b2c)", live.filter((i) => i.saleType !== "B2B")]] as const) {
    const rows = hsnRows(hsnSummary(subset, settings));
    XLSX.utils.book_append_sheet(wb, sheetWithSummary(`Summary For HSN(12)`,
      [["No. of HSN", "", "", "", "Total Value", "", "Total Taxable Value", "Total Integrated Tax", "Total Central Tax", "Total State/UT Tax", "Total Cess"],
       [rows.length, "", "", "", n2(sum(rows.map((r) => r[4]))), "", n2(sum(rows.map((r) => r[6]))), n2(sum(rows.map((r) => r[7]))), n2(sum(rows.map((r) => r[8]))), n2(sum(rows.map((r) => r[9]))), 0]],
      hsnHeader, rows), name);
  }

  // docs
  const di = docIssue(invoices);
  const docRows = (di?.doc_det[0].docs ?? []).map((d) => ["Invoices for outward supply", d.from, d.to, d.totnum, d.cancel]);
  XLSX.utils.book_append_sheet(wb, sheetWithSummary("Summary of documents issued during the tax period (13)",
    [["", "", "", "Total Number", "Total Cancelled"], ["", "", "", sum(docRows.map((r) => r[3])).toNumber(), sum(docRows.map((r) => r[4])).toNumber()]],
    ["Nature of Document", "Sr. No. From", "Sr. No. To", "Total Number", "Cancelled"], docRows), "docs");

  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

// ───────────────────────── GSTR-3B summary & ITC set-off ─────────────────────────

export interface TaxHeads { igst: Decimal; cgst: Decimal; sgst: Decimal }
const zero = (): TaxHeads => ({ igst: new Decimal(0), cgst: new Decimal(0), sgst: new Decimal(0) });

export interface Gstr3bSummary {
  outward: { taxable: Decimal } & TaxHeads; // 3.1(a)
  nonGstPassThrough: Decimal; // pure-agent recoveries — informational, not reported
  itc: TaxHeads; // 4(A)(5)
  setOff: { igstCreditUsed: TaxHeads; cgstCreditUsed: TaxHeads; sgstCreditUsed: TaxHeads };
  cashPayable: TaxHeads;
  carryForward: TaxHeads;
  totalCashPayable: Decimal;
}

/**
 * Section 49/49A + Rule 88A order: IGST credit is exhausted first (IGST, then CGST/SGST — routed to
 * whichever head its own credit cannot cover); then CGST credit → CGST then IGST; SGST credit → SGST
 * then IGST. CGST credit can never pay SGST and vice-versa.
 */
export function setOffLiability(liab: TaxHeads, itc: TaxHeads) {
  const L = { igst: liab.igst, cgst: liab.cgst, sgst: liab.sgst };
  const C = { igst: itc.igst, cgst: itc.cgst, sgst: itc.sgst };
  const usedI = zero(), usedC = zero(), usedS = zero();
  const take = (credit: keyof TaxHeads, head: keyof TaxHeads, used: TaxHeads, cap?: Decimal) => {
    let amt = Decimal.min(C[credit], L[head]);
    if (cap) amt = Decimal.min(amt, cap);
    if (amt.lte(0)) return;
    C[credit] = C[credit].minus(amt); L[head] = L[head].minus(amt); used[head] = used[head].plus(amt);
  };

  take("igst", "igst", usedI);
  // route remaining IGST credit to the shortfall CGST/SGST cannot cover themselves
  const cgstShort = Decimal.max(0, L.cgst.minus(C.cgst));
  const sgstShort = Decimal.max(0, L.sgst.minus(C.sgst));
  take("igst", "cgst", usedI, cgstShort);
  take("igst", "sgst", usedI, sgstShort);
  take("igst", "cgst", usedI);
  take("igst", "sgst", usedI);

  take("cgst", "cgst", usedC);
  take("cgst", "igst", usedC);
  take("sgst", "sgst", usedS);
  take("sgst", "igst", usedS);

  return { cashPayable: L, carryForward: C, igstCreditUsed: usedI, cgstCreditUsed: usedC, sgstCreditUsed: usedS };
}

export function computeGstr3b(
  invoices: ExportInvoice[],
  purchases: { igst: Num; cgst: Num; sgst: Num; itcEligible: boolean }[],
  openingCredit: TaxHeads = zero(),
): Gstr3bSummary {
  const live = issued(invoices);
  const lines = live.flatMap((i) => taxedLines(i));
  const outward = {
    taxable: sum(lines.map((l) => l.taxableValue)),
    igst: sum(lines.map((l) => l.igst)), cgst: sum(lines.map((l) => l.cgst)), sgst: sum(lines.map((l) => l.sgst)),
  };
  const nonGstPassThrough = sum(live.flatMap((i) => i.lines.filter((l) => isPassThrough(l.lineType)).map((l) => l.totalAmount ?? 0)));
  const elig = purchases.filter((p) => p.itcEligible);
  const itc: TaxHeads = {
    igst: sum(elig.map((p) => p.igst)).plus(openingCredit.igst),
    cgst: sum(elig.map((p) => p.cgst)).plus(openingCredit.cgst),
    sgst: sum(elig.map((p) => p.sgst)).plus(openingCredit.sgst),
  };
  const s = setOffLiability({ igst: outward.igst, cgst: outward.cgst, sgst: outward.sgst }, itc);
  return {
    outward, nonGstPassThrough, itc,
    setOff: { igstCreditUsed: s.igstCreditUsed, cgstCreditUsed: s.cgstCreditUsed, sgstCreditUsed: s.sgstCreditUsed },
    cashPayable: s.cashPayable, carryForward: s.carryForward,
    totalCashPayable: s.cashPayable.igst.plus(s.cashPayable.cgst).plus(s.cashPayable.sgst),
  };
}
