"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronLeft, ChevronRight, RotateCw, Trash2, ZoomIn, ZoomOut, Plus } from "lucide-react";
import { Badge, Button, Card, CardHeader, Input, Label, Select, cn } from "@/components/ui";
import { D, r2, sum, inr } from "@/lib/money";

export interface WbLine {
  kind: "VEHICLE" | "PART" | "FREIGHT" | "OTHER";
  description: string; hsnCode: string; quantity: string; unitPrice: string; discount: string; taxableValue: string; gstRate: string;
  cgst: string; sgst: string; igst: string;
  model: string; variant: string; color: string; chassisNo: string; engineNo: string; engineCc: string; fuelType: "PETROL" | "EV";
  partId: string; matchedConfidence: string; exShowroomPrice: string;
  newSku?: { sku: string; name: string; category: string; defaultSellPrice: string } | null;
}

const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const CATS = ["HELMET", "BIKE_BAG", "SPARE_PART", "LUBRICANT", "ACCESSORY", "BATTERY"];

export function Workbench(props: {
  id: string; status: string; imageUrls: string[]; warnings: string[]; duplicateVins: string[];
  suppliers: { id: string; name: string; gstin: string | null }[]; parts: { id: string; sku: string; name: string }[];
  header: { invoiceNumber: string; invoiceDate: string; supplierId: string; itcEligible: boolean };
  initialLines: WbLine[];
}) {
  const router = useRouter();
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);
  const [header, setHeader] = useState(props.header);
  const [lines, setLines] = useState<WbLine[]>(props.initialLines);
  const [inter, setInter] = useState(props.initialLines.some((l) => D(l.igst).gt(0)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const readOnly = props.status !== "PENDING_REVIEW";

  const recalc = (l: WbLine, isInter = inter): WbLine => {
    const t = D(l.taxableValue || 0), rate = D(l.gstRate || 0);
    if (isInter) return { ...l, igst: r2(t.mul(rate).div(100)).toFixed(2), cgst: "0.00", sgst: "0.00" };
    const half = r2(t.mul(rate).div(200)).toFixed(2);
    return { ...l, cgst: half, sgst: half, igst: "0.00" };
  };
  const update = (i: number, patch: Partial<WbLine>, retax = false) =>
    setLines((ls) => ls.map((l, j) => (j === i ? (retax ? recalc({ ...l, ...patch }) : { ...l, ...patch }) : l)));

  const totals = useMemo(() => ({
    taxable: sum(lines.map((l) => l.taxableValue || 0)), cgst: sum(lines.map((l) => l.cgst || 0)), sgst: sum(lines.map((l) => l.sgst || 0)), igst: sum(lines.map((l) => l.igst || 0)),
  }), [lines]);

  const lineIssues = (l: WbLine): string[] => {
    const out: string[] = [];
    if (l.kind === "VEHICLE") {
      if (!VIN_RE.test(l.chassisNo)) out.push("Invalid VIN");
      if (props.duplicateVins.includes(l.chassisNo) || lines.filter((x) => x.chassisNo && x.chassisNo === l.chassisNo).length > 1) out.push("Duplicate VIN");
      if (!/^[A-Z0-9]{6,17}$/.test(l.engineNo)) out.push("Engine no.?");
    }
    if (l.kind === "PART" && !l.partId && !l.newSku) out.push("Match SKU");
    if (!/^\d{4,8}$/.test(l.hsnCode)) out.push("HSN?");
    return out;
  };
  const blocking = lines.some((l) => lineIssues(l).length > 0);

  const save = async () => {
    setSaving(true); setErr(null);
    const body = {
      ...header,
      lines: lines.map((l) => ({
        kind: l.kind, description: l.description, hsnCode: l.hsnCode || null, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount,
        taxableValue: l.taxableValue, gstRate: l.gstRate, cgst: l.cgst, sgst: l.sgst, igst: l.igst,
        ...(l.kind === "VEHICLE" ? { model: l.model, variant: l.variant || null, color: l.color || null, chassisNo: l.chassisNo, engineNo: l.engineNo, engineCc: l.engineCc ? Number(l.engineCc) : null, fuelType: l.fuelType, exShowroomPrice: l.exShowroomPrice || null } : {}),
        ...(l.kind === "PART" ? { partId: l.partId || null, newSku: l.newSku && !l.partId ? l.newSku : null } : {}),
      })),
    };
    const res = await fetch(`/api/purchases/${props.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) return setErr(data.error ?? "Save failed");
    router.push("/purchases"); router.refresh();
  };

  const reject = async () => {
    if (!confirm("Reject this bill? It will not count for stock or ITC.")) return;
    await fetch(`/api/purchases/${props.id}`, { method: "DELETE" });
    router.push("/purchases"); router.refresh();
  };

  const img = props.imageUrls[page];
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(380px,2fr)_3fr]">
      {/* ── Left: image viewer ── */}
      <Card className="sticky top-4 flex h-[calc(100vh-8rem)] flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="text-xs text-slate-500">Page {props.imageUrls.length ? page + 1 : 0} / {props.imageUrls.length}</span>
            <Button size="sm" variant="ghost" disabled={page >= props.imageUrls.length - 1} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}><ZoomOut className="h-4 w-4" /></Button>
            <span className="w-10 text-center text-xs">{Math.round(zoom * 100)}%</span>
            <Button size="sm" variant="ghost" onClick={() => setZoom((z) => Math.min(4, z + 0.25))}><ZoomIn className="h-4 w-4" /></Button>
            <Button size="sm" variant="ghost" onClick={() => setRot((r) => (r + 90) % 360)}><RotateCw className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-slate-800">
          {img ? (
            img.endsWith(".pdf") ? <iframe src={img} className="h-full w-full bg-white" title="invoice" /> : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={img} alt="invoice page" style={{ transform: `scale(${zoom}) rotate(${rot}deg)`, transformOrigin: "top left" }} className="max-w-none transition-transform" />
            )
          ) : <div className="flex h-full items-center justify-center text-sm text-slate-400">No image attached (manual / seed entry)</div>}
        </div>
      </Card>

      {/* ── Right: editable data ── */}
      <div className="space-y-4">
        {props.warnings.length > 0 && (
          <Card className="border-amber-200 bg-amber-50 p-4">
            <div className="mb-1 flex items-center gap-2 text-sm font-medium text-amber-900"><AlertTriangle className="h-4 w-4" /> AI extraction warnings</div>
            <ul className="list-disc pl-6 text-xs text-amber-900">{props.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </Card>
        )}
        <Card className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-5">
          <div><Label>Bill no.</Label><Input disabled={readOnly} value={header.invoiceNumber} onChange={(e) => setHeader({ ...header, invoiceNumber: e.target.value })} /></div>
          <div><Label>Bill date</Label><Input disabled={readOnly} type="date" value={header.invoiceDate} onChange={(e) => setHeader({ ...header, invoiceDate: e.target.value })} /></div>
          <div className="col-span-2"><Label>Supplier</Label>
            <Select disabled={readOnly} value={header.supplierId} onChange={(e) => setHeader({ ...header, supplierId: e.target.value })}>
              <option value="">— select —</option>
              {props.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.gstin ? ` · ${s.gstin}` : " · no GSTIN"}</option>)}
            </Select>
          </div>
          <div className="flex flex-col justify-end gap-1 text-xs">
            <label className="flex items-center gap-2"><input type="checkbox" disabled={readOnly} checked={header.itcEligible} onChange={(e) => setHeader({ ...header, itcEligible: e.target.checked })} /> ITC eligible</label>
            <label className="flex items-center gap-2"><input type="checkbox" disabled={readOnly} checked={inter} onChange={(e) => { setInter(e.target.checked); setLines((ls) => ls.map((l) => recalc(l, e.target.checked))); }} /> Inter-state (IGST)</label>
          </div>
        </Card>

        <Card className="overflow-x-auto">
          <CardHeader title="Line items" subtitle="Edit any cell. Changing taxable value or rate recalculates GST." right={!readOnly && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setLines([...lines, recalc({ ...EMPTY, kind: "PART", hsnCode: "8714", gstRate: "18" })])}><Plus className="h-3 w-3" /> Part</Button>
              <Button size="sm" variant="outline" onClick={() => setLines([...lines, recalc({ ...EMPTY, kind: "VEHICLE", hsnCode: "8711", gstRate: "18", quantity: "1" })])}><Plus className="h-3 w-3" /> Vehicle</Button>
            </div>
          )} />
          <table className="tbl min-w-[900px]">
            <thead><tr><th>Item</th><th>HSN</th><th>Qty</th><th>Taxable ₹</th><th>GST%</th><th>{inter ? "IGST" : "CGST / SGST"}</th><th></th></tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const issues = lineIssues(l);
                return (
                  <tr key={i} className={cn(issues.length && "bg-red-50/40")}>
                    <td className="min-w-[340px]">
                      <div className="flex items-center gap-1.5"><Badge tone={l.kind === "VEHICLE" ? "blue" : "slate"}>{l.kind}</Badge>
                        <input disabled={readOnly} className="cell-input font-medium" value={l.description} onChange={(e) => update(i, { description: e.target.value })} /></div>
                      {l.kind === "VEHICLE" && (
                        <div className="mt-1 grid grid-cols-3 gap-1">
                          <input disabled={readOnly} className="cell-input" placeholder="Model" value={l.model} onChange={(e) => update(i, { model: e.target.value })} />
                          <input disabled={readOnly} className="cell-input" placeholder="Variant" value={l.variant} onChange={(e) => update(i, { variant: e.target.value })} />
                          <input disabled={readOnly} className="cell-input" placeholder="Colour" value={l.color} onChange={(e) => update(i, { color: e.target.value })} />
                          <input disabled={readOnly} className={cn("cell-input col-span-2 font-mono text-xs", !VIN_RE.test(l.chassisNo) && "text-accent")} placeholder="Chassis / VIN" value={l.chassisNo} onChange={(e) => update(i, { chassisNo: e.target.value.toUpperCase().replace(/\s/g, "") })} />
                          <input disabled={readOnly} className="cell-input font-mono text-xs" placeholder="Engine no." value={l.engineNo} onChange={(e) => update(i, { engineNo: e.target.value.toUpperCase().replace(/\s/g, "") })} />
                          <select disabled={readOnly} className="cell-input" value={l.fuelType} onChange={(e) => update(i, { fuelType: e.target.value as "PETROL" | "EV", gstRate: e.target.value === "EV" ? "5" : "18" }, true)}><option>PETROL</option><option>EV</option></select>
                          <input disabled={readOnly} className="cell-input" placeholder="cc" value={l.engineCc} onChange={(e) => update(i, { engineCc: e.target.value, ...(l.fuelType === "PETROL" ? { gstRate: Number(e.target.value) > 350 ? "40" : "18" } : {}) }, true)} />
                          <input disabled={readOnly} className="cell-input" placeholder="Ex-showroom ₹ (incl. GST)" value={l.exShowroomPrice} onChange={(e) => update(i, { exShowroomPrice: e.target.value })} />
                        </div>
                      )}
                      {l.kind === "PART" && (
                        <div className="mt-1 space-y-1">
                          <div className="flex items-center gap-1">
                            <select disabled={readOnly} className="cell-input" value={l.partId || (l.newSku ? "__new" : "")} onChange={(e) => e.target.value === "__new"
                              ? update(i, { partId: "", newSku: { sku: "", name: l.description, category: "SPARE_PART", defaultSellPrice: "" } })
                              : update(i, { partId: e.target.value, newSku: null })}>
                              <option value="">— match SKU —</option>
                              {props.parts.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                              <option value="__new">＋ Create new SKU…</option>
                            </select>
                            {l.matchedConfidence && l.partId && <Badge tone={Number(l.matchedConfidence) > 0.75 ? "green" : "amber"}>{Math.round(Number(l.matchedConfidence) * 100)}%</Badge>}
                          </div>
                          {l.newSku && !l.partId && (
                            <div className="grid grid-cols-4 gap-1 rounded bg-slate-50 p-1">
                              <input className="cell-input" placeholder="SKU code" value={l.newSku.sku} onChange={(e) => update(i, { newSku: { ...l.newSku!, sku: e.target.value } })} />
                              <input className="cell-input" placeholder="Name" value={l.newSku.name} onChange={(e) => update(i, { newSku: { ...l.newSku!, name: e.target.value } })} />
                              <select className="cell-input" value={l.newSku.category} onChange={(e) => update(i, { newSku: { ...l.newSku!, category: e.target.value } })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
                              <input className="cell-input" placeholder="Sell price ₹" value={l.newSku.defaultSellPrice} onChange={(e) => update(i, { newSku: { ...l.newSku!, defaultSellPrice: e.target.value } })} />
                            </div>
                          )}
                        </div>
                      )}
                      {issues.length > 0 && <div className="mt-1 text-[11px] text-accent">{issues.join(" · ")}</div>}
                    </td>
                    <td className="w-20"><input disabled={readOnly} className="cell-input font-mono" value={l.hsnCode} onChange={(e) => update(i, { hsnCode: e.target.value })} /></td>
                    <td className="w-16"><input disabled={readOnly || l.kind === "VEHICLE"} className="cell-input num" value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} /></td>
                    <td className="w-28"><input disabled={readOnly} className="cell-input num" value={l.taxableValue} onChange={(e) => update(i, { taxableValue: e.target.value, unitPrice: D(e.target.value || 0).div(D(l.quantity || 1)).toFixed(2) }, true)} /></td>
                    <td className="w-16"><input disabled={readOnly} className="cell-input num" value={l.gstRate} onChange={(e) => update(i, { gstRate: e.target.value }, true)} /></td>
                    <td className="num w-36 text-xs">{inter ? inr(l.igst) : `${inr(l.cgst)} / ${inr(l.sgst)}`}</td>
                    <td>{!readOnly && <button onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4 text-slate-400" /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold"><td colSpan={3} className="text-right">Totals</td><td className="num">{inr(totals.taxable)}</td><td></td>
                <td className="num text-xs">{inter ? inr(totals.igst) : `${inr(totals.cgst)} / ${inr(totals.sgst)}`}</td><td></td></tr>
              <tr><td colSpan={3} className="text-right text-slate-500">Bill total</td><td colSpan={4} className="num font-semibold">{inr(totals.taxable.plus(totals.cgst).plus(totals.sgst).plus(totals.igst))}</td></tr>
            </tfoot>
          </table>
        </Card>

        {err && <p className="text-sm text-accent">{err}</p>}
        {!readOnly ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={reject}>Reject bill</Button>
            <Button disabled={saving || blocking || !header.supplierId} onClick={save}>{saving ? "Saving…" : "Verify & post to stock / ITC"}</Button>
          </div>
        ) : <Badge tone="green">This bill is {props.status.toLowerCase()} — read only</Badge>}
      </div>
    </div>
  );
}

const EMPTY: WbLine = {
  kind: "PART", description: "", hsnCode: "", quantity: "1", unitPrice: "0", discount: "0", taxableValue: "0", gstRate: "18", cgst: "0", sgst: "0", igst: "0",
  model: "", variant: "", color: "", chassisNo: "", engineNo: "", engineCc: "", fuelType: "PETROL", partId: "", matchedConfidence: "", exShowroomPrice: "", newSku: null,
};
