"use client";
import { use, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, Loader2, Mic, MicOff, Plus, Trash2 } from "lucide-react";
import { compressImage } from "@/components/compressImage";
import { useSpeech, speak } from "@/components/useSpeech";
import type { VoiceAnswer } from "@/lib/voice/intents";

type Mode = "home" | "scan" | "voice";

export default function MobileCompanion({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const [mode, setMode] = useState<Mode>("home");
  const [paired, setPaired] = useState<"pending" | "ok" | "expired">("pending");
  const [source, setSource] = useState<"TVS_OEM" | "LOCAL_MULTI_SUPPLIER">("TVS_OEM");
  const [pages, setPages] = useState<{ file: File; preview: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [answer, setAnswer] = useState<VoiceAnswer | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sp = useSpeech({ lang: "hi-IN", transcribeUrl: `/api/bridge/${sessionId}/transcribe` });

  useEffect(() => {
    fetch(`/api/bridge/${sessionId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "hello" }) })
      .then((r) => setPaired(r.ok ? "ok" : "expired")).catch(() => setPaired("expired"));
  }, [sessionId]);

  const addPages = async (files: FileList | null) => {
    if (!files) return;
    const compressed = await Promise.all([...files].map((f) => compressImage(f)));
    setPages((p) => [...p, ...compressed.map((file) => ({ file, preview: URL.createObjectURL(file) }))].slice(0, 10));
  };

  const send = async () => {
    setBusy(true); setMsg(null);
    const fd = new FormData();
    fd.append("sourceType", source);
    pages.forEach((p) => fd.append("files", p.file));
    const res = await fetch(`/api/bridge/${sessionId}/upload`, { method: "POST", body: fd });
    const data = await res.json();
    setBusy(false);
    if (res.ok) { setMsg(`✅ ${data.purchaseIds.length} bill(s) sent to desktop for verification`); setPages([]); }
    else setMsg(`❌ ${data.error ?? "Upload failed"}`);
  };

  const askVoice = async (text: string) => {
    setBusy(true); setAnswer(null);
    const res = await fetch(`/api/bridge/${sessionId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "voice", text }) });
    const a = (await res.json()) as VoiceAnswer;
    setBusy(false);
    if (res.ok) { setAnswer(a); speak(a.text, "hi-IN"); }
  };

  if (paired === "expired") return <Shell><p className="text-center text-sm text-red-600">This pairing link has expired. Scan a fresh QR code on the desktop.</p></Shell>;

  return (
    <Shell>
      <div className="mb-4 flex items-center justify-center gap-2 text-xs text-slate-500">
        {paired === "ok" ? <><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Connected to desktop</> : <><Loader2 className="h-4 w-4 animate-spin" /> Connecting…</>}
      </div>

      {mode === "home" && (
        <div className="space-y-4">
          <BigButton onClick={() => setMode("scan")} icon={<Camera className="h-8 w-8" />} label="📸 Scan Purchase Bill" sub="TVS OEM ya local supplier ka bill" />
          <BigButton onClick={() => setMode("voice")} icon={<Mic className="h-8 w-8" />} label="🎙️ Bolkar Puchein" sub="Hinglish mein sawaal poochhiye" />
        </div>
      )}

      {mode === "scan" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["TVS_OEM", "LOCAL_MULTI_SUPPLIER"] as const).map((s) => (
              <button key={s} onClick={() => setSource(s)} className={`rounded-xl border-2 px-3 py-3 text-sm font-medium ${source === s ? "border-blue-700 bg-blue-50 text-blue-800" : "border-slate-200"}`}>
                {s === "TVS_OEM" ? "TVS Motor (OEM)" : "Local supplier(s)"}
              </button>
            ))}
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { addPages(e.target.files); e.target.value = ""; }} />
          <div className="grid grid-cols-3 gap-2">
            {pages.map((p, i) => (
              <div key={p.preview} className="relative aspect-[3/4] overflow-hidden rounded-lg bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.preview} alt={`page ${i + 1}`} className="h-full w-full object-cover" />
                <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[10px] text-white">{i + 1}</span>
                <button onClick={() => setPages((ps) => ps.filter((_, j) => j !== i))} className="absolute right-1 top-1 rounded bg-white/90 p-1"><Trash2 className="h-3 w-3" /></button>
              </div>
            ))}
            <button onClick={() => fileRef.current?.click()} className="flex aspect-[3/4] flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500">
              <Plus className="h-6 w-6" /> {pages.length ? "Next page" : "Capture"}
            </button>
          </div>
          <button disabled={!pages.length || busy} onClick={send} className="h-14 w-full rounded-xl bg-blue-800 text-base font-semibold text-white disabled:opacity-40">
            {busy ? "Reading bill…" : `Send ${pages.length || ""} page(s) to desktop`}
          </button>
          {msg && <p className="text-center text-sm">{msg}</p>}
          <button onClick={() => setMode("home")} className="w-full text-sm text-slate-500">← Back</button>
        </div>
      )}

      {mode === "voice" && (
        <div className="space-y-5 text-center">
          <button onClick={() => (sp.listening ? sp.stop() : sp.start(askVoice))}
            className={`mx-auto flex h-36 w-36 items-center justify-center rounded-full text-white shadow-xl ${sp.listening ? "animate-pulse bg-red-600" : "bg-blue-800"}`}>
            {sp.listening ? <MicOff className="h-14 w-14" /> : <Mic className="h-14 w-14" />}
          </button>
          <p className="min-h-[2.5rem] text-base">{sp.interim || (sp.listening ? "Boliye…" : "Tap karke boliye")}</p>
          {sp.error && <p className="text-sm text-red-600">{sp.error}</p>}
          {busy && <p className="text-sm text-slate-500">Hisaab lag raha hai…</p>}
          {answer && <div className="rounded-xl bg-slate-50 p-4 text-left"><p className="text-base">{answer.text}</p><p className="mt-2 text-[11px] text-slate-500">{answer.calc}</p><p className="mt-1 text-[11px] text-slate-400">Full card is on the desktop screen.</p></div>}
          <button onClick={() => setMode("home")} className="w-full text-sm text-slate-500">← Back</button>
        </div>
      )}
    </Shell>
  );
}

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="mx-auto min-h-screen max-w-md bg-white px-5 py-6">
    <h1 className="mb-1 text-center text-lg font-bold text-blue-900">TVS Dealer · Mobile</h1>
    {children}
  </div>
);

const BigButton = ({ onClick, icon, label, sub }: { onClick: () => void; icon: React.ReactNode; label: string; sub: string }) => (
  <button onClick={onClick} className="flex w-full items-center gap-4 rounded-2xl bg-blue-800 px-5 py-6 text-left text-white shadow-lg active:scale-[0.98]">
    {icon}
    <span><span className="block text-lg font-semibold">{label}</span><span className="block text-sm opacity-80">{sub}</span></span>
  </button>
);
