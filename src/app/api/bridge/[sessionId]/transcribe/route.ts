import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/server/http";
import { requireSession } from "@/server/bridge";
import { SttNotConfigured, transcribe } from "@/server/stt";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Token-scoped STT for the phone (the phone has no desktop credentials). */
export const POST = route(async (req: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) => {
  const { sessionId } = await params;
  await requireSession(sessionId);
  const audio = (await req.formData()).get("audio");
  if (!(audio instanceof File)) throw new Error("audio file missing");
  try {
    return NextResponse.json({ text: await transcribe(audio) });
  } catch (e) {
    if (e instanceof SttNotConfigured) return NextResponse.json({ error: e.message }, { status: 501 });
    throw e;
  }
});
