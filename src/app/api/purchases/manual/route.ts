import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { route } from "@/server/http";
import { findOrCreateSupplier } from "@/server/purchases";
import { parseLooseDate, istToday } from "@/lib/dates";
import { normalizeGstin, validateGstin } from "@/lib/gst/gstin";

export const runtime = "nodejs";

/** Creates an empty bill to be typed in on the check screen (no AI involved). */
export const POST = route(async (req: NextRequest) => {
  const b = z.object({
    sourceType: z.enum(["TVS_OEM", "LOCAL_MULTI_SUPPLIER"]),
    supplierId: z.string().optional(),
    newSupplierName: z.string().trim().optional(),
    newSupplierGstin: z.string().trim().optional(),
    billNo: z.string().trim().min(1, "Bill no. is required").max(40),
    billDate: z.string(),
  }).parse(await req.json());
  let supplierId = b.supplierId;
  if (!supplierId) {
    if (!b.newSupplierName || b.newSupplierName.length < 2) throw new Error("Choose a supplier or type a new supplier name");
    const g = normalizeGstin(b.newSupplierGstin);
    if (g) { const chk = validateGstin(g); if (!chk.valid) throw new Error(`Supplier GSTIN: ${chk.reason}`); }
    supplierId = (await findOrCreateSupplier(b.newSupplierName, g, b.sourceType === "TVS_OEM" ? "TVS_OEM" : "SPARES_LOCAL")).id;
  }
  const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
  const dup = await prisma.purchaseInvoice.findUnique({ where: { supplierId_invoiceNumber: { supplierId, invoiceNumber: b.billNo } } });
  if (dup) return NextResponse.json({ id: dup.id, duplicate: true });
  const inv = await prisma.purchaseInvoice.create({
    data: {
      invoiceNumber: b.billNo, invoiceDate: parseLooseDate(b.billDate) ?? istToday(), supplierId, sourceType: b.sourceType,
      imageUrls: [], itcEligible: !!supplier.gstin, ocrWarnings: ["Entered by hand"],
    },
  });
  return NextResponse.json({ id: inv.id, duplicate: false });
});
