import { z } from "zod";
import { Prisma, type PartCategory, type SupplierCategory } from "@prisma/client";
import { prisma, audit } from "./db";
import { D, Decimal, r2 } from "@/lib/money";
import { parseLooseDate, periodOf, istToday } from "@/lib/dates";
import { normalizeGstin, validateGstin } from "@/lib/gst/gstin";
import { vehicleVariantKey } from "@/lib/gst/rates";
import { parseTvsOemInvoice } from "@/lib/ocr/tvsOemParser";
import { parseLocalSupplierBills } from "@/lib/ocr/localSupplierParser";
import { bestSkuMatch, similarity } from "@/lib/ocr/matching";
import type { VisionImage } from "@/lib/ocr/claudeVision";

/** "1,23,900.50" / "₹ 1180" / 1180 → Decimal */
export const parseMoney = (v: unknown): Decimal => {
  if (v === null || v === undefined || v === "") return new Decimal(0);
  const s = String(v).replace(/[₹,\s]|Rs\.?/gi, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return new Decimal(0);
  return r2(s);
};

export async function findOrCreateSupplier(name: string, gstinRaw: string | null, category: SupplierCategory, phone?: string | null, stateCode?: string | null) {
  const gstin = normalizeGstin(gstinRaw);
  const validGstin = gstin && validateGstin(gstin).valid ? gstin : null;
  if (validGstin) {
    const existing = await prisma.supplier.findUnique({ where: { gstin: validGstin } });
    if (existing) return existing;
  } else {
    const all = await prisma.supplier.findMany({ where: { category }, select: { id: true, name: true } });
    const best = all.map((s) => ({ s, score: similarity(s.name, name) })).sort((a, b) => b.score - a.score)[0];
    if (best && best.score > 0.75) return prisma.supplier.findUniqueOrThrow({ where: { id: best.s.id } });
  }
  return prisma.supplier.create({
    data: { name, gstin: validGstin, category, phone: phone ?? null, stateCode: validGstin?.slice(0, 2) ?? stateCode ?? null },
  });
}

const categoryForSupplier = (cats: PartCategory[]): SupplierCategory =>
  cats.every((c) => c === "HELMET" || c === "BIKE_BAG" || c === "ACCESSORY") ? "HELMETS_ACCESSORIES" : "SPARES_LOCAL";

export async function createOrReuse(data: Prisma.PurchaseInvoiceUncheckedCreateInput) {
  const dup = data.supplierId
    ? await prisma.purchaseInvoice.findUnique({ where: { supplierId_invoiceNumber: { supplierId: data.supplierId, invoiceNumber: data.invoiceNumber } } })
    : null;
  if (dup) return { id: dup.id, duplicate: true };
  const created = await prisma.purchaseInvoice.create({ data });
  return { id: created.id, duplicate: false };
}

export async function ingestPurchase(opts: { sourceType: "TVS_OEM" | "LOCAL_MULTI_SUPPLIER"; images: VisionImage[]; urls: string[]; bridgeSessionId?: string }) {
  const results: { id: string; duplicate: boolean; warnings: string[] }[] = [];

  if (opts.sourceType === "TVS_OEM") {
    const { data, validation } = await parseTvsOemInvoice(opts.images);
    const supplier = await findOrCreateSupplier(data.supplierName || "TVS Motor Company Ltd", data.supplierGstin, "TVS_OEM");
    const chassis = data.vehicles.map((v) => v.chassisNo.replace(/\s/g, "").toUpperCase());
    const existing = await prisma.vehicleInventory.findMany({ where: { chassisNo: { in: chassis } }, select: { chassisNo: true } });
    const warnings = [...validation.warnings, ...existing.map((e) => `Duplicate VIN ${e.chassisNo} already in inventory`)];
    const lines: Prisma.PurchaseLineItemCreateWithoutPurchaseInvoiceInput[] = [
      ...data.vehicles.map((v) => ({
        kind: "VEHICLE" as const, description: [v.model, v.variant, v.color].filter(Boolean).join(" / "), hsnCode: v.hsnCode || "8711",
        quantity: new Decimal(1), unitPrice: parseMoney(v.baseUnitPrice), discount: parseMoney(v.tradeDiscount), taxableValue: parseMoney(v.taxableValue),
        gstRate: D(v.gstRate), cgst: parseMoney(v.cgst), sgst: parseMoney(v.sgst), igst: parseMoney(v.igst),
        model: v.model, variant: v.variant, color: v.color, chassisNo: v.chassisNo.replace(/\s/g, "").toUpperCase(),
        engineNo: v.engineNo?.replace(/\s/g, "").toUpperCase() ?? null, engineCc: v.engineCc ? Math.round(v.engineCc) : null, fuelType: v.fuelType,
      })),
      ...data.parts.map((p) => ({
        kind: "PART" as const, description: [p.partNumber, p.description].filter(Boolean).join(" · "), hsnCode: p.hsnCode ?? "8714",
        quantity: D(p.quantity), unitPrice: parseMoney(p.unitPrice), discount: parseMoney(p.discount), taxableValue: parseMoney(p.taxableValue),
        gstRate: D(p.gstRate), cgst: parseMoney(p.cgst), sgst: parseMoney(p.sgst), igst: parseMoney(p.igst),
      })),
    ];
    const freight = parseMoney(data.freightCharges).plus(parseMoney(data.transitInsurance));
    if (freight.gt(0)) {
      const rate = D(data.freightGstRate ?? 18);
      lines.push({ kind: "FREIGHT", description: "Freight / transit insurance", hsnCode: "996511", quantity: new Decimal(1), unitPrice: freight, taxableValue: freight, gstRate: rate });
    }
    const date = parseLooseDate(data.invoiceDate) ?? istToday();
    results.push({
      ...(await createOrReuse({
        invoiceNumber: data.invoiceNumber, invoiceDate: date, supplierId: supplier.id, sourceType: "TVS_OEM", imageUrls: opts.urls,
        rawOcrJson: data as unknown as Prisma.InputJsonValue, ocrWarnings: warnings,
        taxableTotal: parseMoney(data.taxableTotal), cgst: parseMoney(data.cgstTotal), sgst: parseMoney(data.sgstTotal), igst: parseMoney(data.igstTotal),
        freight, grandTotal: parseMoney(data.grandTotal), bridgeSessionId: opts.bridgeSessionId ?? null,
        lines: { create: lines } as never,
      })),
      warnings,
    });
    return results;
  }

  const bills = await parseLocalSupplierBills(opts.images);
  const parts = await prisma.partsAndAccessories.findMany({ select: { id: true, sku: true, name: true, aliases: true } });
  for (const { data, warnings } of bills) {
    const supplier = await findOrCreateSupplier(data.supplierName, data.supplierGstin, categoryForSupplier(data.lines.map((l) => l.category)), data.supplierPhone, data.supplierStateCode);
    const lines = data.lines.map((l) => {
      const match = bestSkuMatch(`${l.brand ?? ""} ${l.description}`, parts);
      return {
        kind: "PART" as const, description: l.description, hsnCode: l.hsnCode, quantity: D(l.quantity),
        unitPrice: parseMoney(l.unitPrice), discount: parseMoney(l.discount), taxableValue: parseMoney(l.taxableValue),
        gstRate: D(l.gstRate ?? 18), cgst: parseMoney(l.cgst), sgst: parseMoney(l.sgst), igst: parseMoney(l.igst),
        partId: match?.candidate.id ?? null, matchedConfidence: match ? new Decimal(match.score.toFixed(3)) : null,
      };
    });
    const gstOk = !!data.supplierGstin && validateGstin(data.supplierGstin).valid;
    results.push({
      ...(await createOrReuse({
        invoiceNumber: data.invoiceNumber, invoiceDate: parseLooseDate(data.invoiceDate) ?? istToday(), supplierId: supplier.id,
        sourceType: "LOCAL_MULTI_SUPPLIER", imageUrls: opts.urls, rawOcrJson: data as unknown as Prisma.InputJsonValue, ocrWarnings: warnings,
        taxableTotal: parseMoney(data.taxableTotal), cgst: parseMoney(data.cgstTotal), sgst: parseMoney(data.sgstTotal), igst: parseMoney(data.igstTotal),
        grandTotal: parseMoney(data.grandTotal), itcEligible: gstOk, bridgeSessionId: opts.bridgeSessionId ?? null,
        lines: { create: lines } as never,
      })),
      warnings,
    });
  }
  return results;
}

// ───────────────────────── Verification (workbench save) ─────────────────────────

const dec = z.union([z.string(), z.number()]).transform((v) => parseMoney(v));
export const VerifyLine = z.object({
  kind: z.enum(["VEHICLE", "PART", "FREIGHT", "OTHER"]),
  description: z.string().min(1),
  hsnCode: z.string().regex(/^\d{4,8}$/).nullable(),
  quantity: z.union([z.string(), z.number()]).transform((v) => D(v)),
  unitPrice: dec, discount: dec.prefault(0), taxableValue: dec, gstRate: z.union([z.string(), z.number()]).transform((v) => D(v)),
  cgst: dec.prefault(0), sgst: dec.prefault(0), igst: dec.prefault(0),
  model: z.string().nullish(), variant: z.string().nullish(), color: z.string().nullish(),
  chassisNo: z.string().nullish(), engineNo: z.string().nullish(), engineCc: z.number().nullish(), fuelType: z.enum(["PETROL", "EV"]).nullish(),
  partId: z.string().nullish(),
  newSku: z.object({ sku: z.string().min(2), name: z.string().min(2), category: z.enum(["HELMET", "BIKE_BAG", "SPARE_PART", "LUBRICANT", "ACCESSORY", "BATTERY"]), defaultSellPrice: dec, barcode: z.string().nullish() }).nullish(),
  exShowroomPrice: dec.nullish(),
});
export const VerifyInput = z.object({
  invoiceNumber: z.string().min(1).max(40),
  invoiceDate: z.string(),
  supplierId: z.string(),
  itcEligible: z.boolean(),
  lines: z.array(VerifyLine).min(1),
});

export async function verifyPurchase(id: string, raw: unknown) {
  const input = VerifyInput.parse(raw);
  const date = parseLooseDate(input.invoiceDate);
  if (!date) throw new Error("Invalid invoice date");
  const locked = await prisma.filedPeriod.findUnique({ where: { period: periodOf(date) } });
  if (locked?.status === "FILED") throw new Error(`Period ${periodOf(date)} is locked as FILED`);

  return prisma.$transaction(async (tx) => {
    const inv = await tx.purchaseInvoice.findUniqueOrThrow({ where: { id } });
    if (inv.verificationStatus === "VERIFIED") throw new Error("Purchase already verified");
    const rates = await tx.hsnRate.findMany({ where: { code: "8711" } });

    const vehicles = input.lines.filter((l) => l.kind === "VEHICLE");
    const freightTotal = input.lines.filter((l) => l.kind === "FREIGHT").reduce((a, l) => a.plus(l.taxableValue), new Decimal(0));
    const freightPerVehicle = vehicles.length ? r2(freightTotal.div(vehicles.length)) : new Decimal(0);

    await tx.purchaseLineItem.deleteMany({ where: { purchaseInvoiceId: id } });
    let taxable = new Decimal(0), cgst = new Decimal(0), sgst = new Decimal(0), igst = new Decimal(0);

    for (const l of input.lines) {
      taxable = taxable.plus(l.taxableValue); cgst = cgst.plus(l.cgst); sgst = sgst.plus(l.sgst); igst = igst.plus(l.igst);
      let partId = l.partId ?? null;

      if (l.kind === "VEHICLE") {
        const chassis = (l.chassisNo ?? "").replace(/\s/g, "").toUpperCase();
        if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(chassis)) throw new Error(`Invalid chassis number "${chassis}"`);
        if (await tx.vehicleInventory.findUnique({ where: { chassisNo: chassis } })) throw new Error(`Duplicate VIN ${chassis} already in stock`);
        const fuel = l.fuelType ?? "PETROL";
        const rateRow = rates.find((r) => r.variantKey === vehicleVariantKey(fuel, l.engineCc));
        const inputTax = l.cgst.plus(l.sgst).plus(l.igst);
        await tx.vehicleInventory.create({
          data: {
            chassisNo: chassis, engineNo: (l.engineNo ?? "").toUpperCase(), model: l.model ?? l.description, variant: l.variant ?? null, color: l.color ?? null,
            engineCc: l.engineCc ?? null, fuelType: fuel, hsnCode: l.hsnCode ?? "8711", gstRate: rateRow?.rate ?? l.gstRate,
            purchaseInvoiceId: id, basePurchaseCost: input.itcEligible ? l.taxableValue : l.taxableValue.plus(inputTax),
            freightPdiCost: freightPerVehicle, inputCgst: l.cgst, inputSgst: l.sgst, inputIgst: l.igst,
            exShowroomPrice: l.exShowroomPrice ?? null, stockInDate: date,
          },
        });
      }

      if (l.kind === "PART") {
        if (!partId && l.newSku) {
          const created = await tx.partsAndAccessories.create({
            data: {
              sku: l.newSku.sku.toUpperCase(), name: l.newSku.name, category: l.newSku.category, barcode: l.newSku.barcode ?? null,
              hsnCode: l.hsnCode ?? "8714", gstRate: l.gstRate, defaultSellPrice: l.newSku.defaultSellPrice, aliases: [l.description],
            },
          });
          partId = created.id;
        }
        if (!partId) throw new Error(`Line "${l.description}" is not matched to a SKU — match it or create a new SKU`);
        const part = await tx.partsAndAccessories.findUniqueOrThrow({ where: { id: partId } });
        const lineTax = l.cgst.plus(l.sgst).plus(l.igst);
        const landed = input.itcEligible ? l.taxableValue : l.taxableValue.plus(lineTax);
        const unitCost = r2(landed.div(l.quantity));
        const oldQty = D(part.currentStockQty), oldAvg = D(part.avgPurchaseCost);
        const newQty = oldQty.plus(l.quantity);
        const newAvg = newQty.gt(0) ? r2(oldQty.mul(oldAvg).plus(landed).div(newQty)) : unitCost;
        await tx.partsAndAccessories.update({
          where: { id: partId },
          data: {
            currentStockQty: newQty, avgPurchaseCost: newAvg,
            aliases: part.aliases.includes(l.description) ? undefined : { push: l.description },
          },
        });
        await tx.stockMovement.create({ data: { partId, movementType: "PURCHASE_IN", quantity: l.quantity, unitCost, referenceInvoiceId: id } });
      }

      await tx.purchaseLineItem.create({
        data: {
          purchaseInvoiceId: id, kind: l.kind, description: l.description, hsnCode: l.hsnCode, quantity: l.quantity, unitPrice: l.unitPrice,
          discount: l.discount, taxableValue: l.taxableValue, gstRate: l.gstRate, cgst: l.cgst, sgst: l.sgst, igst: l.igst,
          model: l.model ?? null, variant: l.variant ?? null, color: l.color ?? null, chassisNo: l.chassisNo?.toUpperCase() ?? null,
          engineNo: l.engineNo ?? null, engineCc: l.engineCc ?? null, fuelType: l.fuelType ?? null, partId,
        },
      });
    }

    const updated = await tx.purchaseInvoice.update({
      where: { id },
      data: {
        invoiceNumber: input.invoiceNumber, invoiceDate: date, supplierId: input.supplierId, itcEligible: input.itcEligible,
        taxableTotal: taxable, cgst, sgst, igst, freight: freightTotal, grandTotal: taxable.plus(cgst).plus(sgst).plus(igst),
        verificationStatus: "VERIFIED", verifiedAt: new Date(),
      },
    });
    await tx.auditLog.create({ data: { action: "PURCHASE_VERIFIED", entity: "PurchaseInvoice", entityId: id, detail: { lines: input.lines.length, taxable: taxable.toFixed(2) } } });
    return updated;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20_000 });
}

export async function rejectPurchase(id: string) {
  await prisma.purchaseInvoice.update({ where: { id, verificationStatus: "PENDING_REVIEW" }, data: { verificationStatus: "REJECTED" } });
  await audit("PURCHASE_REJECTED", "PurchaseInvoice", id);
}
