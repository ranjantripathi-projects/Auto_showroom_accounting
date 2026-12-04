import { describe, expect, it } from "vitest";
import { signSession, staffAllowed, verifySession } from "../src/lib/session";

describe("sessions & staff permissions", () => {
  it("signs and verifies, rejects tampering", async () => {
    const t = await signSession({ uid: "u1", name: "Suresh", role: "STAFF" });
    expect((await verifySession(t))?.role).toBe("STAFF");
    const [p, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "u1", name: "Suresh", role: "OWNER", exp: Date.now() + 1e9 })).toString("base64url");
    expect(await verifySession(`${forged}.${sig}`)).toBeNull();
    expect(await verifySession(`${p}.AAAA`)).toBeNull();
  });
  it("staff can only bill, list and print", () => {
    expect(staffAllowed("/billing", "GET")).toBe(true);
    expect(staffAllowed("/invoices", "GET")).toBe(true);
    expect(staffAllowed("/invoices/abc/print", "GET")).toBe(true);
    expect(staffAllowed("/api/sales", "POST")).toBe(true);
    expect(staffAllowed("/", "GET")).toBe(false);
    expect(staffAllowed("/gst", "GET")).toBe(false);
    expect(staffAllowed("/settings", "POST")).toBe(false);
    expect(staffAllowed("/api/sales/abc/cancel", "POST")).toBe(false);
    expect(staffAllowed("/api/voice/query", "POST")).toBe(false);
    expect(staffAllowed("/api/gst/112026/gstr1-json", "GET")).toBe(false);
  });
});
