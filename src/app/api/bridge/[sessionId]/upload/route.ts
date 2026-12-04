import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { publish, requireSession } from "@/server/bridge";
import { route } from "@/server/http";
import { saveUploads } from "@/server/storage";
import { ingestPurchase } from "@/server/purchases";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Mobile camera capture → storage → Vision OCR → PENDING_REVIEW purchase → live push to desktop. */
export const POST = route(async (req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) => {
  const { sessionId } = await params;
  const s = await requireSession(sessionId);
  const form = await req.formData();
  const sourceType = form.get("sourceType") === "TVS_OEM" ? "TVS_OEM" : "LOCAL_MULTI_SUPPLIER";
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length > 10) throw new Error("Max 10 pages per batch");

  await prisma.bridgeSession.update({ where: { id: s.id }, data: { activeMode: "CAMERA_SCAN" } });
  await publish(sessionId, { type: "UPLOAD_STARTED", at: new Date().toISOString(), pages: files.length, sourceType });
  try {
    const { urls, images } = await saveUploads(files);
    const results = await ingestPurchase({ sourceType, images, urls, bridgeSessionId: s.id });
    const ids = results.map((r) => r.id);
    await publish(sessionId, { type: "PURCHASE_PARSED", at: new Date().toISOString(), purchaseIds: ids, warnings: results.flatMap((r) => r.warnings) });
    return NextResponse.json({ purchaseIds: ids, results });
  } catch (e) {
    await publish(sessionId, { type: "PARSE_FAILED", at: new Date().toISOString(), error: e instanceof Error ? e.message : "Parse failed" });
    throw e;
  }
});
