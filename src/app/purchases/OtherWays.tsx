"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Loader2, PencilLine } from "lucide-react";
import { Button, Card, Input, Label, Select, cn } from "@/components/ui";

type Supplier = { id: string; name: string; gstin: string | null };

/** No-AI ways to add purchase bills: Excel upload (e.g. a file prepared in Claude chat) or typing a bill by hand. */
export function OtherWays() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [manual, setManual] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [f, setF] = useState({ sourceType: "TVS_OEM", supplierId: "", newSupplierName: "", newSupplierGstin: "", billNo: "", billDate: new Date().toISOString().slice(0, 10) });

  useEffect(() => { if (manual) fetch("/api/search?kind=suppliers").then((r) => r.json()).then(setSuppliers); }, [manual]);

  const uploadExcel = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/purchases/excel", { method: "POST", body: fd });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error ?? "Could not read the Excel file" });
    const list = data as { id: string; billNo: string; supplier: string; duplicate: boolean }[];
    const dups = list.filter((b) => b.duplicate).length;
    setMsg({ ok: true, text: `${list.length - dups} bill(s) added for checking${dups ? `, ${dups} already existed` : ""}. Open each one below, check it against the paper bill and click Verify.` });
    if (list.length === 1) router.push(`/purchases/${list[0].id}`); else router.refresh();
  };

  const createManual = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/purchases/manual", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, supplierId: f.supplierId || undefined }) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error ?? (data.issues?.[0]?.message ?? "Could not create the bill") });
    router.push(`/purchases/${data.id}`);
  };

  return (
    <Card className="mt-4 p-5">
      <div className="text-sm font-medium">No AI key? Add bills these ways</div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50", busy && "pointer-events-none opacity-50")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />} Upload Excel
          <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { uploadExcel(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <Button variant="outline" onClick={() => setManual(!manual)}><PencilLine className="h-4 w-4" /> Enter bill by hand</Button>
        <a href="/api/templates/purchases" className="text-sm text-brand underline">Download blank Excel template</a>
      </div>
      {manual && (
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 lg:grid-cols-3">
          <div><Label>Bill type</Label>
            <Select value={f.sourceType} onChange={(e) => setF({ ...f, sourceType: e.target.value })}>
              <option value="TVS_OEM">TVS Motor (bikes / genuine parts)</option><option value="LOCAL_MULTI_SUPPLIER">Local supplier</option>
            </Select></div>
          <div><Label>Supplier</Label>
            <Select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}>
              <option value="">＋ New supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select></div>
          {!f.supplierId && <>
            <div><Label>New supplier name</Label><Input value={f.newSupplierName} onChange={(e) => setF({ ...f, newSupplierName: e.target.value })} /></div>
            <div><Label>Supplier GSTIN (if on bill)</Label><Input value={f.newSupplierGstin} onChange={(e) => setF({ ...f, newSupplierGstin: e.target.value.toUpperCase() })} /></div>
          </>}
          <div><Label>Bill no.</Label><Input value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} /></div>
          <div><Label>Bill date</Label><Input type="date" value={f.billDate} onChange={(e) => setF({ ...f, billDate: e.target.value })} /></div>
          <div className="col-span-full flex justify-end"><Button disabled={busy || !f.billNo} onClick={createManual}>Continue — type the items</Button></div>
        </div>
      )}
      {msg && <p className={cn("mt-3 text-sm", msg.ok ? "text-emerald-700" : "text-accent")}>{msg.text}</p>}
    </Card>
  );
}
