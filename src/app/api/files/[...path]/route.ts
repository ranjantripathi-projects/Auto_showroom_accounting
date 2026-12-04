import { type NextRequest } from "next/server";
import { route } from "@/server/http";
import { readUpload } from "@/server/storage";

export const runtime = "nodejs";

export const GET = route(async (_req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) => {
  const { path } = await params;
  const { data, type } = await readUpload(path);
  return new Response(new Uint8Array(data), { headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" } });
});
