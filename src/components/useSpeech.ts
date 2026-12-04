"use client";
import { useCallback, useRef, useState } from "react";

/* Minimal typings for the Web Speech API (not in lib.dom for all TS versions). */
type SR = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void;
};
const getSR = (): (new () => SR) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export type SpeechLang = "hi-IN" | "en-IN";

/**
 * Dual-mode capture: browser SpeechRecognition (hi-IN copes well with Hinglish) when available,
 * otherwise records audio with MediaRecorder and sends it to /api/voice/transcribe (Whisper).
 * `forceServer` uses the server path even when the browser supports recognition (noisy floors).
 */
export function useSpeech(opts: { lang: SpeechLang; forceServer?: boolean; transcribeUrl?: string }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<SR | null>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);

  const start = useCallback(async (onFinal: (text: string) => void) => {
    setError(null); setInterim("");
    const SRC = getSR();
    if (SRC && !opts.forceServer) {
      const rec = new SRC();
      rec.lang = opts.lang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      let finalText = "";
      rec.onresult = (e) => {
        let t = "";
        for (let i = 0; i < e.results.length; i++) { t += e.results[i][0].transcript; if (e.results[i].isFinal) finalText = t; }
        setInterim(t);
      };
      rec.onerror = (e) => setError(e.error === "not-allowed" ? "Microphone permission denied" : `Speech error: ${e.error}`);
      rec.onend = () => { setListening(false); const t = (finalText || "").trim(); if (t) onFinal(t); };
      recRef.current = rec; rec.start(); setListening(true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
      const mr = new MediaRecorder(stream, { mimeType: mime });
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setListening(false); setInterim("Transcribing…");
        const fd = new FormData();
        fd.append("audio", new File(chunks, mime === "audio/webm" ? "speech.webm" : "speech.m4a", { type: mime }));
        const res = await fetch(opts.transcribeUrl ?? "/api/voice/transcribe", { method: "POST", body: fd });
        const data = (await res.json()) as { text?: string; error?: string };
        setInterim(data.text ?? "");
        if (data.text) onFinal(data.text); else setError(data.error ?? "Could not transcribe");
      };
      mediaRef.current = mr; mr.start(); setListening(true);
      setTimeout(() => mr.state === "recording" && mr.stop(), 12_000);
    } catch {
      setError("Microphone not available");
    }
  }, [opts.lang, opts.forceServer, opts.transcribeUrl]);

  const stop = useCallback(() => { recRef.current?.stop(); if (mediaRef.current?.state === "recording") mediaRef.current.stop(); }, []);
  return { listening, interim, error, start, stop, browserSupported: !!getSR() };
}

export function speak(text: string, lang: SpeechLang) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/₹/g, "rupees "));
  const voices = window.speechSynthesis.getVoices();
  // Roman-script Hinglish sounds most natural on an Indian-English voice.
  u.voice = voices.find((v) => v.lang === "en-IN") ?? voices.find((v) => v.lang === lang) ?? null;
  u.lang = u.voice?.lang ?? "en-IN"; u.rate = 1.02;
  window.speechSynthesis.speak(u);
}
