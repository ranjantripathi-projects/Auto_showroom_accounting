/* Realistic demo data for a fictional TVS dealership in Lucknow (UP, state code 09).
 * All GSTINs are synthetic (valid checksum, not real registrations). Run: npm run db:seed */
import { PrismaClient, type PartCategory } from "@prisma/client";
import { gstinCheckChar } from "../src/lib/gst/gstin";
import { DEFAULT_HSN_RATES, vehicleVariantKey } from "../src/lib/gst/rates";
import { D, r2 } from "../src/lib/money";
import { createSale, previewSale, type CreateSaleInput } from "../src/server/sales";

const prisma = new PrismaClient();
const G = (first14: string) => first14 + gstinCheckChar(first14);

let seed = 20261205;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const VIN_CH = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
const vin = () => "MD626" + Array.from({ length: 12 }, () => VIN_CH[Math.floor(rnd() * VIN_CH.length)]).join("");
const engine = (p: string) => p + Array.from({ length: 7 }, () => VIN_CH[Math.floor(rnd() * 33)]).join("").replace(/[^A-Z0-9]/g, "7");

const MODELS = [
  { model: "Apache RTR 160 4V", variant: "Dual Disc BT", cc: 159.7, fuel: "PETROL" as const, colors: ["Racing Red", "Matte Black", "Pearl White"], exShowroom: 129990, enginePfx: "AE4" },
  { model: "Raider 125", variant: "SX Disc", cc: 124.8, fuel: "PETROL" as const, colors: ["Fiery Yellow", "Wicked Black", "Striking Red"], exShowroom: 92990, enginePfx: "RD1" },
  { model: "Jupiter 110", variant: "Disc SXC", cc: 113.3, fuel: "PETROL" as const, colors: ["Starlight Blue", "Titanium Grey", "Dawn Orange"], exShowroom: 79990, enginePfx: "JP1" },
  { model: "Ntorq 125", variant: "Race XP", cc: 124.8, fuel: "PETROL" as const, colors: ["Nardo Grey", "Stealth Black"], exShowroom: 89990, enginePfx: "NT1" },
  { model: "iQube S", variant: "3.4 kWh", cc: null, fuel: "EV" as const, colors: ["Titanium Grey Matte", "Lucid Yellow"], exShowroom: 119990, enginePfx: "IQM" },
  { model: "Ronin", variant: "TD", cc: 225.9, fuel: "PETROL" as const, colors: ["Galactic Grey", "Dawn Orange"], exShowroom: 159990, enginePfx: "RN2" },
  { model: "XL100", variant: "Heavy Duty i-Touch", cc: 99.7, fuel: "PETROL" as const, colors: ["Mineral Purple", "Beaver Brown"], exShowroom: 47990, enginePfx: "XL1" },
  { model: "Apache RTR 310", variant: "Arsenal Black", cc: 312.12, fuel: "PETROL" as const, colors: ["Arsenal Black", "Fury Yellow"], exShowroom: 259990, enginePfx: "AR3" },
];

const PARTS: { sku: string; name: string; brand: string; category: PartCategory; hsn: string; cost: number; mrp: number; qty: number; barcode?: string; aliases?: string[] }[] = [
  { sku: "HLM-STD-THN-BK-L", name: "Studds Thunder Helmet Black L", brand: "Studds", category: "HELMET", hsn: "6506", cost: 920, mrp: 1350, qty: 70, barcode: "8901234500011", aliases: ["STUDDS THUNDER BLK L"] },
  { sku: "HLM-STD-NJA-RD-M", name: "Studds Ninja Elite Helmet Red M", brand: "Studds", category: "HELMET", hsn: "6506", cost: 780, mrp: 1150, qty: 9, barcode: "8901234500028" },
  { sku: "HLM-SBD-SBA1-BK", name: "Steelbird SBA-1 Helmet Matt Black", brand: "Steelbird", category: "HELMET", hsn: "6506", cost: 1050, mrp: 1599, qty: 6, barcode: "8901234500035" },
  { sku: "HLM-VEG-CRX-WH", name: "Vega Crux Open Face Helmet White", brand: "Vega", category: "HELMET", hsn: "6506", cost: 640, mrp: 950, qty: 3 },
  { sku: "BAG-TVS-TANK-01", name: "TVS Tank Bag Magnetic 12L", brand: "TVS", category: "BIKE_BAG", hsn: "4202", cost: 1250, mrp: 1990, qty: 5, barcode: "8901234500042" },
  { sku: "BAG-VIA-SADL-30", name: "Viaterra Saddle Bag 30L", brand: "Viaterra", category: "BIKE_BAG", hsn: "4202", cost: 2900, mrp: 4200, qty: 2 },
  { sku: "BAT-EXI-12V-5AH", name: "Exide Xplore 12V 5Ah Battery", brand: "Exide", category: "BATTERY", hsn: "8507", cost: 1480, mrp: 2150, qty: 8 },
  { sku: "BAT-AMR-12V-9AH", name: "Amaron Pro Bike Rider 12V 9Ah", brand: "Amaron", category: "BATTERY", hsn: "8507", cost: 2150, mrp: 3050, qty: 4 },
  { sku: "OIL-TRU4-1L", name: "TVS Tru4 Premium 10W30 Engine Oil 1L", brand: "TVS", category: "LUBRICANT", hsn: "2710", cost: 330, mrp: 480, qty: 60, barcode: "8901234500059" },
  { sku: "OIL-TRU4-SCTR-800", name: "TVS Tru4 Scooter Oil 800ml", brand: "TVS", category: "LUBRICANT", hsn: "2710", cost: 260, mrp: 385, qty: 45 },
  { sku: "SP-BRK-PAD-APC", name: "Brake Pad Set Front – Apache", brand: "TVS Genuine", category: "SPARE_PART", hsn: "8714", cost: 410, mrp: 620, qty: 20 },
  { sku: "SP-CHN-SPR-KIT", name: "Chain Sprocket Kit – Raider/Apache", brand: "TVS Genuine", category: "SPARE_PART", hsn: "8714", cost: 1350, mrp: 1980, qty: 7 },
  { sku: "SP-AIR-FLT-JUP", name: "Air Filter Element – Jupiter", brand: "TVS Genuine", category: "SPARE_PART", hsn: "8714", cost: 145, mrp: 230, qty: 30 },
  { sku: "SP-SPK-PLG-NGK", name: "Spark Plug NGK CPR8EA-9", brand: "NGK", category: "SPARE_PART", hsn: "8714", cost: 110, mrp: 180, qty: 40 },
  { sku: "SP-CLT-PLT-RDR", name: "Clutch Plate Set – Raider", brand: "TVS Genuine", category: "SPARE_PART", hsn: "8714", cost: 690, mrp: 1050, qty: 6 },
  { sku: "ACC-SEAT-CVR-UNI", name: "Seat Cover Universal Premium", brand: "Local", category: "ACCESSORY", hsn: "8714", cost: 220, mrp: 450, qty: 60 },
  { sku: "ACC-CRSH-GRD-APC", name: "Crash Guard – Apache RTR", brand: "TVS", category: "ACCESSORY", hsn: "8714", cost: 980, mrp: 1650, qty: 40 },
  { sku: "ACC-SAREE-GRD-JUP", name: "Saree Guard – Jupiter/Ntorq", brand: "TVS", category: "ACCESSORY", hsn: "8714", cost: 310, mrp: 550, qty: 40 },
  { sku: "ACC-MOB-HLD-01", name: "Mobile Holder with USB Charger", brand: "Local", category: "ACCESSORY", hsn: "8714", cost: 380, mrp: 699, qty: 2 },
];

const CUSTOMERS = ["Amit Verma", "Pooja Srivastava", "Rahul Yadav", "Neha Mishra", "Sandeep Gupta", "Farhan Ali", "Kavita Singh", "Deepak Tiwari", "Anjali Pandey", "Mohd. Imran", "Rohit Saxena", "Sunita Devi"];
const phone = () => "9" + String(Math.floor(rnd() * 1e9)).padStart(9, "0");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  console.log("Resetting demo data…");
  await prisma.$transaction([
    prisma.auditLog.deleteMany(), prisma.saleLineItem.deleteMany(), prisma.salesInvoice.deleteMany(), prisma.stockMovement.deleteMany(),
    prisma.purchaseLineItem.deleteMany(), prisma.vehicleInventory.deleteMany(), prisma.purchaseInvoice.deleteMany(), prisma.partsAndAccessories.deleteMany(),
    prisma.supplier.deleteMany(), prisma.invoiceSequence.deleteMany(), prisma.filedPeriod.deleteMany(), prisma.bridgeSession.deleteMany(), prisma.hsnRate.deleteMany(),
  ]);

  const demoSettings = {
      legalName: "Gomti Wheels Private Limited", tradeName: "Gomti TVS (Demo Dealership)", gstin: G("09AAKCG4821M1Z"), stateCode: "09", stateName: "Uttar Pradesh",
      address: "Plot 14, Kanpur Road, Alambagh, Lucknow 226005", phone: "0522-4000000", financialYear: "2026-27",
      vehicleInvoicePrefix: "VS", sparesInvoicePrefix: "SP", serviceInvoicePrefix: "JC",
  };
  await prisma.showroomSettings.upsert({ where: { id: 1 }, update: demoSettings, create: demoSettings });
  await prisma.hsnRate.createMany({ data: DEFAULT_HSN_RATES.map((r) => ({ code: r.code, description: r.description, rate: r.rate, uqc: r.uqc, isService: !!r.isService, variantKey: r.variantKey ?? null })) });

  const oem = await prisma.supplier.create({ data: { name: "TVS Motor Company Ltd", gstin: G("33AAACT2356D1Z"), stateCode: "33", category: "TVS_OEM", phone: "044-28332115" } });
  const helmetSup = await prisma.supplier.create({ data: { name: "Awadh Helmet House", gstin: G("09ABFPA7314K1Z"), stateCode: "09", category: "HELMETS_ACCESSORIES", phone: "9415012345" } });
  const sparesSup = await prisma.supplier.create({ data: { name: "Lucknow Auto Spares & Lubes", gstin: G("09AEXPL5521R1Z"), stateCode: "09", category: "SPARES_LOCAL", phone: "9839098390" } });
  await prisma.supplier.create({ data: { name: "Shakti Roadways (Transport)", gstin: G("09AAJFS9087N1Z"), stateCode: "09", category: "LOGISTICS" } });

  const rates = await prisma.hsnRate.findMany({ where: { code: "8711" } });

  // ── Parts (opening stock through a verified local purchase so WAC & ledger are consistent)
  const partRows = [];
  for (const p of PARTS) {
    partRows.push(await prisma.partsAndAccessories.create({
      data: { sku: p.sku, barcode: p.barcode ?? null, name: p.name, brand: p.brand, category: p.category, hsnCode: p.hsn, gstRate: 18,
        avgPurchaseCost: p.cost, defaultSellPrice: p.mrp, currentStockQty: p.qty, lowStockThreshold: p.category === "LUBRICANT" ? 12 : 3, aliases: p.aliases ?? [] },
    }));
  }
  for (const [sup, cats, no] of [[helmetSup, ["HELMET", "BIKE_BAG"], "AHH/26-27/0871"], [sparesSup, ["SPARE_PART", "LUBRICANT", "BATTERY", "ACCESSORY"], "LAS/2627/1145"]] as const) {
    const lines = partRows.filter((p) => (cats as readonly string[]).includes(p.category));
    const taxable = lines.reduce((a, p) => a.plus(D(p.avgPurchaseCost).mul(D(p.currentStockQty))), D(0));
    const half = r2(taxable.mul(0.09));
    const inv = await prisma.purchaseInvoice.create({
      data: {
        invoiceNumber: no, invoiceDate: new Date(Date.UTC(2026, 8, 18)), supplierId: sup.id, sourceType: "LOCAL_MULTI_SUPPLIER", imageUrls: [],
        taxableTotal: taxable, cgst: half, sgst: half, grandTotal: taxable.plus(half).plus(half), verificationStatus: "VERIFIED", verifiedAt: new Date(),
        lines: { create: lines.map((p) => { const t = D(p.avgPurchaseCost).mul(D(p.currentStockQty)); const h = r2(t.mul(0.09)); return { kind: "PART" as const, description: p.name, hsnCode: p.hsnCode, quantity: p.currentStockQty, unitPrice: p.avgPurchaseCost, taxableValue: t, gstRate: 18, cgst: h, sgst: h, partId: p.id }; }) },
      },
    });
    await prisma.stockMovement.createMany({ data: lines.map((p) => ({ partId: p.id, movementType: "PURCHASE_IN" as const, quantity: p.currentStockQty, unitCost: p.avgPurchaseCost, referenceInvoiceId: inv.id, timestamp: new Date(Date.UTC(2026, 8, 18)) })) });
  }

  // ── Vehicles: 4 TVS OEM dispatch invoices (inter-state from Tamil Nadu → IGST)
  const vehicles = [];
  const dispatches = [new Date(Date.UTC(2026, 8, 12)), new Date(Date.UTC(2026, 9, 6)), new Date(Date.UTC(2026, 10, 3)), new Date(Date.UTC(2026, 10, 24))];
  for (const [di, date] of dispatches.entries()) {
    const picks = MODELS.flatMap((m) => Array.from({ length: m.model === "Apache RTR 310" ? (di % 2) : 2 + (di % 2) }, () => m));
    const freightPer = 1450;
    const lineData = picks.map((m) => {
      const rate = Number(rates.find((r) => r.variantKey === vehicleVariantKey(m.fuel, m.cc))!.rate);
      const exTaxable = r2(D(m.exShowroom).mul(100).div(100 + rate));
      const cost = r2(exTaxable.mul(rnd() * 0.02 + 0.905)); // ~9% dealer margin
      return { m, rate, cost, igst: r2(cost.mul(rate).div(100)), chassis: vin(), engineNo: engine(m.enginePfx), color: pick(m.colors) };
    });
    const freight = D(freightPer * lineData.length);
    const taxable = lineData.reduce((a, l) => a.plus(l.cost), D(0)).plus(freight);
    const igst = lineData.reduce((a, l) => a.plus(l.igst), D(0)).plus(r2(freight.mul(0.18)));
    const inv = await prisma.purchaseInvoice.create({
      data: {
        invoiceNumber: `TVSM/HSR/${26270410 + di * 37}`, invoiceDate: date, supplierId: oem.id, sourceType: "TVS_OEM", imageUrls: [],
        taxableTotal: taxable, igst, freight, grandTotal: taxable.plus(igst), verificationStatus: "VERIFIED", verifiedAt: date,
        lines: {
          create: [
            ...lineData.map((l) => ({ kind: "VEHICLE" as const, description: `${l.m.model} / ${l.m.variant} / ${l.color}`, hsnCode: "8711", quantity: 1, unitPrice: l.cost, taxableValue: l.cost, gstRate: l.rate, igst: l.igst, model: l.m.model, variant: l.m.variant, color: l.color, chassisNo: l.chassis, engineNo: l.engineNo, engineCc: l.m.cc ? Math.round(l.m.cc) : null, fuelType: l.m.fuel })),
            { kind: "FREIGHT" as const, description: "Freight & transit insurance", hsnCode: "996511", quantity: 1, unitPrice: freight, taxableValue: freight, gstRate: 18, igst: r2(freight.mul(0.18)) },
          ],
        },
      },
    });
    for (const l of lineData) {
      vehicles.push(await prisma.vehicleInventory.create({
        data: { chassisNo: l.chassis, engineNo: l.engineNo, model: l.m.model, variant: l.m.variant, color: l.color, engineCc: l.m.cc ? Math.round(l.m.cc) : null, fuelType: l.m.fuel,
          hsnCode: "8711", gstRate: l.rate, purchaseInvoiceId: inv.id, basePurchaseCost: l.cost, freightPdiCost: freightPer, inputIgst: l.igst, exShowroomPrice: l.m.exShowroom, stockInDate: date },
      }));
    }
  }

  // ── Sales (through the real billing service, so GST, numbering, stock & profit are authoritative)
  const findPart = async (sku: string) => prisma.partsAndAccessories.findUniqueOrThrow({ where: { sku } });
  const helmet = await findPart("HLM-STD-THN-BK-L"), seatCover = await findPart("ACC-SEAT-CVR-UNI"), crash = await findPart("ACC-CRSH-GRD-APC"), saree = await findPart("ACC-SAREE-GRD-JUP");
  const oil = await findPart("OIL-TRU4-1L"), plug = await findPart("SP-SPK-PLG-NGK"), pad = await findPart("SP-BRK-PAD-APC"), airf = await findPart("SP-AIR-FLT-JUP");

  const pay = async (input: Parameters<typeof previewSale>[0] & { payments: Record<string, string | number> }, mode: "upi" | "finance" | "mixed") => {
    const pv = await previewSale({ ...input, payments: { cash: 0, upi: 0, bank: 0, finance: 0 } });
    const total = pv.grandTotal;
    const payments = mode === "upi" ? { upi: total.toFixed(2) } : mode === "finance" ? { cash: "25000", finance: total.minus(25000).toFixed(2) } : { cash: "15000", upi: total.minus(15000).toFixed(2) };
    return createSale({ ...input, payments });
  };

  const planned: { date: string; run: () => Promise<unknown> }[] = [];
  const plannedIds = new Set<string>();
  let sold = 0;
  for (const v of vehicles) {
    if (rnd() > 0.62) continue;
    const day = new Date(Math.max(v.stockInDate.getTime() + (3 + Math.floor(rnd() * 20)) * 86_400_000, 0));
    if (day > new Date(Date.UTC(2026, 11, 4))) continue;
    const isScooter = /Jupiter|Ntorq|iQube/.test(v.model);
    const lines: CreateSaleInput["lines"] = [
      { lineType: "VEHICLE", vehicleId: v.id, unitPrice: String(v.exShowroomPrice), discount: String(pick([0, 0, 1000, 1500, 2500])) },
      { lineType: "PART_OR_ACCESSORY", partId: helmet.id, quantity: 1, unitPrice: "1350" },
      { lineType: "PART_OR_ACCESSORY", partId: isScooter ? saree.id : crash.id, quantity: 1, unitPrice: isScooter ? "550" : "1650", discount: "100" },
      ...(rnd() > 0.5 ? [{ lineType: "PART_OR_ACCESSORY" as const, partId: seatCover.id, quantity: 1, unitPrice: "450" }] : []),
      { lineType: "RTO_PASS_THROUGH", unitPrice: String(Math.round(Number(v.exShowroomPrice) * (v.fuelType === "EV" ? 0.01 : 0.1)) + 600) },
      { lineType: "INSURANCE_PASS_THROUGH", unitPrice: String(v.fuelType === "EV" ? 5200 : 6800 + Math.floor(rnd() * 1500)) },
    ];
    const input = { category: "VEHICLE_SALE", invoiceDate: isoDay(day), customerName: pick(CUSTOMERS), customerPhone: phone(), placeOfSupply: "09", lines, payments: {}, financierName: "TVS Credit Services" } as never;
    const mode = pick(["upi", "finance", "finance", "mixed"] as const);
    planned.push({ date: isoDay(day), run: () => pay(input, mode) });
    plannedIds.add(v.id);
    sold++;
  }

  // Corporate fleet B2B sale (delivery company buying 2 XL100s)
  const xl = vehicles.filter((v) => v.model === "XL100" && !plannedIds.has(v.id) && v.stockInDate < new Date(Date.UTC(2026, 10, 18))).slice(0, 2);
  if (xl.length === 2) {
    const fleet = { category: "VEHICLE_SALE", invoiceDate: "2026-11-18", customerName: "QuickDrop Logistics Pvt Ltd", customerPhone: "9876501234", customerGstin: G("09AABCQ7781L1Z"),
      placeOfSupply: "09", lines: xl.map((v) => ({ lineType: "VEHICLE" as const, vehicleId: v.id, unitPrice: String(v.exShowroomPrice), discount: "1200" })), payments: {} } as never;
    planned.push({ date: "2026-11-18", run: () => pay(fleet, "upi") });
  }

  // Spares counter & workshop job cards across Sep–Dec
  for (let i = 0; i < 46; i++) {
    const day = new Date(Date.UTC(2026, 8, 20) + Math.floor(rnd() * 75) * 86_400_000);
    const job = rnd() > 0.45;
    const lines: CreateSaleInput["lines"] = job
      ? [
          { lineType: "SERVICE_LABOR", description: pick(["Periodic service – 3rd free (paid labour)", "General service labour", "Brake overhaul labour", "Chain cleaning & adjustment"]), quantity: 1, unitPrice: String(pick([350, 450, 550, 250])) },
          { lineType: "PART_OR_ACCESSORY", partId: pick([oil, oil, plug, airf]).id, quantity: 1, unitPrice: "480" },
          ...(rnd() > 0.6 ? [{ lineType: "PART_OR_ACCESSORY" as const, partId: pad.id, quantity: 1, unitPrice: "620" }] : []),
        ]
      : [{ lineType: "PART_OR_ACCESSORY", partId: pick([oil, plug, airf, seatCover]).id, quantity: 1 + Math.floor(rnd() * 2), unitPrice: "385" }];
    const input = { category: job ? "WORKSHOP_JOB_CARD" : "SPARES_COUNTER", invoiceDate: isoDay(day), customerName: pick(CUSTOMERS), customerPhone: phone(), placeOfSupply: "09",
        vehicleRegNo: job ? `UP32${pick(["AB", "KX", "MT", "HZ"])}${1000 + Math.floor(rnd() * 8999)}` : undefined, lines, payments: {} } as never;
    const mode = pick(["upi", "mixed"] as const);
    planned.push({ date: isoDay(day), run: () => pay(input, mode) });
  }

  // GST rule 46: invoice numbers must run consecutively in date order
  planned.sort((a, b) => a.date.localeCompare(b.date));
  for (const p of planned) {
    try { await p.run(); } catch (e) { console.warn(`skip sale on ${p.date}:`, (e as Error).message); }
  }

  // One pending OEM bill + one pending local bill (to exercise the health check)
  await prisma.purchaseInvoice.create({ data: { invoiceNumber: "SB-2211", invoiceDate: new Date(Date.UTC(2026, 11, 2)), supplierId: helmetSup.id, sourceType: "LOCAL_MULTI_SUPPLIER", imageUrls: [], taxableTotal: 9200, cgst: 828, sgst: 828, grandTotal: 10856, ocrWarnings: ["Low-confidence read: \"Studds Thunder Hlmt Blk L\""] } });

  console.log(`Seeded: ${vehicles.length} vehicles (${sold + 2} sold), ${PARTS.length} SKUs, ${await prisma.salesInvoice.count()} invoices.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
