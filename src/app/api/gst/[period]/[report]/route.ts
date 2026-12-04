import { NextResponse, type NextRequest } from "next/server";
import { route, PERIOD_RE } from "@/server/http";
import { exportContext, gstr3b, healthCheck, lockPeriod } from "@/server/gst";
import { buildGstr1Json, buildGstr1Workbook, gstr1FileName } from "@/lib/gst/gstExportEngine";
import { prisma } from "@/server/db";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ period: string; report: string }> };

const ser = (o: unknown) => JSON.parse(JSON.stringify(o)); // Decimal → string

export const GET = route(async (_req: NextRequest, { params }: Ctx) => {
  const { period, report } = await params;
  if (!PERIOD_RE.test(period)) throw new Error("Period must be MMYYYY");
  switch (report) {
    case "health":
      return NextResponse.json(await healthCheck(period));
    case "gstr1-json": {
      const errors = (await healthCheck(period)).filter((i) => i.severity === "ERROR");
      if (errors.length) return NextResponse.json({ error: "Fix health-check errors before export", issues: errors }, { status: 422 });
      const ctx = await exportContext(period);
      const json = buildGstr1Json(ctx.settings, period, ctx.invoices);
      return new Response(JSON.stringify(json), {
        headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${gstr1FileName(ctx.settings.gstin, period)}"` },
      });
    }
    case "gstr1-excel": {
      const ctx = await exportContext(period);
      const buf = buildGstr1Workbook(ctx.settings, period, ctx.invoices);
      return new Response(new Uint8Array(buf), {
        headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="GSTR1_Offline_${period}.xlsx"` },
      });
    }
    case "gstr3b":
      return NextResponse.json(ser(await gstr3b(period)));
    case "status":
      return NextResponse.json((await prisma.filedPeriod.findUnique({ where: { period } })) ?? { period, status: "OPEN" });
    default:
      return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  }
});

export const POST = route(async (_req: NextRequest, { params }: Ctx) => {
  const { period, report } = await params;
  if (report !== "lock" || !PERIOD_RE.test(period)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(await lockPeriod(period, "owner"));
});
