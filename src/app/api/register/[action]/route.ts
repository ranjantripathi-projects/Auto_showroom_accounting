import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { route } from "@/server/http";
import { requireOwner } from "@/server/auth";
import { saveUploads } from "@/server/storage";
import { draftFromImages, importRows, matchChassis } from "@/server/registerImport";
import { registerDraftFromExcel } from "@/server/excelImport";

export const runtime = "nodejs";
export const maxDuration = 120;

/** excel: register spreadsheet → editable draft rows · parse: register photos → editable draft rows · match: re-check chassis numbers · import: save rows as sales */
export const POST = route(async (req: NextRequest, { params }: { params: Promise<{ action: string }> }) => {
  const { action } = await params;
  const owner = await requireOwner();
  if (action === "parse") {
    const files = (await req.formData()).getAll("files").filter((f): f is File => f instanceof File);
    if (files.length > 10) throw new Error("Max 10 pages at a time");
    const { images } = await saveUploads(files);
    return NextResponse.json(await draftFromImages(images));
  }
  if (action === "excel") {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw new Error("Choose an Excel file");
    return NextResponse.json(await registerDraftFromExcel(Buffer.from(await file.arrayBuffer())));
  }
  if (action === "match") {
    const { chassis } = z.object({ chassis: z.array(z.string()).max(200) }).parse(await req.json());
    return NextResponse.json(await Promise.all(chassis.map(matchChassis)));
  }
  if (action === "import") {
    const { rows } = (await req.json()) as { rows: unknown };
    return NextResponse.json(await importRows(rows, owner.name));
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 404 });
});
