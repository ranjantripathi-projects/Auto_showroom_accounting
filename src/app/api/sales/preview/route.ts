import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/server/auth";
import { route } from "@/server/http";
import { previewSale } from "@/server/sales";

export const runtime = "nodejs";

/** Authoritative live preview (server costs & rates). Profit is stripped for staff accounts. */
export const POST = route(async (req: NextRequest) => {
  const inv = await previewSale(await req.json());
  const owner = (await currentUser())?.role === "OWNER";
  const lines = inv.lines.map((l) => ({
    lineType: l.lineType, description: l.description, hsnSac: l.hsnSac, quantity: l.quantity.toString(), unitPrice: l.unitPrice.toFixed(2),
    discount: l.discount.toFixed(2), gstRate: l.gstRate.toString(), taxableValue: l.taxableValue.toFixed(2), cgst: l.cgst.toFixed(2),
    sgst: l.sgst.toFixed(2), igst: l.igst.toFixed(2), totalAmount: l.totalAmount.toFixed(2), ...(owner ? { lineNetProfit: l.lineNetProfit.toFixed(2) } : {}),
  }));
  return NextResponse.json({
    lines, interState: inv.interState, saleType: inv.saleType,
    taxableTotal: inv.taxableTotal.toFixed(2), cgstTotal: inv.cgstTotal.toFixed(2), sgstTotal: inv.sgstTotal.toFixed(2), igstTotal: inv.igstTotal.toFixed(2),
    gstInvoiceValue: inv.gstInvoiceValue.toFixed(2), passThroughTotal: inv.passThroughTotal.toFixed(2), tcsAmount: inv.tcsAmount.toFixed(2),
    roundOff: inv.roundOff.toFixed(2), grandTotal: inv.grandTotal.toFixed(2), paymentDifference: inv.paymentDifference.toFixed(2),
    flags: inv.flags, owner,
    ...(owner ? { netProfit: inv.netProfit.toFixed(2), marginPct: inv.taxableTotal.isZero() ? "0" : inv.netProfit.div(inv.taxableTotal).mul(100).toFixed(1) } : {}),
  });
});
