"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Eye, EyeOff, Plus, Search, Trash2, Wrench } from "lucide-react";
import { Badge, Button, Card, CardHeader, Input, Label, Select, cn } from "@/components/ui";
import { GST_STATES } from "@/lib/gst/states";
import { validateGstin } from "@/lib/gst/gstin";
import { inr } from "@/lib/money";

type Vehicle = { id: string; chassisNo: string; engineNo: string; model: string; variant: string | null; color: string | null; fuelType: string; gstRate: string; exShowroomPrice: string | null };
type Part = { id: string; sku: string; barcode: string | null; name: string; category: string; gstRate: string; defaultSellPrice: string; currentStockQty: string };

type DeskLine =
  | { key: string; lineType: "VEHICLE"; vehicleId: string; label: string; unitPrice: string; discount: string }
  | { key: string; lineType: "PART_OR_ACCESSORY"; partId: string; label: string; quantity: string; unitPrice: string; discount: string; stock: string; workshopConsume: boolean }
  | { key: string; lineType: "SERVICE_LABOR"; description: string; quantity: string; unitPrice: string; discount: string }
  | { key: string; lineType: "RTO_PASS_THROUGH" | "INSURANCE_PASS_THROUGH"; description: string; unitPrice: string };

type Preview = {
  lines: { description: string; hsnSac: string | null; gstRate: string; taxableValue: string; cgst: string; sgst: string; igst: string; totalAmount: string; lineNetProfit?: string; lineType: string }[];
  saleType: string; interState: boolean; taxableTotal: string; cgstTotal: string; sgstTotal: string; igstTotal: string; gstInvoiceValue: string;
  passThroughTotal: string; tcsAmount: string; roundOff: string; grandTotal: string; paymentDifference: string;
  flags: { code: string; severity: string; message: string }[]; owner: boolean; netProfit?: string; marginPct?: string;
};

const uid = () => Math.random().toString(36).slice(2);

export function BillingDesk({ sellerState }: { sellerState: string }) {
  const [tab, setTab] = useState<"VEHICLE_SALE" | "SPARES_COUNTER" | "WORKSHOP_JOB_CARD">("VEHICLE_SALE");
  const [customer, setCustomer] = useState({ name: "", phone: "", gstin: "", address: "", regNo: "" });
  const [pos, setPos] = useState(sellerState);
  const [pay, setPay] = useState({ cash: "0", upi: "0", bank: "0", finance: "0" });
  const [financier, setFinancier] = useState("");
  const [exchange, setExchange] = useState("0");
  const [lines, setLines] = useState<DeskLine[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [showProfit, setShowProfit] = useState(true);
  const [ack269, setAck269] = useState(false);
  const [done, setDone] = useState<{ id: string; invoiceNumber: string } | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const gstinState = customer.gstin ? validateGstin(customer.gstin) : null;
  useEffect(() => { if (gstinState?.valid) setPos(gstinState.stateCode); }, [customer.gstin]); // eslint-disable-line react-hooks/exhaustive-deps

  const payload = useMemo(() => ({
    category: tab,
    customerName: customer.name || "Walk-in customer", customerPhone: customer.phone || "", customerGstin: customer.gstin || "",
    customerAddress: customer.address || undefined, vehicleRegNo: customer.regNo || undefined, placeOfSupply: pos,
    payments: pay, financierName: financier || undefined, exchangeBonus: exchange || "0", acknowledge269ST: ack269,
    lines: lines.map((l) => {
      switch (l.lineType) {
        case "VEHICLE": return { lineType: l.lineType, vehicleId: l.vehicleId, unitPrice: l.unitPrice || "0", discount: (Number(l.discount || 0) + Number(exchange || 0)).toString() };
        case "PART_OR_ACCESSORY": return { lineType: l.lineType, partId: l.partId, quantity: l.quantity || "0", unitPrice: l.unitPrice || "0", discount: l.discount || "0", workshopConsume: l.workshopConsume };
        case "SERVICE_LABOR": return { lineType: l.lineType, description: l.description, quantity: l.quantity || "1", unitPrice: l.unitPrice || "0", discount: l.discount || "0" };
        default: return { lineType: l.lineType, description: l.description, unitPrice: l.unitPrice || "0" };
      }
    }),
  }), [tab, customer, pos, pay, financier, exchange, ack269, lines]);

  // Debounced authoritative preview
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!lines.length) { setPreview(null); return; }
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const res = await fetch("/api/sales/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (res.ok) { setPreview(data); setPreviewErr(null); } else setPreviewErr(data.error ?? "Preview failed");
    }, 250);
  }, [payload, lines.length]);

  const fillBalance = (k: keyof typeof pay) => {
    if (!preview) return;
    const others = (Object.keys(pay) as (keyof typeof pay)[]).filter((x) => x !== k).reduce((a, x) => a + Number(pay[x] || 0), 0);
    setPay({ ...pay, [k]: Math.max(0, Number(preview.grandTotal) - others).toFixed(2) });
  };

  const submit = async () => {
    setBusy(true); setSubmitErr(null);
    const res = await fetch("/api/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setSubmitErr(data.error ?? "Could not save invoice");
    setDone({ id: data.id, invoiceNumber: data.invoiceNumber });
  };

  const reset = () => { setLines([]); setCustomer({ name: "", phone: "", gstin: "", address: "", regNo: "" }); setPay({ cash: "0", upi: "0", bank: "0", finance: "0" }); setDone(null); setAck269(false); setExchange("0"); setFinancier(""); setPos(sellerState); };

  const addVehicle = (v: Vehicle) => setLines((ls) => [...ls.filter((l) => l.lineType !== "VEHICLE"),
    { key: uid(), lineType: "VEHICLE", vehicleId: v.id, label: `${v.model} ${v.variant ?? ""} · ${v.color ?? ""} · …${v.chassisNo.slice(-6)} · GST ${Number(v.gstRate)}%`, unitPrice: v.exShowroomPrice ?? "", discount: "0" }]);
  const addPart = (p: Part) => setLines((ls) => {
    const existing = ls.find((l) => l.lineType === "PART_OR_ACCESSORY" && l.partId === p.id);
    if (existing && existing.lineType === "PART_OR_ACCESSORY") return ls.map((l) => (l === existing ? { ...existing, quantity: String(Number(existing.quantity) + 1) } : l));
    return [...ls, { key: uid(), lineType: "PART_OR_ACCESSORY", partId: p.id, label: `${p.name} (${p.sku})`, quantity: "1", unitPrice: p.defaultSellPrice, discount: "0", stock: p.currentStockQty, workshopConsume: tab === "WORKSHOP_JOB_CARD" }];
  });
  const setLine = (key: string, patch: Record<string, unknown>) => setLines((ls) => ls.map((l) => (l.key === key ? ({ ...l, ...patch } as DeskLine) : l)));

  const flag269 = preview?.flags.find((f) => f.code === "SEC_269ST_CASH");
  const blockers = preview?.flags.filter((f) => f.severity === "BLOCKER") ?? [];

  if (done) return (
    <Card className="mx-auto max-w-lg p-8 text-center">
      <div className="text-lg font-semibold">Invoice {done.invoiceNumber} saved ✅</div>
      <p className="mt-1 text-sm text-slate-500">Stock updated. The invoice is included in GSTR-1 for its period.</p>
      <div className="mt-5 flex justify-center gap-2">
        <Link href={`/invoices/${done.id}/print`} target="_blank"><Button variant="outline">Print A4</Button></Link>
        <Link href={`/invoices/${done.id}/print?format=thermal`} target="_blank"><Button variant="outline">Print thermal (80mm)</Button></Link>
        <Button onClick={reset}>New bill</Button>
      </div>
    </Card>
  );

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[3fr_2fr]">
      <div className="space-y-4">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {([["VEHICLE_SALE", "Tab 1 · Vehicle Deal"], ["SPARES_COUNTER", "Tab 2 · Spares Counter"], ["WORKSHOP_JOB_CARD", "Workshop Job Card"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => { setTab(k); setLines([]); }} className={cn("flex-1 rounded-md px-3 py-2 text-sm", tab === k ? "bg-white font-medium shadow-sm" : "text-slate-600")}>{label}</button>
          ))}
        </div>

        <Card className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-3">
          <div><Label>Customer name</Label><Input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} /></div>
          <div><Label>Mobile</Label><Input inputMode="numeric" maxLength={10} value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value.replace(/\D/g, "") })} /></div>
          <div><Label>Buyer GSTIN (B2B only)</Label>
            <Input className={cn(customer.gstin && !gstinState?.valid && "border-accent")} value={customer.gstin} onChange={(e) => setCustomer({ ...customer, gstin: e.target.value.toUpperCase().trim() })} placeholder="15-char GSTIN" />
            {customer.gstin && gstinState && !gstinState.valid && <p className="mt-0.5 text-[11px] text-accent">{gstinState.reason}</p>}
          </div>
          <div><Label>Place of supply</Label>
            <Select value={pos} onChange={(e) => setPos(e.target.value)}>{Object.entries(GST_STATES).map(([c, n]) => <option key={c} value={c}>{c} – {n}</option>)}</Select>
          </div>
          <div className="lg:col-span-2"><Label>Address</Label><Input value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} /></div>
          {tab === "WORKSHOP_JOB_CARD" && <div><Label>Vehicle reg. no.</Label><Input value={customer.regNo} onChange={(e) => setCustomer({ ...customer, regNo: e.target.value.toUpperCase() })} placeholder="UP32AB1234" /></div>}
        </Card>

        {tab === "VEHICLE_SALE" && <Picker<Vehicle> kind="vehicles" placeholder="Search IN_STOCK by model or last 6 of chassis…" onPick={addVehicle}
          render={(v) => <><span className="font-medium">{v.model} {v.variant}</span> <span className="text-slate-500">· {v.color} · …{v.chassisNo.slice(-6)}</span> <Badge tone={v.fuelType === "EV" ? "green" : "slate"}>{Number(v.gstRate)}%</Badge></>} />}
        <Picker<Part> kind="parts" placeholder={tab === "VEHICLE_SALE" ? "Add bundled accessory (helmet, guard, bag)…" : "Scan barcode / type SKU or name, Enter to add…"} onPick={addPart} enterPicksFirst
          render={(p) => <><span className="font-medium">{p.name}</span> <span className="text-slate-500">· {p.sku} · stock {Number(p.currentStockQty)}</span> <span className="num">{inr(p.defaultSellPrice)}</span></>} />

        <Card>
          <CardHeader title="Invoice lines" subtitle="Vehicle & counter prices are GST-inclusive; labour is entered before GST." right={
            <div className="flex gap-2">
              {tab !== "VEHICLE_SALE" && <Button size="sm" variant="outline" onClick={() => setLines([...lines, { key: uid(), lineType: "SERVICE_LABOR", description: "General service labour", quantity: "1", unitPrice: "450", discount: "0" }])}><Wrench className="h-3 w-3" /> Labour (SAC 998729)</Button>}
              {tab === "VEHICLE_SALE" && <>
                <Button size="sm" variant="outline" onClick={() => setLines([...lines, { key: uid(), lineType: "RTO_PASS_THROUGH", description: "RTO registration & road tax (pure agent)", unitPrice: "0" }])}><Plus className="h-3 w-3" /> RTO</Button>
                <Button size="sm" variant="outline" onClick={() => setLines([...lines, { key: uid(), lineType: "INSURANCE_PASS_THROUGH", description: "Insurance premium (pure agent)", unitPrice: "0" }])}><Plus className="h-3 w-3" /> Insurance</Button>
              </>}
            </div>
          } />
          <table className="tbl">
            <thead><tr><th>Item</th><th className="w-20">Qty</th><th className="w-32">Price ₹</th><th className="w-28">Discount ₹</th><th className="w-28 text-right">Line total</th>{preview?.owner && showProfit && <th className="w-24 text-right">Profit</th>}<th className="w-8"></th></tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const pv = preview?.lines[i];
                const pass = l.lineType === "RTO_PASS_THROUGH" || l.lineType === "INSURANCE_PASS_THROUGH";
                return (
                  <tr key={l.key}>
                    <td>
                      {"label" in l ? <div className="text-sm">{l.label}</div> : <input className="cell-input" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} />}
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {pass ? <Badge tone="amber">Pass-through · no GST · not revenue</Badge> : pv ? `HSN ${pv.hsnSac} · ${Number(pv.gstRate)}% · taxable ${inr(pv.taxableValue)}` : ""}
                        {l.lineType === "PART_OR_ACCESSORY" && Number(l.quantity) > Number(l.stock) && <span className="ml-2 text-accent">Only {Number(l.stock)} in stock</span>}
                      </div>
                    </td>
                    <td>{"quantity" in l && l.lineType !== "SERVICE_LABOR" ? <input className="cell-input num" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /> : l.lineType === "SERVICE_LABOR" ? <input className="cell-input num" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /> : <span className="px-1.5 text-slate-400">1</span>}</td>
                    <td><input className="cell-input num" value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} /></td>
                    <td>{"discount" in l ? <input className="cell-input num" value={l.discount} onChange={(e) => setLine(l.key, { discount: e.target.value })} /> : null}</td>
                    <td className="num text-right">{pv ? inr(pv.totalAmount) : "—"}</td>
                    {preview?.owner && showProfit && <td className={cn("num text-right text-xs", pv?.lineNetProfit && Number(pv.lineNetProfit) < 0 ? "text-accent" : "text-emerald-700")}>{pv?.lineNetProfit && !pass ? inr(pv.lineNetProfit) : ""}</td>}
                    <td><button onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><Trash2 className="h-4 w-4 text-slate-400" /></button></td>
                  </tr>
                );
              })}
              {!lines.length && <tr><td colSpan={7} className="py-8 text-center text-sm text-slate-400">Search above to add a {tab === "VEHICLE_SALE" ? "vehicle" : "part or labour line"}</td></tr>}
            </tbody>
          </table>
          {tab === "VEHICLE_SALE" && (
            <div className="grid grid-cols-2 gap-3 border-t p-4">
              <div><Label>Exchange bonus ₹ (reduces vehicle price)</Label><Input value={exchange} onChange={(e) => setExchange(e.target.value)} /></div>
              <div><Label>Hypothecation / financier</Label><Input value={financier} onChange={(e) => setFinancier(e.target.value)} placeholder="e.g. TVS Credit Services" /></div>
            </div>
          )}
        </Card>
      </div>

      {/* ── Summary column ── */}
      <div className="space-y-4">
        <Card className="sticky top-4">
          <CardHeader title="Bill summary" right={
            <div className="flex items-center gap-1">
              {preview && <Badge tone="blue">{preview.saleType}{preview.interState ? " · IGST" : " · CGST+SGST"}</Badge>}
            </div>
          } />
          <div className="space-y-1.5 p-4 text-sm">
            {previewErr && <p className="text-xs text-accent">{previewErr}</p>}
            <Row k="Taxable value" v={preview?.taxableTotal} />
            {preview?.interState ? <Row k="IGST" v={preview?.igstTotal} /> : <><Row k="CGST" v={preview?.cgstTotal} /><Row k="SGST" v={preview?.sgstTotal} /></>}
            <Row k="GST invoice value" v={preview?.gstInvoiceValue} bold />
            {preview && Number(preview.passThroughTotal) > 0 && <Row k="RTO / insurance (pure agent)" v={preview.passThroughTotal} />}
            {preview && Number(preview.tcsAmount) > 0 && <Row k="TCS u/s 206C(1F)" v={preview.tcsAmount} />}
            {preview && Number(preview.roundOff) !== 0 && <Row k="Round off" v={preview.roundOff} />}
            <div className="flex justify-between border-t pt-2 text-lg font-semibold"><span>Collect from customer</span><span className="num">{preview ? inr(preview.grandTotal) : "—"}</span></div>

            {preview?.owner && (
              <div className="mt-2 flex items-center justify-between rounded-full bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                {showProfit ? <span>Owner profit: <b className="num">{inr(preview.netProfit ?? 0)}</b> · margin {preview.marginPct}%</span> : <span>Profit hidden</span>}
                <button onClick={() => setShowProfit(!showProfit)}>{showProfit ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</button>
              </div>
            )}
          </div>
          <div className="space-y-2 border-t p-4">
            <div className="text-xs font-medium text-slate-600">Payment split</div>
            {(["cash", "upi", "bank", "finance"] as const).map((k) => (
              <div key={k} className="flex items-center gap-2">
                <span className="w-16 text-xs capitalize text-slate-500">{k === "bank" ? "Bank/Card" : k}</span>
                <Input className="num h-8" value={pay[k]} onChange={(e) => setPay({ ...pay, [k]: e.target.value })} />
                <Button size="sm" variant="ghost" onClick={() => fillBalance(k)}>Balance</Button>
              </div>
            ))}
            {preview && Number(preview.paymentDifference) !== 0 && <p className="text-xs text-amber-700">Unallocated: {inr(preview.paymentDifference)}</p>}
          </div>
          {flag269 && (
            <div className="mx-4 mb-3 rounded-lg border-2 border-accent bg-red-50 p-3 text-xs text-red-900">
              <div className="mb-1 flex items-center gap-1 font-semibold"><AlertTriangle className="h-4 w-4" /> Section 269ST — cash limit</div>
              {flag269.message}
              {preview?.owner
                ? <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={ack269} onChange={(e) => setAck269(e.target.checked)} /> Owner override — I accept the compliance risk</label>
                : <div className="mt-2 font-medium">Take the extra amount by UPI/bank, or ask the owner to save this bill.</div>}
            </div>
          )}
          {preview?.flags.filter((f) => f.code !== "SEC_269ST_CASH" && f.code !== "PAYMENT_MISMATCH").map((f) => (
            <div key={f.code} className={cn("mx-4 mb-2 rounded-md px-3 py-2 text-xs", f.severity === "BLOCKER" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900")}>{f.message}</div>
          ))}
          <div className="p-4 pt-1">
            {submitErr && <p className="mb-2 text-xs text-accent">{submitErr}</p>}
            <Button size="lg" className="w-full" disabled={!preview || busy || blockers.length > 0 || (!!flag269 && !ack269) || !customer.name} onClick={submit}>
              {busy ? "Saving…" : "Save GST invoice"}
            </Button>
            {!customer.name && lines.length > 0 && <p className="mt-1 text-center text-[11px] text-slate-500">Enter customer name to save</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}

const Row = ({ k, v, bold }: { k: string; v?: string; bold?: boolean }) => (
  <div className={cn("flex justify-between", bold && "font-medium")}><span className="text-slate-600">{k}</span><span className="num">{v !== undefined ? inr(v) : "—"}</span></div>
);

function Picker<T extends { id: string }>({ kind, placeholder, onPick, render, enterPicksFirst }: { kind: "vehicles" | "parts"; placeholder: string; onPick: (t: T) => void; render: (t: T) => React.ReactNode; enterPicksFirst?: boolean }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await fetch(`/api/search?kind=${kind}&q=${encodeURIComponent(q)}`);
      if (res.ok) setRows(await res.json());
    }, 150);
    return () => clearTimeout(t);
  }, [q, kind]);
  return (
    <div className="relative">
      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
      <Input className="pl-9" value={q} placeholder={placeholder} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "Enter" && enterPicksFirst && rows[0]) { e.preventDefault(); onPick(rows[0]); setQ(""); } }} />
      {open && rows.length > 0 && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-white shadow-lg">
          {rows.map((r) => <button key={r.id} onMouseDown={() => { onPick(r); setQ(""); setOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50">{render(r)}</button>)}
        </div>
      )}
    </div>
  );
}
