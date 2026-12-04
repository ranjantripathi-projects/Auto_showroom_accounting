import { z } from "zod";

/** Money as string or number from the model → normalised later through decimal.js. */
const money = z.union([z.number(), z.string()]).describe("Amount in INR as printed, without currency symbol");
const moneyOpt = money.nullable();

export const TvsOemVehicleLine = z.object({
  model: z.string().describe("TVS model name, e.g. 'Apache RTR 160 4V', 'Jupiter 110', 'iQube S'"),
  variant: z.string().nullable(),
  color: z.string().nullable(),
  chassisNo: z.string().describe("17-char VIN / chassis number exactly as printed"),
  engineNo: z.string().nullable().describe("Engine / motor number; EVs may print motor number"),
  engineCc: z.number().nullable().describe("Displacement in cc if printed or known; null for EV"),
  fuelType: z.enum(["PETROL", "EV"]),
  hsnCode: z.string().describe("HSN, normally 8711"),
  quantity: z.number().default(1),
  baseUnitPrice: money,
  tradeDiscount: moneyOpt,
  taxableValue: money,
  gstRate: z.number().describe("Total GST % on the line (CGST+SGST or IGST)"),
  cgst: moneyOpt,
  sgst: moneyOpt,
  igst: moneyOpt,
});

export const TvsOemPartLine = z.object({
  partNumber: z.string().nullable(),
  description: z.string(),
  hsnCode: z.string().nullable(),
  quantity: z.number(),
  unitPrice: money,
  discount: moneyOpt,
  taxableValue: money,
  gstRate: z.number(),
  cgst: moneyOpt,
  sgst: moneyOpt,
  igst: moneyOpt,
});

export const TvsOemInvoice = z.object({
  supplierName: z.string(),
  supplierGstin: z.string().nullable(),
  invoiceNumber: z.string(),
  invoiceDate: z.string().describe("Invoice date as DD-MM-YYYY"),
  placeOfSupplyStateCode: z.string().nullable(),
  vehicles: z.array(TvsOemVehicleLine),
  parts: z.array(TvsOemPartLine),
  freightCharges: moneyOpt,
  transitInsurance: moneyOpt,
  freightGstRate: z.number().nullable(),
  taxableTotal: money,
  cgstTotal: moneyOpt,
  sgstTotal: moneyOpt,
  igstTotal: moneyOpt,
  grandTotal: money,
  pageCount: z.number().nullable(),
  warnings: z.array(z.string()).describe("Anything illegible, ambiguous, or not reconciling"),
});
export type TvsOemInvoice = z.infer<typeof TvsOemInvoice>;

export const LocalSupplierLine = z.object({
  description: z.string().describe("Item description exactly as printed, e.g. 'Studds Thunder Helmet Black L'"),
  brand: z.string().nullable(),
  category: z.enum(["HELMET", "BIKE_BAG", "SPARE_PART", "LUBRICANT", "ACCESSORY", "BATTERY"]),
  hsnCode: z.string().nullable(),
  quantity: z.number(),
  unit: z.string().nullable(),
  unitPrice: money,
  discount: moneyOpt,
  taxableValue: money,
  gstRate: z.number().nullable(),
  cgst: moneyOpt,
  sgst: moneyOpt,
  igst: moneyOpt,
  confidence: z.number().min(0).max(1).describe("Your confidence this row was read correctly"),
});

export const LocalSupplierBill = z.object({
  supplierName: z.string(),
  supplierGstin: z.string().nullable(),
  supplierPhone: z.string().nullable(),
  supplierStateCode: z.string().nullable(),
  invoiceNumber: z.string(),
  invoiceDate: z.string().describe("DD-MM-YYYY"),
  billFormat: z.enum(["PRINTED", "THERMAL", "HANDWRITTEN", "MIXED"]),
  lines: z.array(LocalSupplierLine),
  taxableTotal: money,
  cgstTotal: moneyOpt,
  sgstTotal: moneyOpt,
  igstTotal: moneyOpt,
  roundOff: moneyOpt,
  grandTotal: money,
  warnings: z.array(z.string()),
});
export const LocalSupplierBatch = z.object({ bills: z.array(LocalSupplierBill).min(1) });
export type LocalSupplierBill = z.infer<typeof LocalSupplierBill>;
