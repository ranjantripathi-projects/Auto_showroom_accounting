import * as XLSX from "xlsx";
import { Prisma } from "@prisma/client";
import { prisma, getSettings } from "./db";
import { createOrReuse, findOrCreateSupplier, parseMoney } from "./purchases";
import { matchChassis } from "./registerImport";
import { D, Decimal, r2 } from "@/lib/money";
import { istToday, parseLooseDate } from "@/lib/dates";
import { bestSkuMatch } from "@/lib/ocr/matching";

/**
 * Excel formats (also served as blank templates). Header names are matched case-insensitively and ignore
 * spaces/punctuation, so "Bill No", "bill_no" and "BILL NO." are the same column.
 */
export const REGISTER_COLUMNS = ["Date", "Bill No", "Customer Name", "Mobile", "Address", "Chassis No", "Model", "Total Paid", "RTO", "Insurance", "Cash", "UPI", "Finance", "Financier"];
export const PURCHASE_COLUMNS = [
  "Bill No", "Bill Date", "Supplier Name", "Supplier GSTIN", "Bill Type", "Item Type", "Description", "HSN", "Qty", "Taxable Value", "GST %",
  "CGST", "SGST", "IGST", "Model", "Variant", "Color", "Chassis No", "Engine No", "Engine CC", "Fuel",
];

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9%]/g, "");
type Sheet = Record<string, unknown>[];

export function readSheet(buf: Buffer): Sheet {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error("The Excel file has no sheets");
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: true });
  return raw
    .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [norm(k), typeof v === "string" ? v.trim() : v])))
    .filter((r) => Object.values(r).some((v) => v !== "" && v !== null));
}

const str = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
export function dateOf(v: unknown): string | null {
  if (v instanceof Date) return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10);
  if (typeof v === "number") { const d = XLSX.SSF.parse_date_code(v); return d ? new Date(Date.UTC(d.y, d.m - 1, d.d)).toISOString().slice(0, 10) : null; }
  return parseLooseDate(str(v))?.toISOString().slice(0, 10) ?? null;
}
const phoneOf = (v: unknown) => { const d = str(v).replace(/\D/g, "").slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : ""; };
const m2 = (v: unknown) => parseMoney(v).toFixed(2);

// ───────────────────────── Sales register ─────────────────────────

export async function registerDraftFromExcel(buf: Buffer) {
  const rows = readSheet(buf);
  if (!rows.length) throw new Error("No rows found. Use the template's column headings in the first row.");
  if (!("chassisno" in rows[0]) || !("totalpaid" in rows[0])) throw new Error(`Missing columns. Expected: ${REGISTER_COLUMNS.join(", ")}`);
  const warnings: string[] = [];
  const out = [];
  for (const [i, r] of rows.entries()) {
    const date = dateOf(r.date);
    if (!date) warnings.push(`Row ${i + 2}: date "${str(r.date)}" not understood — please fix it on screen`);
    const total = parseMoney(r.totalpaid), cash = parseMoney(r.cash), upi = parseMoney(r.upi), finance = parseMoney(r.finance);
    const noSplit = cash.plus(upi).plus(finance).isZero();
    out.push({
      date: date ?? istToday().toISOString().slice(0, 10), billNo: str(r.billno), customerName: str(r.customername), address: str(r.address),
      phone: phoneOf(r.mobile), chassisNo: str(r.chassisno).replace(/\s/g, "").toUpperCase(), model: str(r.model),
      totalPaid: total.toFixed(2), rto: m2(r.rto), insurance: m2(r.insurance),
      // If no split was given, assume cash unless a financier is named.
      cash: noSplit && !str(r.financier) ? total.toFixed(2) : cash.toFixed(2), upi: upi.toFixed(2),
      finance: noSplit && str(r.financier) ? total.toFixed(2) : finance.toFixed(2),
      financierName: str(r.financier), confidence: 1, match: await matchChassis(str(r.chassisno)),
    });
  }
  return { rows: out, warnings };
}

// ───────────────────────── Purchase bills ─────────────────────────

/** Groups line rows by (supplier, bill no.) and creates one PENDING_REVIEW bill per group for checking in the workbench. */
export async function purchasesFromExcel(buf: Buffer) {
  const rows = readSheet(buf);
  if (!rows.length) throw new Error("No rows found. Use the template's column headings in the first row.");
  for (const c of ["billno", "suppliername", "itemtype", "taxablevalue"]) if (!(c in rows[0])) throw new Error(`Missing column "${PURCHASE_COLUMNS.find((p) => norm(p) === c)}"`);

  const groups = new Map<string, Sheet>();
  for (const r of rows) {
    const key = `${str(r.suppliergstin) || str(r.suppliername)}|${str(r.billno)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const parts = await prisma.partsAndAccessories.findMany({ select: { id: true, sku: true, name: true, aliases: true } });
  const sellerState = (await getSettings()).stateCode;
  const results: { id: string; billNo: string; supplier: string; duplicate: boolean; warnings: string[] }[] = [];

  for (const list of groups.values()) {
    const h = list[0];
    const isOem = /oem|tvs/i.test(str(h.billtype)) || list.some((r) => /vehicle/i.test(str(r.itemtype)));
    const supplier = await findOrCreateSupplier(str(h.suppliername) || "Unknown supplier", str(h.suppliergstin) || null, isOem ? "TVS_OEM" : "SPARES_LOCAL");
    const warnings: string[] = [];
    let taxable = new Decimal(0), cgst = new Decimal(0), sgst = new Decimal(0), igst = new Decimal(0), freight = new Decimal(0);

    const lines: Prisma.PurchaseLineItemUncheckedCreateWithoutPurchaseInvoiceInput[] = list.map((r, i) => {
      const kindRaw = str(r.itemtype).toUpperCase();
      const kind = kindRaw.startsWith("VEH") ? "VEHICLE" : kindRaw.startsWith("FRE") ? "FREIGHT" : kindRaw.startsWith("OTH") ? "OTHER" : "PART";
      const qty = D(str(r.qty) || 1);
      const t = parseMoney(r.taxablevalue), rate = D(str(r["gst%"]) || str(r.gst) || 18);
      let c = parseMoney(r.cgst), s = parseMoney(r.sgst), g = parseMoney(r.igst);
      if (c.plus(s).plus(g).isZero() && t.gt(0)) {
        // Tax not given: IGST when the supplier is registered in another state, else CGST + SGST.
        const inter = !!supplier.stateCode && supplier.stateCode !== sellerState;
        if (inter) g = r2(t.mul(rate).div(100)); else { c = r2(t.mul(rate).div(200)); s = c; }
        warnings.push(`Line ${i + 1}: GST amounts were blank, calculated at ${rate}% — please check`);
      }
      taxable = taxable.plus(t); cgst = cgst.plus(c); sgst = sgst.plus(s); igst = igst.plus(g);
      if (kind === "FREIGHT") freight = freight.plus(t);
      const desc = str(r.description) || [str(r.model), str(r.variant), str(r.color)].filter(Boolean).join(" / ") || "Item";
      const match = kind === "PART" ? bestSkuMatch(desc, parts) : null;
      const cc = Number(str(r.enginecc)) || null;
      return {
        kind, description: desc, hsnCode: str(r.hsn) || (kind === "VEHICLE" ? "8711" : kind === "FREIGHT" ? "996511" : "8714"),
        quantity: kind === "VEHICLE" ? new Decimal(1) : qty, unitPrice: qty.isZero() ? t : r2(t.div(qty)), taxableValue: t, gstRate: rate, cgst: c, sgst: s, igst: g,
        ...(kind === "VEHICLE" ? {
          model: str(r.model) || desc, variant: str(r.variant) || null, color: str(r.color) || null, chassisNo: str(r.chassisno).replace(/\s/g, "").toUpperCase(),
          engineNo: str(r.engineno).replace(/\s/g, "").toUpperCase() || null, engineCc: cc ? Math.round(cc) : null, fuelType: /ev|elec/i.test(str(r.fuel)) ? "EV" as const : "PETROL" as const,
        } : {}),
        ...(match ? { partId: match.candidate.id, matchedConfidence: new Decimal(match.score.toFixed(3)) } : {}),
      };
    });

    const date = dateOf(h.billdate);
    if (!date) warnings.push(`Bill date "${str(h.billdate)}" not understood — set it on the check screen`);
    const res = await createOrReuse({
      invoiceNumber: str(h.billno) || "UNKNOWN", invoiceDate: new Date(date ?? istToday().toISOString().slice(0, 10)), supplierId: supplier.id,
      sourceType: isOem ? "TVS_OEM" : "LOCAL_MULTI_SUPPLIER", imageUrls: [], ocrWarnings: ["Imported from Excel — check against the paper bill", ...warnings],
      taxableTotal: taxable, cgst, sgst, igst, freight, grandTotal: taxable.plus(cgst).plus(sgst).plus(igst),
      itcEligible: !!supplier.gstin, lines: { create: lines } as never,
    });
    results.push({ id: res.id, billNo: str(h.billno), supplier: supplier.name, duplicate: res.duplicate, warnings });
  }
  return results;
}

// ───────────────────────── Templates ─────────────────────────

export function template(kind: "register" | "purchases"): Buffer {
  const wb = XLSX.utils.book_new();
  const cols = kind === "register" ? REGISTER_COLUMNS : PURCHASE_COLUMNS;
  const example = kind === "register"
    ? [["15-11-2026", "1234", "Ramesh Kumar", "9876543210", "Alambagh, Lucknow", "MD626AB1234567890", "Jupiter 110", 98500, 9200, 6800, 25000, 0, 73500, "TVS Credit"]]
    : [
        ["TVSM/12345", "03-11-2026", "TVS Motor Company Ltd", "", "TVS_OEM", "VEHICLE", "", "8711", 1, 67800, 18, 0, 0, 12204, "Jupiter 110", "Disc SXC", "Starlight Blue", "MD626AB1234567890", "JP1AB12345", 113, "PETROL"],
        ["TVSM/12345", "03-11-2026", "TVS Motor Company Ltd", "", "TVS_OEM", "FREIGHT", "Freight", "996511", 1, 1450, 18, 0, 0, 261, "", "", "", "", "", "", ""],
        ["AHH/871", "05-11-2026", "Awadh Helmet House", "", "LOCAL", "PART", "Studds Thunder Helmet Black L", "6506", 10, 9200, 18, 828, 828, 0, "", "", "", "", "", "", ""],
      ];
  // First sheet (the one that is uploaded) has headings only; examples live on a second sheet so they never get imported.
  const widths = cols.map((c) => ({ wch: Math.max(12, c.length + 2) }));
  const ws = XLSX.utils.aoa_to_sheet([cols]);
  ws["!cols"] = widths;
  XLSX.utils.book_append_sheet(wb, ws, kind === "register" ? "Sales Register" : "Purchase Bills");
  const ex = XLSX.utils.aoa_to_sheet([cols, ...example]);
  ex["!cols"] = widths;
  XLSX.utils.book_append_sheet(wb, ex, "Example (do not upload)");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
