"use client";
import { useState } from "react";
import { FileSpreadsheet, FileUp, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardHeader, cn } from "@/components/ui";
import { compressImage } from "@/components/compressImage";
import { inr } from "@/lib/money";

type Match =
  | { status: "MATCHED"; vehicleId: string; label: string; exShowroom: string | null }
  | { status: "SOLD"; label: string }
  | { status: "NOT_FOUND" | "AMBIGUOUS" | "INVALID" };

type Row = {
  key: string; date: string; billNo: string; customerName: string; address: string; phone: string; chassisNo: string; model: string;
  totalPaid: string; rto: string; insurance: string; cash: string; upi: string; finance: string; financierName: string;
  confidence?: number; match?: Match; result?: { ok: boolean; message: string };
};

const uid = () => Math.random().toString(36).slice(2);
const blank = (): Row => ({ key: uid(), date: new Date().toISOString().slice(0, 10), billNo: "", customerName: "", address: "", phone: "", chassisNo: "", model: "",
  totalPaid: "", rto: "0", insurance: "0", cash: "0", upi: "0", finance: "0", financierName: "" });

const MATCH_LABEL: Record<string, { tone: "green" | "red" | "amber"; text: string }> = {
  MATCHED: { tone: "green", text: "In stock" }, SOLD: { tone: "red", text: "Already sold" }, NOT_FOUND: { tone: "red", text: "Not in stock" },
  AMBIGUOUS: { tone: "amber", text: "Type full chassis" }, INVALID: { tone: "amber", text: "Check chassis" },
};

export function RegisterImport() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState<"" | "parse" | "import">("");
  const [err, setErr] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const parse = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy("parse"); setErr(null);
    const fd = new FormData();
    for (const f of await Promise.all([...list].map((f) => compressImage(f)))) fd.append("files", f);
    const res = await fetch("/api/register/parse", { method: "POST", body: fd });
    const data = await res.json();
    setBusy("");
    if (!res.ok) return setErr(data.error ?? "Could not read the photo");
    setWarnings(data.warnings ?? []);
    setRows((r) => [...r, ...data.rows.map((x: Omit<Row, "key">) => ({ ...x, key: uid() }))]);
  };

  const parseExcel = async (file: File | undefined) => {
    if (!file) return;
    setBusy("parse"); setErr(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/register/excel", { method: "POST", body: fd });
    const data = await res.json();
    setBusy("");
    if (!res.ok) return setErr(data.error ?? "Could not read the Excel file");
    setWarnings(data.warnings ?? []);
    setRows((r) => [...r, ...data.rows.map((x: Omit<Row, "key">) => ({ ...x, key: uid() }))]);
  };

  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, result: undefined } : r)));

  const recheck = async (key: string, chassis: string) => {
    const res = await fetch("/api/register/match", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chassis: [chassis] }) });
    if (res.ok) { const [m] = (await res.json()) as Match[]; setRows((rs) => rs.map((r) => (r.key === key ? { ...r, match: m } : r))); }
  };

  const payDiff = (r: Row) => Number(r.totalPaid || 0) - (Number(r.cash || 0) + Number(r.upi || 0) + Number(r.finance || 0));
  const pending = rows.filter((r) => !r.result?.ok);
  const ready = pending.filter((r) => r.match?.status === "MATCHED" && r.billNo && r.customerName && Number(r.totalPaid) > 0 && Math.abs(payDiff(r)) < 1);

  const doImport = async () => {
    if (!confirm(`Save ${ready.length} sale(s)? Each bike will be marked sold and included in GST for its month.`)) return;
    setBusy("import"); setErr(null);
    const res = await fetch("/api/register/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: ready }) });
    const data = await res.json();
    setBusy("");
    if (!res.ok) return setErr(data.error ?? "Import failed");
    const byKey = new Map(ready.map((r, i) => [r.key, data[i] as { ok: boolean; message: string }]));
    setRows((rs) => rs.map((r) => (byKey.has(r.key) ? { ...r, result: byKey.get(r.key) } : r)));
  };

  const cell = "cell-input";
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-3">
          <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-white", busy && "pointer-events-none opacity-50")}>
            {busy === "parse" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} {busy === "parse" ? "Reading register…" : "Upload register photos"}
            <input type="file" accept="image/*" multiple hidden onChange={(e) => { parse(e.target.files); e.target.value = ""; }} />
          </label>
          <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50", busy && "pointer-events-none opacity-50")}>
            <FileSpreadsheet className="h-4 w-4" /> Upload Excel
            <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { parseExcel(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <Button variant="outline" onClick={() => setRows([...rows, blank()])}><Plus className="h-4 w-4" /> Add a row by hand</Button>
          <a href="/api/templates/register" className="text-sm text-brand underline">Download blank Excel template</a>
          <p className="text-xs text-slate-500">Bikes must already be in stock (from TVS purchase bills). If the register shows only the last digits of the chassis, that is fine when they are unique.</p>
        </div>
        {err && <p className="mt-3 text-sm text-accent">{err}</p>}
        {warnings.length > 0 && <ul className="mt-3 list-disc pl-5 text-xs text-amber-800">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </Card>

      {rows.length > 0 && (
        <Card className="overflow-x-auto">
          <CardHeader title={`${rows.length} row(s) · ${ready.length} ready to save`} subtitle="Check every row against the register and bill book. Amber rows were hard to read. Total paid is split as: bike price incl. GST = total − RTO − insurance." />
          <table className="tbl min-w-[1500px]">
            <thead><tr><th>Date</th><th>Bill no.</th><th>Customer</th><th>Mobile</th><th>Address</th><th>Chassis</th><th>Total paid ₹</th><th>RTO ₹</th><th>Insurance ₹</th><th>Cash ₹</th><th>UPI ₹</th><th>Finance ₹</th><th>Financier</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const done = r.result?.ok;
                const diff = payDiff(r);
                return (
                  <tr key={r.key} className={cn(done && "bg-emerald-50/60 opacity-70", !done && (r.confidence ?? 1) < 0.7 && "bg-amber-50")}>
                    <td><input disabled={done} type="date" className={cell} value={r.date} onChange={(e) => set(r.key, { date: e.target.value })} /></td>
                    <td><input disabled={done} className={cn(cell, "w-24", !r.billNo && "bg-red-50")} value={r.billNo} onChange={(e) => set(r.key, { billNo: e.target.value })} /></td>
                    <td><input disabled={done} className={cn(cell, "w-36")} value={r.customerName} onChange={(e) => set(r.key, { customerName: e.target.value })} /></td>
                    <td><input disabled={done} className={cn(cell, "w-28")} value={r.phone} onChange={(e) => set(r.key, { phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} /></td>
                    <td><input disabled={done} className={cn(cell, "w-40")} value={r.address} onChange={(e) => set(r.key, { address: e.target.value })} /></td>
                    <td>
                      <input disabled={done} className={cn(cell, "w-44 font-mono text-xs")} value={r.chassisNo} onChange={(e) => set(r.key, { chassisNo: e.target.value.toUpperCase(), match: undefined })} onBlur={(e) => e.target.value && recheck(r.key, e.target.value)} />
                      {r.match && <div className="mt-0.5 flex items-center gap-1"><Badge tone={MATCH_LABEL[r.match.status].tone}>{MATCH_LABEL[r.match.status].text}</Badge>{"label" in r.match && <span className="text-[10px] text-slate-500">{r.match.label}</span>}</div>}
                    </td>
                    {(["totalPaid", "rto", "insurance", "cash", "upi", "finance"] as const).map((k) => (
                      <td key={k}><input disabled={done} className={cn(cell, "num w-24")} value={r[k]} onChange={(e) => set(r.key, { [k]: e.target.value.replace(/[^\d.]/g, "") })} /></td>
                    ))}
                    <td><input disabled={done} className={cn(cell, "w-28")} value={r.financierName} onChange={(e) => set(r.key, { financierName: e.target.value })} /></td>
                    <td className="w-48 text-xs">
                      {r.result ? <span className={r.result.ok ? "text-emerald-700" : "text-accent"}>{r.result.ok ? "✅ " : "❌ "}{r.result.message}</span>
                        : Math.abs(diff) >= 1 && r.totalPaid ? <span className="text-amber-700">Payments don&apos;t add up ({inr(diff)} left)</span> : null}
                    </td>
                    <td>{!done && <button onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4 text-slate-400" /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t p-4">
            <p className="text-xs text-slate-500">After saving, stop using these bill book numbers in the app — new bills from the Billing Desk get their own series (VS/…), so nothing is counted twice.</p>
            <Button disabled={!ready.length || busy !== ""} onClick={doImport}>{busy === "import" ? "Saving…" : `Save ${ready.length} sale(s)`}</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
