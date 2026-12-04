import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { route } from "@/server/http";

export const runtime = "nodejs";

/** /api/search?kind=vehicles&q=apache | 123456 (chassis suffix)   /api/search?kind=parts&q=helmet | barcode */
export const GET = route(async (req: NextRequest) => {
  const kind = req.nextUrl.searchParams.get("kind");
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (kind === "vehicles") {
    const suffix = /^[A-Za-z0-9]{6}$/.test(q) && /\d/.test(q);
    const rows = await prisma.vehicleInventory.findMany({
      where: { status: "IN_STOCK", ...(q ? (suffix ? { chassisNo: { endsWith: q.toUpperCase() } } : { model: { contains: q, mode: "insensitive" } }) : {}) },
      orderBy: { stockInDate: "asc" }, take: 30,
      select: { id: true, chassisNo: true, engineNo: true, model: true, variant: true, color: true, fuelType: true, engineCc: true, gstRate: true, hsnCode: true, exShowroomPrice: true, stockInDate: true },
    });
    return NextResponse.json(rows);
  }
  if (kind === "parts") {
    const rows = await prisma.partsAndAccessories.findMany({
      where: q ? { OR: [{ barcode: q }, { sku: { equals: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] } : {},
      take: 30, orderBy: { name: "asc" },
      select: { id: true, sku: true, barcode: true, name: true, category: true, hsnCode: true, gstRate: true, defaultSellPrice: true, currentStockQty: true },
    });
    return NextResponse.json(rows);
  }
  if (kind === "suppliers") {
    return NextResponse.json(await prisma.supplier.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, gstin: true, category: true } }));
  }
  return NextResponse.json({ error: "kind must be vehicles | parts | suppliers" }, { status: 400 });
});
