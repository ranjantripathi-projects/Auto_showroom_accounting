"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Loader2, Smartphone, X } from "lucide-react";
import { Badge, Button } from "./ui";

type Status = "idle" | "waiting" | "connected" | "uploading" | "error";

/** Opens a pairing session, renders a QR and listens on SSE for phone uploads / voice answers. */
export function QrPairModal() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [log, setLog] = useState<string[]>([]);
  const esRef = useRef<EventSource | null>(null);

  const add = (m: string) => setLog((l) => [`${new Date().toLocaleTimeString("en-IN")} · ${m}`, ...l].slice(0, 6));

  const pair = async () => {
    setOpen(true); setStatus("waiting"); setLog([]);
    const res = await fetch("/api/bridge", { method: "POST" });
    const { token, url } = (await res.json()) as { token: string; url: string };
    setUrl(url);
    esRef.current?.close();
    const es = new EventSource(`/api/bridge/${token}`);
    esRef.current = es;
    es.addEventListener("MOBILE_CONNECTED", () => { setStatus("connected"); add("Phone connected"); });
    es.addEventListener("UPLOAD_STARTED", (e) => { const d = JSON.parse((e as MessageEvent).data); setStatus("uploading"); add(`Reading ${d.pages} page(s)…`); });
    es.addEventListener("PURCHASE_PARSED", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { purchaseIds: string[]; warnings: string[] };
      setStatus("connected"); add(`Parsed ${d.purchaseIds.length} bill(s)${d.warnings.length ? ` · ${d.warnings.length} warning(s)` : ""}`);
      if (d.purchaseIds[0]) router.push(`/purchases/${d.purchaseIds[0]}`);
      router.refresh();
    });
    es.addEventListener("PARSE_FAILED", (e) => { setStatus("connected"); add(`Failed: ${JSON.parse((e as MessageEvent).data).error}`); });
    es.addEventListener("VOICE_TRANSCRIPT", (e) => add(`🎙️ “${JSON.parse((e as MessageEvent).data).text}”`));
    es.addEventListener("VOICE_RESULT", (e) => window.dispatchEvent(new CustomEvent("bridge-voice-result", { detail: JSON.parse((e as MessageEvent).data).result })));
    es.onerror = () => add("Connection interrupted — retrying…");
  };

  // Keep the stream alive after the modal is closed so the phone can keep sending.
  useEffect(() => () => esRef.current?.close(), []);

  return (
    <>
      <Button variant="outline" onClick={pair}><Smartphone className="h-4 w-4" /> Scan via Phone Camera</Button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setOpen(false)}>
          <div className="w-[380px] rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold">Pair your phone</h3>
              <button onClick={() => setOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="flex justify-center rounded-xl bg-slate-50 p-4">
              {url ? <QRCodeSVG value={url} size={220} level="M" includeMargin /> : <Loader2 className="h-8 w-8 animate-spin text-slate-400" />}
            </div>
            <p className="mt-3 text-center text-xs text-slate-500">Scan with the phone camera. No login needed — the link works for 30 minutes on this desk only.</p>
            <div className="mt-3 flex justify-center">
              <Badge tone={status === "connected" ? "green" : status === "uploading" ? "amber" : "slate"}>
                {status === "waiting" ? "Waiting for phone…" : status === "connected" ? "Phone connected" : status === "uploading" ? "Reading bill…" : status}
              </Badge>
            </div>
            {log.length > 0 && <ul className="mt-3 space-y-1 text-[11px] text-slate-600">{log.map((l) => <li key={l}>{l}</li>)}</ul>}
            {url && <p className="mt-3 break-all text-center text-[10px] text-slate-400">{url}</p>}
          </div>
        </div>
      )}
    </>
  );
}
