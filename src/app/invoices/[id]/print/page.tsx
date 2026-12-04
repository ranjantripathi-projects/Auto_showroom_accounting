import { notFound } from "next/navigation";
import { prisma, getSettings } from "@/server/db";
import { D, inr } from "@/lib/money";
import { displayDate } from "@/lib/dates";
import { posLabel } from "@/lib/gst/states";
import { rupeesInWords } from "@/lib/amountInWords";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";

const TITLE = { VEHICLE_SALE: "TAX INVOICE — VEHICLE", SPARES_COUNTER: "TAX INVOICE — SPARES", WORKSHOP_JOB_CARD: "TAX INVOICE — WORKSHOP JOB CARD" } as const;

/** Rule 46-compliant GST invoice. ?format=thermal renders an 80mm roll layout. Use the browser's "Save as PDF". */
export default async function PrintInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string }> }) {
  const { id } = await params;
  const { format } = await searchParams;
  const [inv, s] = await Promise.all([prisma.salesInvoice.findUnique({ where: { id }, include: { lines: true } }), getSettings()]);
  if (!inv) notFound();
  const thermal = format === "thermal";
  const taxed = inv.lines.filter((l) => l.lineType !== "RTO_PASS_THROUGH" && l.lineType !== "INSURANCE_PASS_THROUGH");
  const passed = inv.lines.filter((l) => !taxed.includes(l));
  const inter = D(inv.igstTotal).gt(0);

  return (
    <div className={thermal ? "mx-auto w-[80mm] bg-white p-2 font-mono text-[10px] leading-tight" : "mx-auto max-w-[210mm] bg-white p-8 text-[12px]"}>
      <style>{thermal ? "@page { size: 80mm auto; margin: 2mm; }" : "@page { size: A4; margin: 12mm; }"}</style>
      <PrintButton />
      {inv.status === "CANCELLED" && <div className="mb-2 border-2 border-red-600 p-1 text-center font-bold text-red-600">CANCELLED</div>}
      <div className={thermal ? "text-center" : "flex justify-between border-b pb-3"}>
        <div>
          <div className={thermal ? "text-[12px] font-bold" : "text-lg font-bold"}>{s.tradeName}</div>
          <div>{s.legalName}</div><div>{s.address}</div><div>GSTIN: <b>{s.gstin}</b> · State: {posLabel(s.stateCode)}</div>{s.phone && <div>Ph: {s.phone}</div>}
        </div>
        <div className={thermal ? "mt-1 border-y py-1" : "text-right"}>
          <div className="font-bold">{TITLE[inv.category]}</div>
          <div>No: <b>{inv.invoiceNumber}</b></div><div>Date: {displayDate(inv.invoiceDate)}</div>
          <div>Place of supply: {posLabel(inv.placeOfSupply)}</div><div>Reverse charge: No</div>
        </div>
      </div>

      <div className={thermal ? "my-1" : "my-3 grid grid-cols-2 gap-4"}>
        <div><div className="font-semibold">Bill to</div><div>{inv.customerName}</div>{inv.customerAddress && <div>{inv.customerAddress}</div>}{inv.customerPhone && <div>Ph: {inv.customerPhone}</div>}{inv.customerGstin && <div>GSTIN: <b>{inv.customerGstin}</b></div>}</div>
        <div>{inv.vehicleRegNo && <div>Vehicle reg.: <b>{inv.vehicleRegNo}</b></div>}{inv.financierName && Number(inv.financeAmount) > 0 && <div>Hypothecated to: <b>{inv.financierName}</b></div>}</div>
      </div>

      <table className="w-full border-collapse">
        <thead><tr className="border-y text-left">
          <th className="py-1">#</th><th>Description</th>{!thermal && <th>HSN/SAC</th>}<th className="text-right">Qty</th>{!thermal && <th className="text-right">Rate</th>}{!thermal && <th className="text-right">Disc.</th>}
          <th className="text-right">Taxable</th><th className="text-right">GST%</th>{!thermal && (inter ? <th className="text-right">IGST</th> : <><th className="text-right">CGST</th><th className="text-right">SGST</th></>)}<th className="text-right">Total</th>
        </tr></thead>
        <tbody>{taxed.map((l, i) => (
          <tr key={l.id} className="border-b align-top">
            <td className="py-1">{i + 1}</td><td className="pr-2">{l.description}{thermal && <div>HSN {l.hsnSac}</div>}</td>{!thermal && <td>{l.hsnSac}</td>}
            <td className="text-right">{D(l.quantity).toString()}</td>{!thermal && <td className="text-right">{inr(l.unitPrice)}</td>}{!thermal && <td className="text-right">{inr(l.discount)}</td>}
            <td className="text-right">{inr(l.taxableValue)}</td><td className="text-right">{D(l.gstRate).toString()}</td>
            {!thermal && (inter ? <td className="text-right">{inr(l.igst)}</td> : <><td className="text-right">{inr(l.cgst)}</td><td className="text-right">{inr(l.sgst)}</td></>)}
            <td className="text-right">{inr(l.totalAmount)}</td>
          </tr>))}
        </tbody>
      </table>

      <div className={thermal ? "mt-1" : "mt-3 ml-auto w-80"}>
        <Row k="Taxable value" v={inr(inv.taxableTotal)} />
        {inter ? <Row k="IGST" v={inr(inv.igstTotal)} /> : <><Row k="CGST" v={inr(inv.cgstTotal)} /><Row k="SGST" v={inr(inv.sgstTotal)} /></>}
        <Row k="Invoice value (GST)" v={inr(inv.gstInvoiceValue)} bold />
      </div>

      {passed.length > 0 && (
        <div className={thermal ? "mt-1 border-t pt-1" : "mt-4 rounded border p-3"}>
          <div className="font-semibold">Reimbursements as pure agent (Rule 33, CGST Rules) — not part of value of supply</div>
          {passed.map((l) => <Row key={l.id} k={l.description} v={inr(l.totalAmount)} />)}
        </div>
      )}
      <div className={thermal ? "mt-1 border-t pt-1" : "mt-3 ml-auto w-80"}>
        {D(inv.tcsAmount).gt(0) && <Row k="TCS u/s 206C(1F)" v={inr(inv.tcsAmount)} />}
        {!D(inv.roundOff).isZero() && <Row k="Round off" v={inr(inv.roundOff)} />}
        <Row k="Amount payable" v={inr(inv.grandTotal)} bold />
      </div>
      <div className="mt-2 italic">{rupeesInWords(inv.grandTotal.toString())}</div>
      <div className="mt-2">Paid — Cash {inr(inv.cashAmount)} · UPI {inr(inv.upiAmount)} · Bank {inr(inv.bankAmount)} · Finance {inr(inv.financeAmount)}</div>
      <div className={thermal ? "mt-3 text-center" : "mt-10 flex justify-between"}>
        <div className="text-[10px] text-slate-500">This is a computer-generated invoice.</div>
        <div className="text-right">For {s.legalName}<div className="mt-8">Authorised Signatory</div></div>
      </div>
    </div>
  );
}

const Row = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => (
  <div className={`flex justify-between ${bold ? "font-bold" : ""}`}><span>{k}</span><span>{v}</span></div>
);
