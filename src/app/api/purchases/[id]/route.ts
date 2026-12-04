import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { route } from "@/server/http";
import { rejectPurchase, verifyPurchase } from "@/server/purchases";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  const p = await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id }, include: { supplier: true, lines: { include: { part: true } } } });
  return NextResponse.json(p);
});

/** Save workbench edits and mark VERIFIED (creates vehicles / stock-in with WAC). */
export const PUT = route(async (req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  return NextResponse.json(await verifyPurchase(id, await req.json()));
});

export const DELETE = route(async (_req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await rejectPurchase(id);
  return NextResponse.json({ ok: true });
});
