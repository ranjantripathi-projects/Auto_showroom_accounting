"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2 } from "lucide-react";
import { Button, Card, cn } from "@/components/ui";
import { compressImage } from "@/components/compressImage";

export function Uploader() {
  const router = useRouter();
  const [source, setSource] = useState<"TVS_OEM" | "LOCAL_MULTI_SUPPLIER">("TVS_OEM");
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const accept = async (list: FileList | null) => {
    if (!list) return;
    const next = await Promise.all([...list].map((f) => (f.type === "application/pdf" ? f : compressImage(f))));
    setFiles((f) => [...f, ...next].slice(0, 10));
  };

  const upload = async () => {
    setBusy(true); setErr(null);
    const fd = new FormData();
    fd.append("sourceType", source);
    files.forEach((f) => fd.append("files", f));
    const res = await fetch("/api/ocr", { method: "POST", body: fd });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setErr(data.error ?? "Upload failed");
    setFiles([]);
    router.push(`/purchases/${data.purchaseIds[0]}`);
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex gap-2">
        {(["TVS_OEM", "LOCAL_MULTI_SUPPLIER"] as const).map((s) => (
          <button key={s} onClick={() => setSource(s)} className={cn("rounded-lg border px-4 py-2 text-sm", source === s ? "border-brand bg-brand-light font-medium text-brand" : "border-slate-200 text-slate-600")}>
            {s === "TVS_OEM" ? "Stream 1 · TVS Motor OEM invoice" : "Stream 2 · Local supplier bills (helmets, bags, batteries, spares)"}
          </button>
        ))}
      </div>
      <label
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); accept(e.dataTransfer.files); }}
        className={cn("flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed py-10 text-sm text-slate-500", drag ? "border-brand bg-brand-light" : "border-slate-300")}
      >
        <FileUp className="mb-2 h-8 w-8" />
        Drop invoice pages here (JPG/PNG/PDF, up to 10) or click to browse
        <input type="file" multiple accept="image/*,application/pdf" hidden onChange={(e) => accept(e.target.files)} />
      </label>
      {files.length > 0 && (
        <div className="mt-4 flex items-center justify-between">
          <div className="text-sm text-slate-600">{files.length} page(s): {files.map((f) => f.name).join(", ")}</div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setFiles([])}>Clear</Button>
            <Button onClick={upload} disabled={busy}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Reading with Vision AI…</> : "Extract & verify"}</Button>
          </div>
        </div>
      )}
      {err && <p className="mt-3 text-sm text-accent">{err}</p>}
    </Card>
  );
}
