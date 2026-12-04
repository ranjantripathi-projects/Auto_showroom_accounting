"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, FileJson, FileSpreadsheet, Lock, RefreshCw, XCircle, AlertTriangle } from "lucide-react";
import { Badge, Button, Card, CardHeader, Input, Label } from "@/components/ui";
import { inr } from "@/lib/money";

type Issue = { severity: "ERROR" | "WARNING"; code: string; ref: string; message: string };
type Heads = { igst: string; cgst: string; sgst: string };
type S3B = { outward: Heads & { taxable: string }; itc: Heads; cashPayable: Heads; carryForward: Heads; totalCashPayable: string; nonGstPassThrough: string;
  setOff: { igstCreditUsed: Heads; cgstCreditUsed: Heads; sgstCreditUsed: Heads } };

export function GstCenter({ defaultPeriod, gstin }: { defaultPeriod: string; gstin: string }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [s3b, setS3b] = useState<S3B | null>(null);
  const [status, setStatus] = useState<{ status: string; filedAt?: string; jsonSnapshotHash?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const valid = /^(0[1-9]|1[0-2])\d{4}$/.test(period);

  const load = useCallback(async () => {
    if (!valid) return;
    setBusy(true); setErr(null);
    const [h, b, st] = await Promise.all([fetch(`/api/gst/${period}/health`), fetch(`/api/gst/${period}/gstr3b`), fetch(`/api/gst/${period}/status`)]);
    setIssues(h.ok ? await h.json() : null); setS3b(b.ok ? await b.json() : null); setStatus(st.ok ? await st.json() : null);
    setBusy(false);
  }, [period, valid]);
  useEffect(() => { load(); }, [load]);

  const errors = issues?.filter((i) => i.severity === "ERROR") ?? [];
  const warnings = issues?.filter((i) => i.severity === "WARNING") ?? [];
  const filed = status?.status === "FILED";

  const lock = async () => {
    if (!confirm(`Lock ${period} as FILED? Invoices and purchase bills in this period become read-only.`)) return;
    const res = await fetch(`/api/gst/${period}/lock`, { method: "POST" });
    const d = await res.json();
    if (!res.ok) setErr(d.error); else load();
  };

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-end gap-4 p-4">
        <div className="w-40"><Label>Return period (MMYYYY)</Label><Input value={period} onChange={(e) => setPeriod(e.target.value.replace(/\D/g, "").slice(0, 6))} /></div>
        <Button variant="outline" onClick={load} disabled={!valid || busy}><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Run health check</Button>
        <div className="ml-auto flex items-center gap-2">
          {filed ? <Badge tone="green"><Lock className="mr-1 h-3 w-3" /> FILED {status?.filedAt ? new Date(status.filedAt).toLocaleDateString("en-IN") : ""}</Badge> : <Badge tone="amber">OPEN</Badge>}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Pre-filing health check" subtitle="Errors block JSON export; warnings need a look." right={issues && (errors.length ? <Badge tone="red">{errors.length} error(s)</Badge> : <Badge tone="green">Ready</Badge>)} />
          <div className="max-h-80 space-y-1.5 overflow-auto p-4">
            {issues?.length === 0 && <div className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" /> All checks passed</div>}
            {[...errors, ...warnings].map((i, k) => (
              <div key={k} className={`flex gap-2 rounded-md px-3 py-2 text-xs ${i.severity === "ERROR" ? "bg-red-50 text-red-900" : "bg-amber-50 text-amber-900"}`}>
                {i.severity === "ERROR" ? <XCircle className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
                <div><b className="font-mono">{i.ref}</b> · {i.message}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Exports" subtitle={`GSTR-1 for ${gstin}`} />
          <div className="space-y-3 p-4">
            <a href={valid && !errors.length ? `/api/gst/${period}/gstr1-json` : undefined} aria-disabled={!!errors.length}>
              <Button className="w-full justify-start" disabled={!valid || errors.length > 0}><FileJson className="h-4 w-4" /> GSTR1_{gstin}_{period}.json — portal upload</Button>
            </a>
            <a href={valid ? `/api/gst/${period}/gstr1-excel` : undefined}>
              <Button variant="outline" className="w-full justify-start" disabled={!valid}><FileSpreadsheet className="h-4 w-4" /> GSTR1_Offline_{period}.xlsx — Offline Tool import</Button>
            </a>
            <p className="text-[11px] text-slate-500">JSON includes b2b, b2cl, b2cs, hsn (B2B/B2C split per Table-12 Phase-III) and doc_issue. B2CL uses the ₹1 lakh inter-state threshold (Notfn 12/2024-CT). RTO & insurance pass-throughs are excluded.</p>
            {status?.jsonSnapshotHash && <p className="break-all text-[10px] text-slate-400">Locked snapshot SHA-256: {status.jsonSnapshotHash}</p>}
          </div>
        </Card>
      </div>

      {s3b && (
        <Card>
          <CardHeader title="GSTR-3B summary & net cash payable" subtitle="Output tax (Table 3.1a) less eligible ITC from VERIFIED purchase bills (Table 4A-5), set off per Sec 49 / Rule 88A" />
          <table className="tbl">
            <thead><tr><th>Head</th><th className="text-right">Output tax</th><th className="text-right">ITC available</th><th className="text-right">Paid by IGST credit</th><th className="text-right">Paid by CGST credit</th><th className="text-right">Paid by SGST credit</th><th className="text-right">Cash payable</th><th className="text-right">ITC carried fwd</th></tr></thead>
            <tbody>
              {(["igst", "cgst", "sgst"] as const).map((h) => (
                <tr key={h}>
                  <td className="font-medium uppercase">{h}</td>
                  <td className="num text-right">{inr(s3b.outward[h])}</td><td className="num text-right">{inr(s3b.itc[h])}</td>
                  <td className="num text-right">{inr(s3b.setOff.igstCreditUsed[h])}</td><td className="num text-right">{inr(s3b.setOff.cgstCreditUsed[h])}</td><td className="num text-right">{inr(s3b.setOff.sgstCreditUsed[h])}</td>
                  <td className="num text-right font-semibold text-accent">{inr(s3b.cashPayable[h])}</td><td className="num text-right">{inr(s3b.carryForward[h])}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td>Total</td><td className="num text-right" colSpan={5}>Taxable outward supplies: {inr(s3b.outward.taxable)} · Pure-agent recoveries (not reported): {inr(s3b.nonGstPassThrough)}</td><td className="num text-right text-accent">{inr(s3b.totalCashPayable)}</td><td></td></tr></tfoot>
          </table>
          <div className="flex items-center justify-between border-t p-4">
            <p className="text-xs text-slate-500">Locking records an audit entry and a SHA-256 of the exact GSTR-1 JSON; new invoices or bills dated in this period are then refused.</p>
            <Button variant="danger" disabled={filed || errors.length > 0} onClick={lock}><Lock className="h-4 w-4" /> Lock period as filed</Button>
          </div>
          {err && <p className="px-4 pb-4 text-sm text-accent">{err}</p>}
        </Card>
      )}
      <p className="flex items-center gap-1 text-[11px] text-slate-400"><Download className="h-3 w-3" /> Always review the return on the GST portal before submitting. This tool prepares data; filing responsibility stays with the taxpayer.</p>
    </div>
  );
}
