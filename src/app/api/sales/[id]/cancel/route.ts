import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/server/http";
import { cancelSale } from "@/server/sales";

export const runtime = "nodejs";

export const POST = route(async (_req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const s = await cancelSale(id);
  return NextResponse.json({ id: s.id, status: s.status });
});
