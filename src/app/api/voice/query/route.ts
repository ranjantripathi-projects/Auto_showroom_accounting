import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { route } from "@/server/http";
import { answer } from "@/server/voice";

export const runtime = "nodejs";

export const POST = route(async (req: NextRequest) => {
  const { text } = z.object({ text: z.string().min(2).max(500) }).parse(await req.json());
  return NextResponse.json(await answer(text));
});
