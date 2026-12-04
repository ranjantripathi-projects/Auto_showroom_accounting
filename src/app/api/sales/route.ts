import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/server/http";
import { createSale } from "@/server/sales";
import { currentUser } from "@/server/auth";

export const runtime = "nodejs";

export const POST = route(async (req: NextRequest) => {
  const user = await currentUser();
  const body = await req.json();
  // Only the owner may override the Section 269ST cash warning.
  if (user?.role !== "OWNER" && body && typeof body === "object") { body.acknowledge269ST = false; delete body.manualInvoiceNumber; }
  const { sale, computed } = await createSale(body, user?.name ?? "unknown");
  return NextResponse.json({ id: sale.id, invoiceNumber: sale.invoiceNumber, grandTotal: sale.grandTotal, flags: computed.flags }, { status: 201 });
});
