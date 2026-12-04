import { z } from "zod";
import { Prisma, type InvoiceCategory } from "@prisma/client";
import { prisma } from "./db";
import { D, Decimal } from "@/lib/money";
import { istToday, parseLooseDate, periodOf } from "@/lib/dates";
import { computeInvoice, financialYearOf, formatInvoiceNumber, isValidInvoiceNumber, type LineInput } from "@/lib/gst/invoiceMath";
import { isValidStateCode } from "@/lib/gst/states";
import { normalizeGstin } from "@/lib/gst/gstin";
import { vehicleVariantKey } from "@/lib/gst/rates";
import { needsSetup } from "@/lib/setup";

const num = z.union([z.string(), z.number()]).transform((v) => D(String(v).replace(/,/g, "") || 0));

export const SaleLineInput = z.discriminatedUnion("lineType", [
  z.object({ lineType: z.literal("VEHICLE"), vehicleId: z.string(), unitPrice: num, discount: num.prefault(0), priceIncludesTax: z.boolean().default(true) }),
  z.object({ lineType: z.literal("PART_OR_ACCESSORY"), partId: z.string(), quantity: num, unitPrice: num, discount: num.prefault(0), priceIncludesTax: z.boolean().default(true), workshopConsume: z.boolean().default(false) }),
  z.object({ lineType: z.literal("SERVICE_LABOR"), description: z.string().min(2), quantity: num.prefault(1), unitPrice: num, discount: num.prefault(0), priceIncludesTax: z.boolean().default(false) }),
  z.object({ lineType: z.literal("RTO_PASS_THROUGH"), description: z.string().default("RTO registration & road tax (pure agent)"), unitPrice: num }),
  z.object({ lineType: z.literal("INSURANCE_PASS_THROUGH"), description: z.string().default("Third-party insurance premium (pure agent)"), unitPrice: num }),
]);
export type SaleLineInput = z.input<typeof SaleLineInput>;

export const CreateSaleInput = z.object({
  category: z.enum(["VEHICLE_SALE", "SPARES_COUNTER", "WORKSHOP_JOB_CARD"]),
  invoiceDate: z.string().optional(),
  customerName: z.string().min(2),
  customerPhone: z.string().regex(/^[6-9]\d{9}$/, "10-digit Indian mobile").optional().or(z.literal("")),
  customerGstin: z.string().optional().or(z.literal("")),
  customerAddress: z.string().optional(),
  vehicleRegNo: z.string().optional(),
  placeOfSupply: z.string().refine(isValidStateCode, "Invalid state code"),
  payments: z.object({ cash: num.prefault(0), upi: num.prefault(0), bank: num.prefault(0), finance: num.prefault(0) }),
  financierName: z.string().optional(),
  exchangeBonus: num.prefault(0),
  acknowledge269ST: z.boolean().default(false),
  /** Owner-only: record a sale already billed in the paper bill book under its original number. */
  manualInvoiceNumber: z.string().trim().max(40).optional(),
  lines: z.array(SaleLineInput).min(1),
});
export type CreateSaleInput = z.input<typeof CreateSaleInput>;

export class SaleValidationError extends Error {
  constructor(message: string, public flags: { code: string; message: string; severity: string }[]) { super(message); }
}

type Tx = Prisma.TransactionClient;

/** Resolves client lines to priced LineInputs using authoritative DB costs/rates. */
async function resolveLines(tx: Tx, lines: z.infer<typeof SaleLineInput>[]): Promise<LineInput[]> {
  const labour = await tx.hsnRate.findFirst({ where: { code: "998729" } });
  const vehicleRates = await tx.hsnRate.findMany({ where: { code: "8711" } });
  const out: LineInput[] = [];
  for (const l of lines) {
    switch (l.lineType) {
      case "VEHICLE": {
        const v = await tx.vehicleInventory.findUniqueOrThrow({ where: { id: l.vehicleId } });
        if (v.status !== "IN_STOCK") throw new Error(`Vehicle ${v.chassisNo} is ${v.status}`);
        out.push({
          lineType: "VEHICLE", vehicleId: v.id, description: `${v.model}${v.variant ? " " + v.variant : ""}${v.color ? " (" + v.color + ")" : ""} · Chassis ${v.chassisNo} · Engine ${v.engineNo}`,
          hsnSac: v.hsnCode, quantity: 1, unitPrice: l.unitPrice, discount: l.discount,
          // current master rate wins (e.g. a slab change after stock-in); fall back to the rate recorded at stock-in
          gstRate: vehicleRates.find((r) => r.variantKey === vehicleVariantKey(v.fuelType, v.engineCc))?.rate ?? v.gstRate, priceIncludesTax: l.priceIncludesTax,
          unitCost: D(v.basePurchaseCost).plus(D(v.freightPdiCost)),
        });
        break;
      }
      case "PART_OR_ACCESSORY": {
        const p = await tx.partsAndAccessories.findUniqueOrThrow({ where: { id: l.partId } });
        if (D(p.currentStockQty).lt(l.quantity)) throw new Error(`Only ${D(p.currentStockQty).toString()} × ${p.name} in stock`);
        out.push({
          lineType: "PART_OR_ACCESSORY", partId: p.id, description: p.name, hsnSac: p.hsnCode, quantity: l.quantity, unitPrice: l.unitPrice,
          discount: l.discount, gstRate: p.gstRate, priceIncludesTax: l.priceIncludesTax, unitCost: p.avgPurchaseCost,
        });
        break;
      }
      case "SERVICE_LABOR":
        out.push({ lineType: "SERVICE_LABOR", description: l.description, hsnSac: "998729", quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, gstRate: labour?.rate ?? 18, priceIncludesTax: l.priceIncludesTax, unitCost: 0 });
        break;
      default:
        out.push({ lineType: l.lineType, description: l.description, hsnSac: null, quantity: 1, unitPrice: l.unitPrice, gstRate: 0 });
    }
  }
  return out;
}

export async function previewSale(raw: unknown) {
  const input = CreateSaleInput.parse(raw);
  const settings = await prisma.showroomSettings.findUniqueOrThrow({ where: { id: 1 } });
  return prisma.$transaction(async (tx) => {
    const lines = await resolveLines(tx, input.lines);
    const priorCash = await priorCashToday(tx, input.customerPhone, parseLooseDate(input.invoiceDate) ?? istToday());
    return computeInvoice(lines, ctxFrom(settings, input, priorCash));
  });
}

async function priorCashToday(tx: Tx, phone: string | undefined, date: Date) {
  if (!phone) return new Decimal(0);
  const agg = await tx.salesInvoice.aggregate({ _sum: { cashAmount: true }, where: { customerPhone: phone, invoiceDate: date, status: "ISSUED" } });
  return D(agg._sum.cashAmount);
}

function ctxFrom(settings: Awaited<ReturnType<typeof prisma.showroomSettings.findUniqueOrThrow>>, input: z.infer<typeof CreateSaleInput>, priorCash: Decimal) {
  return {
    sellerStateCode: settings.stateCode, placeOfSupply: input.placeOfSupply, customerGstin: normalizeGstin(input.customerGstin),
    b2clThreshold: settings.b2clThreshold, tcsVehicleThreshold: settings.tcsVehicleThreshold, tcsRate: settings.tcsRate,
    cashLimit269ST: settings.cashLimit269ST, payments: input.payments, priorCashSameCustomerSameDay: priorCash,
  };
}

const PREFIX_FIELD: Record<InvoiceCategory, "vehicleInvoicePrefix" | "sparesInvoicePrefix" | "serviceInvoicePrefix"> = {
  VEHICLE_SALE: "vehicleInvoicePrefix", SPARES_COUNTER: "sparesInvoicePrefix", WORKSHOP_JOB_CARD: "serviceInvoicePrefix",
};

export async function createSale(raw: unknown, actor = "system") {
  const input = CreateSaleInput.parse(raw);
  const date = parseLooseDate(input.invoiceDate) ?? istToday();
  const period = await prisma.filedPeriod.findUnique({ where: { period: periodOf(date) } });
  if (period?.status === "FILED") throw new Error(`GST period ${periodOf(date)} is locked as FILED — issue a credit note in the open period instead`);

  return prisma.$transaction(async (tx) => {
    const settings = await tx.showroomSettings.findUniqueOrThrow({ where: { id: 1 } });
    if (needsSetup(settings)) throw new Error("The owner must enter the real showroom name, address and GSTIN in Settings before bills can be saved");
    const lines = await resolveLines(tx, input.lines);
    const priorCash = await priorCashToday(tx, input.customerPhone, date);
    const inv = computeInvoice(lines, ctxFrom(settings, input, priorCash));

    const blockers = inv.flags.filter((f) => f.severity === "BLOCKER");
    if (blockers.length) throw new SaleValidationError(blockers.map((b) => b.message).join("; "), inv.flags);
    if (inv.flags.some((f) => f.code === "SEC_269ST_CASH") && !input.acknowledge269ST) {
      throw new SaleValidationError("Section 269ST cash limit breached — move the excess to UPI/bank or acknowledge the override", inv.flags);
    }

    const fy = financialYearOf(date);
    let invoiceNumber: string;
    if (input.manualInvoiceNumber) {
      invoiceNumber = input.manualInvoiceNumber.toUpperCase();
      if (!isValidInvoiceNumber(invoiceNumber)) throw new Error(`Bill no. "${invoiceNumber}" is not valid for GST (max 16 letters/digits, only / and - allowed)`);
      const clash = await tx.salesInvoice.findFirst({ where: { financialYear: fy, invoiceNumber: { equals: invoiceNumber, mode: "insensitive" } } });
      if (clash) throw new Error(`Bill no. ${invoiceNumber} already exists for FY ${fy} — this sale may already be recorded`);
    } else {
      const seq = await tx.invoiceSequence.upsert({
        where: { category_fy: { category: input.category, fy } },
        create: { category: input.category, fy, lastNo: 1 },
        update: { lastNo: { increment: 1 } },
      });
      invoiceNumber = formatInvoiceNumber(settings[PREFIX_FIELD[input.category]], fy, seq.lastNo);
    }

    const sale = await tx.salesInvoice.create({
      data: {
        invoiceNumber, financialYear: fy, category: input.category, invoiceDate: date,
        customerName: input.customerName, customerPhone: input.customerPhone || null, customerGstin: normalizeGstin(input.customerGstin),
        customerAddress: input.customerAddress ?? null, vehicleRegNo: input.vehicleRegNo?.toUpperCase() ?? null,
        placeOfSupply: input.placeOfSupply, saleType: inv.saleType,
        cashAmount: input.payments.cash, upiAmount: input.payments.upi, bankAmount: input.payments.bank, financeAmount: input.payments.finance,
        financierName: input.financierName ?? null, exchangeBonus: input.exchangeBonus,
        taxableTotal: inv.taxableTotal, cgstTotal: inv.cgstTotal, sgstTotal: inv.sgstTotal, igstTotal: inv.igstTotal,
        gstInvoiceValue: inv.gstInvoiceValue, passThroughTotal: inv.passThroughTotal, tcsAmount: inv.tcsAmount,
        roundOff: inv.roundOff, grandTotal: inv.grandTotal, netProfit: inv.netProfit,
        complianceFlags: inv.flags.map((f) => `${f.code}: ${f.message}`),
        createdBy: actor,
        lines: {
          create: inv.lines.map((l) => ({
            lineType: l.lineType, vehicleId: l.vehicleId ?? null, partId: l.partId ?? null, description: l.description, hsnSac: l.hsnSac ?? null,
            quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, taxableValue: l.taxableValue, gstRate: l.gstRate,
            cgst: l.cgst, sgst: l.sgst, igst: l.igst, totalAmount: l.totalAmount, unitCost: l.unitCost, lineNetProfit: l.lineNetProfit,
          })),
        },
      },
    });

    const consumeFlags = new Map(input.lines.filter((l) => l.lineType === "PART_OR_ACCESSORY").map((l) => [l.partId, l.workshopConsume || input.category === "WORKSHOP_JOB_CARD"]));
    for (const l of inv.lines) {
      if (l.lineType === "VEHICLE" && l.vehicleId) {
        const r = await tx.vehicleInventory.updateMany({ where: { id: l.vehicleId, status: "IN_STOCK" }, data: { status: "SOLD" } });
        if (r.count !== 1) throw new Error("Vehicle was sold by another counter just now");
      }
      if (l.lineType === "PART_OR_ACCESSORY" && l.partId) {
        const r = await tx.partsAndAccessories.updateMany({ where: { id: l.partId, currentStockQty: { gte: l.quantity } }, data: { currentStockQty: { decrement: l.quantity } } });
        if (r.count !== 1) throw new Error(`Insufficient stock for ${l.description}`);
        await tx.stockMovement.create({
          data: { partId: l.partId, movementType: consumeFlags.get(l.partId) ? "WORKSHOP_CONSUME" : "RETAIL_SALE", quantity: l.quantity.neg(), unitCost: l.unitCost, referenceInvoiceId: sale.id },
        });
      }
    }
    await tx.auditLog.create({ data: { action: "SALE_CREATED", entity: "SalesInvoice", entityId: sale.id, actor, detail: { invoiceNumber, total: inv.grandTotal.toFixed(2), flags: inv.flags.map((f) => f.code) } } });
    return { sale, computed: inv };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20_000 });
}

export async function cancelSale(id: string) {
  return prisma.$transaction(async (tx) => {
    const sale = await tx.salesInvoice.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    if (sale.status === "CANCELLED") return sale;
    const fp = await tx.filedPeriod.findUnique({ where: { period: periodOf(sale.invoiceDate) } });
    if (fp?.status === "FILED") throw new Error("Cannot cancel an invoice in a filed period — raise a credit note");
    for (const l of sale.lines) {
      if (l.vehicleId) await tx.vehicleInventory.update({ where: { id: l.vehicleId }, data: { status: "IN_STOCK" } });
      if (l.partId) {
        await tx.partsAndAccessories.update({ where: { id: l.partId }, data: { currentStockQty: { increment: l.quantity } } });
        await tx.stockMovement.create({ data: { partId: l.partId, movementType: "ADJUSTMENT", quantity: l.quantity, unitCost: l.unitCost, referenceInvoiceId: id, note: `Cancel ${sale.invoiceNumber}` } });
      }
    }
    await tx.auditLog.create({ data: { action: "SALE_CANCELLED", entity: "SalesInvoice", entityId: id } });
    return tx.salesInvoice.update({ where: { id }, data: { status: "CANCELLED" } });
  });
}
