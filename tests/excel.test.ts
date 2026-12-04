import { describe, expect, it, vi } from "vitest";
vi.mock("../src/server/db", () => ({ prisma: {}, getSettings: async () => ({ stateCode: "09" }) }));
vi.mock("../src/server/registerImport", () => ({ matchChassis: async () => ({ status: "NOT_FOUND" }) }));
vi.mock("../src/server/purchases", () => ({ parseMoney: (v: unknown) => new (require("decimal.js"))(String(v ?? "0").replace(/[₹,\s]/g, "") || 0), createOrReuse: vi.fn(), findOrCreateSupplier: vi.fn() }));
import { dateOf, readSheet, registerDraftFromExcel, template } from "../src/server/excelImport";

describe("Excel import", () => {
  it("templates: upload sheet is empty, examples on sheet 2 round-trip with normalised headers", async () => {
    expect(readSheet(template("purchases"))).toHaveLength(0);
    const XLSX = await import("xlsx");
    const wb = XLSX.read(template("purchases"));
    const second = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(second, wb.Sheets[wb.SheetNames[1]], "x");
    const rows = readSheet(XLSX.write(second, { type: "buffer", bookType: "xlsx" }) as Buffer);
    expect(rows).toHaveLength(3);
    expect(rows[0].billno).toBe("TVSM/12345");
    expect(rows[0]["gst%"]).toBe(18);
    expect(rows[2].itemtype).toBe("PART");
  });
  it("parses Indian dates and Excel serials", () => {
    expect(dateOf("15-11-2026")).toBe("2026-11-15");
    expect(dateOf("5/1/26")).toBe("2026-01-05");
    expect(dateOf(46341)).toBe("2026-11-15");
  });
  it("register draft splits payment and cleans phone", async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(template("register"));
    const only = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(only, wb.Sheets[wb.SheetNames[1]], "x");
    const { rows } = await registerDraftFromExcel(XLSX.write(only, { type: "buffer", bookType: "xlsx" }) as Buffer);
    expect(rows[0]).toMatchObject({ billNo: "1234", phone: "9876543210", totalPaid: "98500.00", cash: "25000.00", finance: "73500.00", rto: "9200.00" });
  });
});
