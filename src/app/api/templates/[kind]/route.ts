import { type NextRequest } from "next/server";
import { route } from "@/server/http";
import { template } from "@/server/excelImport";

export const runtime = "nodejs";

export const GET = route(async (_req: NextRequest, { params }: { params: Promise<{ kind: string }> }) => {
  const { kind } = await params;
  if (kind !== "register" && kind !== "purchases") return new Response("Not found", { status: 404 });
  const name = kind === "register" ? "Sales_Register_Template.xlsx" : "Purchase_Bills_Template.xlsx";
  return new Response(new Uint8Array(template(kind)), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"` },
  });
});
