import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/server/http";
import { saveUploads } from "@/server/storage";
import { ingestPurchase } from "@/server/purchases";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Desktop drag-and-drop upload. */
export const POST = route(async (req: NextRequest) => {
  const form = await req.formData();
  const sourceType = form.get("sourceType") === "TVS_OEM" ? "TVS_OEM" : "LOCAL_MULTI_SUPPLIER";
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length > 10) throw new Error("Max 10 pages per batch");
  const { urls, images } = await saveUploads(files);
  const results = await ingestPurchase({ sourceType, images, urls });
  return NextResponse.json({ purchaseIds: results.map((r) => r.id), results });
});
