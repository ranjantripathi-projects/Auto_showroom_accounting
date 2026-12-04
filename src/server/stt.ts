/**
 * Server-side STT for noisy showroom floors / heavy code-switching. Forwards recorded audio to an
 * OpenAI-compatible /audio/transcriptions endpoint (Whisper or a self-hosted multilingual model).
 * The prompt primes TVS vocabulary so "Ntorq", "iQube", "Raider" transcribe correctly.
 */
export async function transcribe(audio: File): Promise<string> {
  const url = process.env.STT_API_URL, key = process.env.STT_API_KEY;
  if (!url || !key) throw new SttNotConfigured();
  if (audio.size > 10 * 1024 * 1024) throw new Error("Audio exceeds 10 MB");
  const fwd = new FormData();
  fwd.append("file", audio, audio.name || "speech.webm");
  fwd.append("model", process.env.STT_MODEL ?? "whisper-1");
  fwd.append("prompt", "TVS showroom. Apache RTR 160, Raider 125, Jupiter, Ntorq, iQube, Ronin, XL100. munafa, bikri, stock, GST, UPI, cash, is mahine, aaj.");
  const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fwd });
  if (!res.ok) throw new Error(`STT failed (${res.status})`);
  const data = (await res.json()) as { text?: string };
  return (data.text ?? "").trim();
}

export class SttNotConfigured extends Error {
  constructor() { super("Server speech-to-text is not configured (set STT_API_URL and STT_API_KEY)"); }
}
