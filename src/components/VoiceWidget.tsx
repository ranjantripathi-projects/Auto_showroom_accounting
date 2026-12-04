"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import type { VoiceAnswer } from "@/lib/voice/intents";
import { speak, useSpeech, type SpeechLang } from "./useSpeech";
import { VoiceResultCard } from "./VoiceResultCard";
import { Button, Input } from "./ui";

/** Floating Hinglish assistant. Also displays answers to questions asked from the paired phone. */
export function VoiceWidget() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<SpeechLang>("hi-IN");
  const [muted, setMuted] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<VoiceAnswer | null>(null);
  const [from, setFrom] = useState<"desk" | "phone">("desk");
  const sp = useSpeech({ lang });

  useEffect(() => {
    const onBridge = (e: Event) => {
      const a = (e as CustomEvent<VoiceAnswer>).detail;
      setAnswer(a); setFrom("phone"); setOpen(true);
      if (!muted) speak(a.text, lang);
    };
    window.addEventListener("bridge-voice-result", onBridge);
    return () => window.removeEventListener("bridge-voice-result", onBridge);
  }, [muted, lang]);

  if (path.startsWith("/mobile") || path.includes("/print")) return null;

  const ask = async (q: string) => {
    setBusy(true); setText(q); setFrom("desk");
    try {
      const res = await fetch("/api/voice/query", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: q }) });
      const a = (await res.json()) as VoiceAnswer;
      setAnswer(a);
      if (!muted) speak(a.text, lang);
    } finally { setBusy(false); }
  };

  return (
    <div className="no-print fixed bottom-6 right-6 z-50">
      {open && (
        <div className="mb-3 w-[420px] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Bolkar Puchein · Hinglish Assistant</div>
            <div className="flex items-center gap-1">
              <button className="rounded px-2 py-1 text-[11px] ring-1 ring-slate-200" onClick={() => setLang(lang === "hi-IN" ? "en-IN" : "hi-IN")}>{lang === "hi-IN" ? "हिंदी/Hinglish" : "English"}</button>
              <button className="rounded p-1.5 hover:bg-slate-100" onClick={() => { setMuted(!muted); window.speechSynthesis?.cancel(); }} aria-label="Toggle voice">{muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
              <button className="rounded p-1.5 hover:bg-slate-100" onClick={() => setOpen(false)} aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) ask(text.trim()); }}>
            <Input value={sp.listening ? sp.interim : text} onChange={(e) => setText(e.target.value)} placeholder="Is mahine Apache pe kitna munafa hua?" />
            <Button type="button" variant={sp.listening ? "danger" : "outline"} onClick={() => (sp.listening ? sp.stop() : sp.start(ask))} aria-label="Mic">
              {sp.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
            <Button type="submit" disabled={busy} aria-label="Ask"><Send className="h-4 w-4" /></Button>
          </form>
          {sp.error && <p className="mt-2 text-xs text-accent">{sp.error}</p>}
          {busy && <p className="mt-3 text-xs text-slate-500">Hisaab lag raha hai…</p>}
          {answer && !busy && (
            <div className="mt-4 space-y-3 border-t pt-3">
              <div className="text-[11px] text-slate-400">{from === "phone" ? "📱 From paired phone · " : ""}“{answer.transcript}”</div>
              <p className="text-sm">{answer.text}</p>
              <VoiceResultCard a={answer} />
            </div>
          )}
          {!answer && !busy && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {["Aaj total cash collection aur UPI kitna aaya?", "Stock mein kitne helmet aur Ntorq bache hain?", "Is mahine Apache RTR 160 aur Jupiter pe kitna net profit hua?", "October ka net GST payable batao"].map((q) => (
                <button key={q} onClick={() => ask(q)} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-200">{q}</button>
              ))}
            </div>
          )}
        </div>
      )}
      <button onClick={() => setOpen(!open)} className="ml-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-xl hover:bg-brand-dark" aria-label="Open voice assistant">
        <Mic className="h-6 w-6" />
      </button>
    </div>
  );
}
