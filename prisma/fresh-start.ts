/* Wipes ALL business data (demo or real) and leaves an empty system ready for your own showroom.
 * Keeps user accounts. Run: npm run fresh-start  — then fill Settings → Showroom with your real details. */
import { createInterface } from "node:readline/promises";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_HSN_RATES } from "../src/lib/gst/rates";
import { PLACEHOLDER_LEGAL_NAME } from "../src/lib/setup";
import { gstinCheckChar } from "../src/lib/gst/gstin";

const prisma = new PrismaClient();

async function main() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log("\n⚠  This deletes ALL invoices, purchase bills, vehicles, spares and stock history.");
  console.log("   User accounts are kept. This cannot be undone.\n");
  const answer = await rl.question('Type YES (in capitals) to continue: ');
  rl.close();
  if (answer.trim() !== "YES") { console.log("Cancelled — nothing was changed."); return; }

  await prisma.$transaction([
    prisma.auditLog.deleteMany(), prisma.saleLineItem.deleteMany(), prisma.salesInvoice.deleteMany(), prisma.stockMovement.deleteMany(),
    prisma.purchaseLineItem.deleteMany(), prisma.vehicleInventory.deleteMany(), prisma.purchaseInvoice.deleteMany(), prisma.partsAndAccessories.deleteMany(),
    prisma.supplier.deleteMany(), prisma.invoiceSequence.deleteMany(), prisma.filedPeriod.deleteMany(), prisma.bridgeSession.deleteMany(), prisma.hsnRate.deleteMany(),
  ]);
  await prisma.hsnRate.createMany({ data: DEFAULT_HSN_RATES.map((r) => ({ code: r.code, description: r.description, rate: r.rate, uqc: r.uqc, isService: !!r.isService, variantKey: r.variantKey ?? null })) });

  const now = new Date();
  const fyStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const placeholder = {
    legalName: PLACEHOLDER_LEGAL_NAME, tradeName: "Your Showroom Name", gstin: "09AAAAA0000A1Z" + gstinCheckChar("09AAAAA0000A1Z"), stateCode: "09", stateName: "Uttar Pradesh",
    address: "Your showroom address", phone: null, financialYear: `${fyStart}-${String((fyStart + 1) % 100).padStart(2, "0")}`,
    vehicleInvoicePrefix: "VS", sparesInvoicePrefix: "SP", serviceInvoicePrefix: "JC",
  };
  await prisma.showroomSettings.upsert({ where: { id: 1 }, update: placeholder, create: placeholder });
  await prisma.auditLog.create({ data: { action: "FRESH_START", entity: "System", entityId: null } });
  console.log("\n✅ Done. Start the app, sign in as owner, open Settings and enter your real showroom name, address and GSTIN.");
  console.log("   Bills cannot be saved until you do.\n");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
