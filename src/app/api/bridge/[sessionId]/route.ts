import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { publish, requireSession, subscribe, type BridgeEvent } from "@/server/bridge";
import { route } from "@/server/http";
import { answer } from "@/server/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ sessionId: string }> };

/** Desktop subscribes via Server-Sent Events. */
export const GET = route(async (req: NextRequest, { params }: Ctx) => {
  const { sessionId } = await params;
  const session = await requireSession(sessionId);
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const send = (e: BridgeEvent) => controller.enqueue(enc.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      controller.enqueue(enc.encode(`retry: 3000\n\n`));
      if (session.mobileConnected) send({ type: "MOBILE_CONNECTED", at: new Date().toISOString() });
      const unsub = subscribe(sessionId, send);
      const ping = setInterval(() => send({ type: "PING", at: new Date().toISOString() }), 20_000);
      req.signal.addEventListener("abort", () => { clearInterval(ping); unsub(); try { controller.close(); } catch { /* closed */ } });
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
});

const MobileMsg = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello") }),
  z.object({ type: z.literal("voice"), text: z.string().min(2).max(500) }),
]);

/** Mobile companion → desktop messages (pairing hello, voice questions). */
export const POST = route(async (req: NextRequest, { params }: Ctx) => {
  const { sessionId } = await params;
  const s = await requireSession(sessionId);
  const msg = MobileMsg.parse(await req.json());
  const at = new Date().toISOString();

  if (msg.type === "hello") {
    await prisma.bridgeSession.update({ where: { id: s.id }, data: { mobileConnected: true } });
    await publish(sessionId, { type: "MOBILE_CONNECTED", at });
    return NextResponse.json({ ok: true });
  }
  await prisma.bridgeSession.update({ where: { id: s.id }, data: { activeMode: "VOICE_MIC" } });
  await publish(sessionId, { type: "VOICE_TRANSCRIPT", at, text: msg.text });
  const result = await answer(msg.text);
  await publish(sessionId, { type: "VOICE_RESULT", at: new Date().toISOString(), result });
  return NextResponse.json(result);
});
