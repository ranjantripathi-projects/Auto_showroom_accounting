import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { PageTitle } from "@/components/ui";
import { Workbench, type WbLine } from "./Workbench";

export const dynamic = "force-dynamic";

export default async function VerifyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const inv = await prisma.purchaseInvoice.findUnique({ where: { id }, include: { supplier: true, lines: true } });
  if (!inv) notFound();
  const [suppliers, parts, dupVins] = await Promise.all([
    prisma.supplier.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, gstin: true } }),
    prisma.partsAndAccessories.findMany({ orderBy: { name: "asc" }, select: { id: true, sku: true, name: true } }),
    prisma.vehicleInventory.findMany({ where: { chassisNo: { in: inv.lines.map((l) => l.chassisNo).filter((c): c is string => !!c) }, purchaseInvoiceId: { not: id } }, select: { chassisNo: true } }),
  ]);
  const lines: WbLine[] = inv.lines.map((l) => ({
    kind: l.kind, description: l.description, hsnCode: l.hsnCode ?? "", quantity: l.quantity.toString(), unitPrice: l.unitPrice.toFixed(2),
    discount: l.discount.toFixed(2), taxableValue: l.taxableValue.toFixed(2), gstRate: l.gstRate.toString(), cgst: l.cgst.toFixed(2), sgst: l.sgst.toFixed(2), igst: l.igst.toFixed(2),
    model: l.model ?? "", variant: l.variant ?? "", color: l.color ?? "", chassisNo: l.chassisNo ?? "", engineNo: l.engineNo ?? "", engineCc: l.engineCc?.toString() ?? "",
    fuelType: l.fuelType ?? "PETROL", partId: l.partId ?? "", matchedConfidence: l.matchedConfidence?.toString() ?? "", exShowroomPrice: "",
  }));
  return (
    <div>
      <PageTitle title={`Verify bill ${inv.invoiceNumber}`} subtitle={`${inv.sourceType === "TVS_OEM" ? "TVS Motor OEM" : "Local supplier"} · ${inv.supplier?.name ?? "Unknown supplier"}`} />
      <Workbench
        id={inv.id} status={inv.verificationStatus} imageUrls={inv.imageUrls} warnings={inv.ocrWarnings} suppliers={suppliers} parts={parts}
        duplicateVins={dupVins.map((d) => d.chassisNo)}
        header={{ invoiceNumber: inv.invoiceNumber, invoiceDate: inv.invoiceDate.toISOString().slice(0, 10), supplierId: inv.supplierId ?? "", itcEligible: inv.itcEligible }}
        initialLines={lines}
      />
    </div>
  );
}
