import { prisma, getSettings } from "./db";
import { periodRange } from "@/lib/dates";
import { buildGstr1Json, computeGstr3b, runHealthCheck, snapshotHash, type ExportInvoice } from "@/lib/gst/gstExportEngine";

export async function loadExportInvoices(period: string): Promise<ExportInvoice[]> {
  const { start, end } = periodRange(period);
  const rows = await prisma.salesInvoice.findMany({
    where: { invoiceDate: { gte: start, lt: end } }, include: { lines: true }, orderBy: { invoiceNumber: "asc" },
  });
  return rows.map((r) => ({
    invoiceNumber: r.invoiceNumber, invoiceDate: r.invoiceDate, customerName: r.customerName, customerGstin: r.customerGstin,
    placeOfSupply: r.placeOfSupply, saleType: r.saleType, status: r.status, gstInvoiceValue: r.gstInvoiceValue,
    lines: r.lines.map((l) => ({
      lineType: l.lineType, hsnSac: l.hsnSac, description: l.description, quantity: l.quantity, gstRate: l.gstRate,
      taxableValue: l.taxableValue, cgst: l.cgst, sgst: l.sgst, igst: l.igst, totalAmount: l.totalAmount,
    })),
  }));
}

export async function exportContext(period: string) {
  const settings = await getSettings();
  const hsn = await prisma.hsnRate.findMany();
  const invoices = await loadExportInvoices(period);
  return {
    settings: { gstin: settings.gstin, stateCode: settings.stateCode, legalName: settings.legalName, hsnDescriptions: Object.fromEntries(hsn.map((h) => [h.code, h.description])) },
    invoices,
  };
}

export async function healthCheck(period: string) {
  const { end } = periodRange(period);
  const { invoices } = await exportContext(period);
  const pending = await prisma.purchaseInvoice.findMany({
    where: { verificationStatus: "PENDING_REVIEW", invoiceDate: { lt: end } }, include: { supplier: true },
  });
  const fp = await prisma.filedPeriod.findUnique({ where: { period } });
  return runHealthCheck(period, invoices, {
    // any unverified bill dated on/before period end can still be claimed in this period's 3B
    pendingPurchaseBills: pending.map((p) => ({ invoiceNumber: p.invoiceNumber, supplier: p.supplier?.name ?? "Unknown" })),
    periodLocked: fp?.status === "FILED",
  });
}

export async function gstr3b(period: string) {
  const { start, end } = periodRange(period);
  const { invoices } = await exportContext(period);
  const purchases = await prisma.purchaseInvoice.findMany({
    where: { verificationStatus: "VERIFIED", invoiceDate: { gte: start, lt: end } },
    select: { igst: true, cgst: true, sgst: true, itcEligible: true },
  });
  return computeGstr3b(invoices, purchases);
}

export async function lockPeriod(period: string, actor: string) {
  const issues = await healthCheck(period);
  const errors = issues.filter((i) => i.severity === "ERROR");
  if (errors.length) throw new Error(`Cannot lock: ${errors.length} blocking error(s) in health check`);
  const ctx = await exportContext(period);
  const json = buildGstr1Json(ctx.settings, period, ctx.invoices);
  const s3b = await gstr3b(period);
  const hash = snapshotHash(json);
  const rec = await prisma.filedPeriod.upsert({
    where: { period },
    create: { period, status: "FILED", filedAt: new Date(), jsonSnapshotHash: hash, gstr3bSnapshot: JSON.parse(JSON.stringify(s3b)) },
    update: { status: "FILED", filedAt: new Date(), jsonSnapshotHash: hash, gstr3bSnapshot: JSON.parse(JSON.stringify(s3b)) },
  });
  await prisma.auditLog.create({ data: { action: "PERIOD_LOCKED", entity: "FiledPeriod", entityId: rec.id, actor, detail: { period, hash } } });
  return rec;
}
