import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/server/http";
import { purchasesFromExcel } from "@/server/excelImport";

export const runtime = "nodejs";

/** Excel (one row per bill line) → one PENDING_REVIEW purchase bill per bill number, checked in the workbench. */
export const POST = route(async (req: NextRequest) => {
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) throw new Error("Choose an Excel file");
  if (file.size > 5 * 1024 * 1024) throw new Error("Excel file is larger than 5 MB");
  return NextResponse.json(await purchasesFromExcel(Buffer.from(await file.arrayBuffer())));
});
