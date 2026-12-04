import { z } from "zod";
import { prisma, getSettings } from "./db";
import { createSale, previewSale } from "./sales";
import { parseSalesRegister } from "@/lib/ocr/salesRegisterParser";
import type { VisionImage } from "@/lib/ocr/claudeVision";
import { D } from "@/lib/money";
import { parseLooseDate } from "@/lib/dates";
import { parseMoney } from "./purchases";

export type ChassisMatch =
  | { status: "MATCHED"; vehicleId: string; label: string; exShowroom: string | null }
  | { status: "SOLD"; label: string }
  | { status: "NOT_FOUND" | "AMBIGUOUS" | "INVALID" };

/** Exact chassis match, or a unique suffix match (≥5 chars) when the register only has the last digits. */
export async function matchChassis(raw: string): Promise<ChassisMatch> {
  const c = raw.replace(/[\s-]/g, "").toUpperCase();
  if (c.length < 5 || c.includes("?")) return { status: "INVALID" };
  const rows = await prisma.vehicleInventory.findMany({
    where: c.length >= 17 ? { chassisNo: c } : { chassisNo: { endsWith: c } }, take: 3,
    select: { id: true, chassisNo: true, model: true, color: true, status: true, exShowroomPrice: true },
  });
  if (!rows.length) return { status: "NOT_FOUND" };
  const live = rows.filter((r) => r.status !== "SOLD");
  if (live.length > 1) return { status: "AMBIGUOUS" };
  const v = live[0] ?? rows[0];
  const label = `${v.model}${v.color ? " · " + v.color : ""} · ${v.chassisNo}`;
  if (!live.length) return { status: "SOLD", label };
  return { status: "MATCHED", vehicleId: v.id, label, exShowroom: v.exShowroomPrice?.toFixed(2) ?? null };
}

const cleanPhone = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "").slice(-10);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};

export async function draftFromImages(images: VisionImage[]) {
  const { rows, warnings } = await parseSalesRegister(images);
  const out = [];
  for (const r of rows) {
    const total = parseMoney(r.totalPaid);
    out.push({
      date: (parseLooseDate(r.date) ?? new Date()).toISOString().slice(0, 10),
      billNo: r.billNo ?? "", customerName: r.customerName, address: r.address ?? "", phone: cleanPhone(r.phone),
      chassisNo: r.chassisNo.replace(/\s/g, "").toUpperCase(), model: [r.model, r.color].filter(Boolean).join(" "),
      totalPaid: total.toFixed(2), rto: "0", insurance: "0",
      cash: r.paymentMode === "CASH" ? total.toFixed(2) : "0", upi: r.paymentMode === "UPI" ? total.toFixed(2) : "0",
      finance: r.paymentMode === "FINANCE" || r.paymentMode === "MIXED" ? total.toFixed(2) : "0",
      financierName: r.financierName ?? "", confidence: r.confidence,
      match: await matchChassis(r.chassisNo),
    });
  }
  return { rows: out, warnings };
}

export const ImportRow = z.object({
  date: z.string(), billNo: z.string().trim().min(1, "Bill no. is required"), customerName: z.string().trim().min(2),
  address: z.string().optional(), phone: z.string().optional(), chassisNo: z.string(),
  totalPaid: z.string(), rto: z.string().default("0"), insurance: z.string().default("0"),
  cash: z.string().default("0"), upi: z.string().default("0"), finance: z.string().default("0"), financierName: z.string().optional(),
});

/**
 * Records past sales already billed from the paper bill book. Each row keeps its bill book number and date,
 * marks the bike SOLD and goes into GSTR-1 for its month. The total paid is split as:
 * vehicle (GST-inclusive) = total − RTO − insurance. Rows are processed oldest first; one failure never blocks the rest.
 */
export async function importRows(raw: unknown, actor: string) {
  const rows = z.array(ImportRow).min(1).max(200).parse(raw);
  const settings = await getSettings();
  const ordered = rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.date.localeCompare(b.r.date));
  const results: { index: number; ok: boolean; message: string }[] = [];

  for (const { r, i } of ordered) {
    try {
      const m = await matchChassis(r.chassisNo);
      if (m.status !== "MATCHED") {
        throw new Error({
          SOLD: "This bike is already marked sold", NOT_FOUND: "Chassis not in stock — upload its TVS purchase bill first",
          AMBIGUOUS: "Several bikes end with these digits — enter the full chassis number", INVALID: "Chassis number unreadable",
        }[m.status]);
      }
      const total = parseMoney(r.totalPaid), rto = parseMoney(r.rto), ins = parseMoney(r.insurance);
      const vehiclePrice = total.minus(rto).minus(ins);
      if (vehiclePrice.lte(0)) throw new Error("RTO + insurance is more than the total paid");
      const input = {
        category: "VEHICLE_SALE" as const, invoiceDate: r.date, manualInvoiceNumber: r.billNo,
        customerName: r.customerName, customerPhone: cleanPhone(r.phone), customerAddress: r.address || undefined,
        placeOfSupply: settings.stateCode, financierName: r.financierName || undefined, acknowledge269ST: true,
        payments: { cash: r.cash || "0", upi: r.upi || "0", bank: "0", finance: r.finance || "0" },
        lines: [
          { lineType: "VEHICLE", vehicleId: m.vehicleId, unitPrice: vehiclePrice.toFixed(2), discount: "0", priceIncludesTax: true },
          ...(rto.gt(0) ? [{ lineType: "RTO_PASS_THROUGH" as const, unitPrice: rto.toFixed(2) }] : []),
          ...(ins.gt(0) ? [{ lineType: "INSURANCE_PASS_THROUGH" as const, unitPrice: ins.toFixed(2) }] : []),
        ],
      };
      // The invoice total is rounded to the rupee; absorb a sub-rupee difference in the largest payment mode.
      const pv = await previewSale(input);
      if (!pv.paymentDifference.isZero()) {
        if (pv.paymentDifference.abs().gt(1)) throw new Error(`Cash + UPI + finance must add up to the total paid (difference ₹${pv.paymentDifference.toFixed(2)})`);
        const k = (["finance", "cash", "upi"] as const).reduce((a, b) => (parseMoney(input.payments[b]).gt(parseMoney(input.payments[a])) ? b : a));
        input.payments[k] = parseMoney(input.payments[k]).plus(pv.paymentDifference).toFixed(2);
      }
      const { sale } = await createSale(input, `${actor} (register import)`);
      results.push({ index: i, ok: true, message: `Saved as ${sale.invoiceNumber} · ${D(sale.grandTotal).toFixed(0)}` });
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues.map((x) => x.message).join("; ") : e instanceof Error ? e.message : "Failed";
      results.push({ index: i, ok: false, message: msg });
    }
  }
  return results.sort((a, b) => a.index - b.index);
}
