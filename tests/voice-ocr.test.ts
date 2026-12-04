import { describe, expect, it } from "vitest";
import { ruleBasedIntent } from "../src/lib/voice/normalize";
import { bestSkuMatch } from "../src/lib/ocr/matching";
import { rupeesInWords } from "../src/lib/amountInWords";
import { validateOem } from "../src/lib/ocr/tvsOemParser";

const now = new Date(Date.UTC(2026, 11, 5));

describe("Hinglish intent parser", () => {
  it("profit by model this month", () => {
    const i = ruleBasedIntent("Is mahine Apache RTR 160 aur Jupiter pe kitna net profit hua?", now);
    expect(i.intent).toBe("PROFIT");
    expect(i.period.preset).toBe("THIS_MONTH");
    expect(i.models).toEqual(["Apache RTR 160", "Jupiter"]);
    expect(i.language).toBe("hinglish");
  });
  it("today's collection", () => {
    const i = ruleBasedIntent("Aaj total cash collection aur UPI kitna aaya?", now);
    expect(i.intent).toBe("COLLECTION");
    expect(i.period.preset).toBe("TODAY");
    expect(i.paymentModes).toEqual(["CASH", "UPI"]);
  });
  it("stock of helmets and Ntorq", () => {
    const i = ruleBasedIntent("Stock mein kitne helmet aur N torq bache hain?", now);
    expect(i.intent).toBe("STOCK");
    expect(i.models).toEqual(["Ntorq"]);
    expect(i.itemKeywords).toEqual(["helmet"]);
  });
  it("named month GST payable", () => {
    const i = ruleBasedIntent("October ka net GST payable batao", now);
    expect(i.intent).toBe("GST_PAYABLE");
    expect(i.period).toEqual({ preset: "MONTH", month: 10, year: 2026 });
  });
  it("Devanagari input", () => {
    const i = ruleBasedIntent("इस महीने अपाचे पे कितना मुनाफा हुआ", now);
    expect(i.intent).toBe("PROFIT");
    expect(i.language).toBe("hindi");
    expect(i.models).toEqual(["Apache"]);
  });
  it("English", () => {
    expect(ruleBasedIntent("How many vehicles sold last month", now)).toMatchObject({ intent: "SALES", language: "english", period: { preset: "LAST_MONTH" } });
  });
});

describe("SKU fuzzy matching", () => {
  const skus = [
    { id: "1", sku: "HLM-STD-THN-BK-L", name: "Studds Thunder Helmet Black L", aliases: [] },
    { id: "2", sku: "BAG-TVS-TANK-01", name: "TVS Tank Bag Magnetic 12L", aliases: [] },
    { id: "3", sku: "OIL-TRU4-1L", name: "TVS Tru4 Premium 10W30 Engine Oil 1L", aliases: [] },
  ];
  it("matches messy local-bill descriptions", () => {
    expect(bestSkuMatch("STUDS THUNDER HLMT BLK L", skus)?.candidate.id).toBe("1");
    expect(bestSkuMatch("TVS Tank Bag", skus)?.candidate.id).toBe("2");
    expect(bestSkuMatch("Tru4 10w30 1 ltr", skus)?.candidate.id).toBe("3");
    expect(bestSkuMatch("Exide battery 12V", skus)).toBeNull();
  });
});

describe("misc", () => {
  it("amount in words (Indian system)", () => {
    expect(rupeesInWords(142330)).toBe("Rupees One Lakh Forty Two Thousand Three Hundred Thirty Only");
    expect(rupeesInWords("12600.50")).toBe("Rupees Twelve Thousand Six Hundred and Fifty Paise Only");
  });
  it("OEM validation flags bad VINs and non-reconciling totals", () => {
    const v = validateOem({
      supplierName: "TVS", supplierGstin: null, invoiceNumber: "X", invoiceDate: "01-11-2026", placeOfSupplyStateCode: "09",
      vehicles: [{ model: "Jupiter", variant: null, color: null, chassisNo: "MD626OI1234567890", engineNo: "JP1ABCDEF", engineCc: 113, fuelType: "PETROL", hsnCode: "8711", quantity: 1, baseUnitPrice: 60000, tradeDiscount: null, taxableValue: 60000, gstRate: 18, cgst: null, sgst: null, igst: 10800 }],
      parts: [], freightCharges: null, transitInsurance: null, freightGstRate: null, taxableTotal: 65000, cgstTotal: null, sgstTotal: null, igstTotal: 10800, grandTotal: 75800, pageCount: 1, warnings: [],
    });
    expect(v.invalidChassis).toEqual(["MD626OI1234567890"]);
    expect(v.warnings.some((w) => w.includes("reconcile"))).toBe(true);
  });
});
