import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/server/http";
import { SttNotConfigured, transcribe } from "@/server/stt";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (req: NextRequest) => {
  const audio = (await req.formData()).get("audio");
  if (!(audio instanceof File)) throw new Error("audio file missing");
  try {
    return NextResponse.json({ text: await transcribe(audio) });
  } catch (e) {
    if (e instanceof SttNotConfigured) return NextResponse.json({ error: e.message }, { status: 501 });
    throw e;
  }
});
