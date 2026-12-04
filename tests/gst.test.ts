import { describe, expect, it } from "vitest";
import { gstinCheckChar, validateGstin } from "../src/lib/gst/gstin";
import { computeInvoice, formatInvoiceNumber, financialYearOf, isValidInvoiceNumber } from "../src/lib/gst/invoiceMath";
import { buildGstr1Json, buildGstr1Workbook, computeGstr3b, runHealthCheck, setOffLiability, type ExportInvoice } from "../src/lib/gst/gstExportEngine";
import { D } from "../src/lib/money";
import { defaultVehicleRate } from "../src/lib/gst/rates";
import * as XLSX from "xlsx";

const ctx = { sellerStateCode: "09", b2clThreshold: 100000, tcsVehicleThreshold: 1000000, tcsRate: 1, cashLimit269ST: 200000 };
const mkGstin = (first14: string) => first14 + gstinCheckChar(first14);

describe("GSTIN", () => {
  it("accepts a known valid GSTIN and rejects a bad checksum", () => {
    expect(validateGstin("27AAPFU0939F1ZV").valid).toBe(true);
    expect(validateGstin("27AAPFU0939F1ZX").valid).toBe(false);
    expect(validateGstin("99AAPFU0939F1ZV").valid).toBe(false);
  });
});

describe("rates", () => {
  it("applies GST 2.0 vehicle slabs", () => {
    expect(defaultVehicleRate("PETROL", 159.7)).toBe(18);
    expect(defaultVehicleRate("PETROL", 350)).toBe(18);
    expect(defaultVehicleRate("PETROL", 450)).toBe(40);
    expect(defaultVehicleRate("EV", null)).toBe(5);
  });
});

describe("invoice math", () => {
  it("vehicle deal: inclusive price, pass-throughs excluded from GST & profit, intra-state split", () => {
    const inv = computeInvoice(
      [
        { lineType: "VEHICLE", description: "Apache RTR 160 4V", hsnSac: "8711", quantity: 1, unitPrice: 123900, discount: 2000, gstRate: 18, priceIncludesTax: true, unitCost: 93000 },
        { lineType: "PART_OR_ACCESSORY", description: "Helmet", hsnSac: "6506", quantity: 1, unitPrice: 1180, gstRate: 18, priceIncludesTax: true, unitCost: 650 },
        { lineType: "RTO_PASS_THROUGH", description: "RTO", quantity: 1, unitPrice: 11850, gstRate: 0 },
        { lineType: "INSURANCE_PASS_THROUGH", description: "Insurance", quantity: 1, unitPrice: 7400, gstRate: 0 },
      ],
      { ...ctx, placeOfSupply: "09", payments: { upi: 0, finance: 0, cash: 0, bank: 0 } },
    );
    expect(inv.interState).toBe(false);
    expect(inv.lines[0].taxableValue.toFixed(2)).toBe("103305.08"); // 121900/1.18
    expect(inv.lines[0].cgst.toFixed(2)).toBe("9297.46");
    expect(inv.lines[0].igst.toFixed(2)).toBe("0.00");
    expect(inv.passThroughTotal.toFixed(2)).toBe("19250.00");
    expect(inv.saleType).toBe("B2CS");
    expect(inv.netProfit.toFixed(2)).toBe(D("103305.08").minus(93000).plus(D("1000.00").minus(650)).toFixed(2));
    expect(inv.grandTotal.toFixed(0)).toBe("142330");
    expect(inv.flags.some((f) => f.code === "PAYMENT_MISMATCH")).toBe(true);
  });

  it("flags 269ST cash and TCS 206C(1F), classifies inter-state B2CL above ₹1 lakh", () => {
    const inv = computeInvoice(
      [{ lineType: "VEHICLE", description: "Superbike", hsnSac: "8711", quantity: 1, unitPrice: 900000, gstRate: 40, unitCost: 800000 }],
      { ...ctx, placeOfSupply: "07", payments: { cash: 250000, finance: 1010000 + 12600 - 250000 } },
    );
    expect(inv.interState).toBe(true);
    expect(inv.lines[0].igst.toFixed(2)).toBe("360000.00");
    expect(inv.saleType).toBe("B2CL");
    expect(inv.tcsAmount.toFixed(2)).toBe("12600.00");
    expect(inv.flags.map((f) => f.code)).toContain("SEC_269ST_CASH");
    expect(inv.flags.map((f) => f.code)).toContain("TCS_206C_1F");
  });

  it("B2B with valid GSTIN; invoice numbering ≤16 chars", () => {
    const g = mkGstin("09AABCT1234Q1Z");
    const inv = computeInvoice([{ lineType: "SERVICE_LABOR", description: "Service", hsnSac: "998729", quantity: 1, unitPrice: 500, gstRate: 18 }], { ...ctx, placeOfSupply: "09", customerGstin: g, payments: { upi: 590 } });
    expect(inv.saleType).toBe("B2B");
    expect(inv.flags.length).toBe(0);
    const no = formatInvoiceNumber("VS", financialYearOf(new Date(Date.UTC(2026, 11, 5))), 42);
    expect(no).toBe("VS/2627/00042");
    expect(isValidInvoiceNumber("ABCDEFGHIJKLMNOPQ")).toBe(false);
  });
});

describe("GSTR-1 / 3B", () => {
  const g = mkGstin("09AABCT1234Q1Z");
  const invs: ExportInvoice[] = [
    { invoiceNumber: "VS/2627/00001", invoiceDate: new Date(Date.UTC(2026, 10, 3)), customerName: "Ravi", customerGstin: null, placeOfSupply: "09", saleType: "B2CS", status: "ISSUED", gstInvoiceValue: 118,
      lines: [{ lineType: "VEHICLE", hsnSac: "8711", description: "Jupiter", quantity: 1, gstRate: 18, taxableValue: 100, cgst: 9, sgst: 9, igst: 0 },
              { lineType: "RTO_PASS_THROUGH", hsnSac: null, description: "RTO", quantity: 1, gstRate: 0, taxableValue: 0, cgst: 0, sgst: 0, igst: 0, totalAmount: 5000 }] },
    { invoiceNumber: "SP/2627/00001", invoiceDate: new Date(Date.UTC(2026, 10, 4)), customerName: "Fleet Co", customerGstin: g, placeOfSupply: "09", saleType: "B2B", status: "ISSUED", gstInvoiceValue: 236,
      lines: [{ lineType: "PART_OR_ACCESSORY", hsnSac: "8714", description: "Brake pad", quantity: 2, gstRate: 18, taxableValue: 100, cgst: 9, sgst: 9, igst: 0 },
              { lineType: "SERVICE_LABOR", hsnSac: "998729", description: "Labour", quantity: 1, gstRate: 18, taxableValue: 100, cgst: 9, sgst: 9, igst: 0 }] },
    { invoiceNumber: "SP/2627/00002", invoiceDate: new Date(Date.UTC(2026, 10, 5)), customerName: "X", customerGstin: null, placeOfSupply: "07", saleType: "B2CL", status: "ISSUED", gstInvoiceValue: 210000,
      lines: [{ lineType: "VEHICLE", hsnSac: "8711", description: "iQube", quantity: 1, gstRate: 5, taxableValue: 200000, cgst: 0, sgst: 0, igst: 10000 }] },
    { invoiceNumber: "SP/2627/00003", invoiceDate: new Date(Date.UTC(2026, 10, 6)), customerName: "Y", customerGstin: null, placeOfSupply: "09", saleType: "B2CS", status: "CANCELLED", gstInvoiceValue: 50, lines: [] },
  ];

  it("builds schema-shaped GSTR-1 JSON", () => {
    const j = buildGstr1Json({ gstin: "09AAAAA0000A1Z5", stateCode: "09", legalName: "X" }, "112026", invs) as any;
    expect(j.fp).toBe("112026");
    expect(j.b2b[0].ctin).toBe(g);
    expect(j.b2b[0].inv[0].idt).toBe("04-11-2026");
    expect(j.b2b[0].inv[0].itms).toHaveLength(1); // two lines at 18% merged
    expect(j.b2b[0].inv[0].itms[0].itm_det.txval).toBe(200);
    expect(j.b2cl[0].pos).toBe("07");
    expect(j.b2cs).toEqual([{ sply_ty: "INTRA", pos: "09", typ: "OE", rt: 18, txval: 100, camt: 9, samt: 9, csamt: 0 }]);
    const sac = j.hsn.hsn_b2b.find((h: any) => h.hsn_sc === "998729");
    expect(sac.uqc).toBe("NA");
    expect(sac.qty).toBe(0);
    expect(j.hsn.hsn_b2c.map((h: any) => h.hsn_sc).sort()).toEqual(["8711", "8711"]);
    const sp = j.doc_issue.doc_det[0].docs.find((d: any) => d.from.startsWith("SP"));
    expect(sp).toMatchObject({ from: "SP/2627/00001", to: "SP/2627/00003", totnum: 3, cancel: 1, net_issue: 2 });
  });

  it("builds the Offline Tool workbook with required sheets", () => {
    const buf = buildGstr1Workbook({ gstin: "09AAAAA0000A1Z5", stateCode: "09", legalName: "X" }, "112026", invs);
    const wb = XLSX.read(buf);
    expect(wb.SheetNames).toEqual(["b2b", "b2cl", "b2cs", "cdnr", "hsn(b2b)", "hsn(b2c)", "docs"]);
    const b2b = XLSX.utils.sheet_to_json<any[]>(wb.Sheets.b2b, { header: 1 });
    expect(b2b[3][0]).toBe("GSTIN/UIN of Recipient");
    expect(b2b[4][5]).toBe("09-Uttar Pradesh");
  });

  it("health check catches bad GSTIN and long invoice numbers", () => {
    const bad: ExportInvoice[] = [{ ...invs[1], invoiceNumber: "SPARES/2026-27/000001", customerGstin: "09AABCT1234Q1ZZ" }];
    const issues = runHealthCheck("112026", bad, { pendingPurchaseBills: [{ invoiceNumber: "P1", supplier: "S" }], periodLocked: false });
    const codes = issues.map((i) => i.code);
    expect(codes).toContain("INVOICE_NO_FORMAT");
    expect(codes).toContain("INVALID_BUYER_GSTIN");
    expect(codes).toContain("PURCHASE_PENDING_REVIEW");
  });

  it("3B set-off follows Rule 88A ordering and never crosses CGST↔SGST", () => {
    const r = setOffLiability({ igst: D(100), cgst: D(500), sgst: D(500) }, { igst: D(400), cgst: D(100), sgst: D(600) });
    // IGST credit: 100 to IGST, then 300 routed to CGST shortfall (400 short)
    expect(r.igstCreditUsed.cgst.toNumber()).toBe(300);
    expect(r.cashPayable.cgst.toNumber()).toBe(100);
    expect(r.cashPayable.sgst.toNumber()).toBe(0);
    expect(r.carryForward.sgst.toNumber()).toBe(100);
    const s = computeGstr3b(invs, [{ igst: 0, cgst: 10, sgst: 10, itcEligible: true }, { igst: 0, cgst: 1000, sgst: 1000, itcEligible: false }]);
    expect(s.outward.taxable.toNumber()).toBe(200300);
    expect(s.nonGstPassThrough.toNumber()).toBe(5000);
    expect(s.cashPayable.cgst.toNumber()).toBe(17);
    expect(s.cashPayable.igst.toNumber()).toBe(10000);
  });
});
