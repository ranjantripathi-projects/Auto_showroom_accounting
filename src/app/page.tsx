import Link from "next/link";
import { prisma, getSettings } from "@/server/db";
import { gstr3b } from "@/server/gst";
import { Badge, Card, CardHeader, PageTitle, Stat } from "@/components/ui";
import { D, Decimal, inr, sum } from "@/lib/money";
import { displayDate, istToday, periodOf } from "@/lib/dates";
import { DashboardCharts } from "./DashboardCharts";
import { needsSetup } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const settings = await getSettings();
  const today = istToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const ninetyAgo = new Date(today.getTime() - 89 * 86_400_000);

  const [monthInv, todayAgg, inStock, parts, recent, pending, last90, s3b] = await Promise.all([
    prisma.salesInvoice.findMany({ where: { status: "ISSUED", invoiceDate: { gte: monthStart, lt: tomorrow } }, select: { category: true, taxableTotal: true, netProfit: true, lines: { where: { lineType: "VEHICLE" }, select: { vehicle: { select: { model: true } } } } } }),
    prisma.salesInvoice.aggregate({ where: { status: "ISSUED", invoiceDate: today }, _sum: { cashAmount: true, upiAmount: true, bankAmount: true, financeAmount: true } }),
    prisma.vehicleInventory.groupBy({ by: ["model"], where: { status: "IN_STOCK" }, _count: { _all: true } }),
    prisma.partsAndAccessories.findMany({ select: { name: true, currentStockQty: true, lowStockThreshold: true, avgPurchaseCost: true } }),
    prisma.salesInvoice.findMany({ orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }], take: 8, select: { id: true, invoiceNumber: true, invoiceDate: true, customerName: true, category: true, grandTotal: true, saleType: true, status: true } }),
    prisma.purchaseInvoice.count({ where: { verificationStatus: "PENDING_REVIEW" } }),
    prisma.salesInvoice.findMany({ where: { status: "ISSUED", invoiceDate: { gte: ninetyAgo, lt: tomorrow } }, select: { invoiceDate: true, category: true, taxableTotal: true } }),
    gstr3b(periodOf(today)),
  ]);

  const revenue = sum(monthInv.map((i) => i.taxableTotal));
  const profit = sum(monthInv.map((i) => i.netProfit));
  const unitsByModel = new Map<string, number>();
  monthInv.forEach((i) => i.lines.forEach((l) => l.vehicle && unitsByModel.set(l.vehicle.model, (unitsByModel.get(l.vehicle.model) ?? 0) + 1)));
  const units = [...unitsByModel.values()].reduce((a, b) => a + b, 0);
  const low = parts.filter((p) => D(p.currentStockQty).lte(D(p.lowStockThreshold)));
  const stockValue = parts.reduce((a, p) => a.plus(D(p.currentStockQty).mul(D(p.avgPurchaseCost))), new Decimal(0));

  const daily = new Map<string, { date: string; VEHICLE_SALE: number; SPARES_COUNTER: number; WORKSHOP_JOB_CARD: number }>();
  for (let d = 0; d < 90; d++) {
    const k = new Date(ninetyAgo.getTime() + d * 86_400_000).toISOString().slice(0, 10);
    daily.set(k, { date: k.slice(5), VEHICLE_SALE: 0, SPARES_COUNTER: 0, WORKSHOP_JOB_CARD: 0 });
  }
  last90.forEach((i) => { const row = daily.get(i.invoiceDate.toISOString().slice(0, 10)); if (row) row[i.category] += Number(D(i.taxableTotal).toFixed(0)); });

  return (
    <div>
      <PageTitle title="Executive Dashboard" subtitle={`${settings.tradeName} · ${displayDate(today)} · figures exclude RTO/insurance pass-throughs`} />
      {needsSetup(settings) && <Link href="/settings" className="mb-4 block rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">👉 First step: open <b>Settings</b> and enter your showroom&apos;s legal name, address and GSTIN.</Link>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="This month · taxable sales" value={inr(revenue, false)} hint={`${units} vehicles · ${monthInv.length} invoices`} />
        <Stat label="This month · net profit" value={inr(profit, false)} tone={profit.isNegative() ? "bad" : "good"} hint={revenue.isZero() ? "" : `${profit.div(revenue).mul(100).toFixed(1)}% margin`} />
        <Stat label="Today · cash / UPI" value={`${inr(D(todayAgg._sum.cashAmount), false)} / ${inr(D(todayAgg._sum.upiAmount), false)}`} hint={`Bank ${inr(D(todayAgg._sum.bankAmount), false)} · Finance ${inr(D(todayAgg._sum.financeAmount), false)}`} />
        <Stat label="GST cash payable (MTD est.)" value={inr(s3b.totalCashPayable, false)} tone="bad" hint={`ITC available ${inr(s3b.itc.igst.plus(s3b.itc.cgst).plus(s3b.itc.sgst), false)}`} />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Daily taxable sales — last 90 days" />
          <div className="h-72 p-4"><DashboardCharts data={[...daily.values()]} /></div>
        </Card>
        <Card>
          <CardHeader title="Vehicles in stock" subtitle={`${inStock.reduce((a, v) => a + v._count._all, 0)} units`} right={<Link href="/inventory" className="text-xs text-brand">Ledger →</Link>} />
          <table className="tbl"><tbody>{inStock.sort((a, b) => b._count._all - a._count._all).map((v) => <tr key={v.model}><td>{v.model}</td><td className="num text-right font-medium">{v._count._all}</td></tr>)}</tbody></table>
        </Card>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Recent invoices" right={<Link href="/billing" className="text-xs text-brand">New bill →</Link>} />
          <table className="tbl">
            <thead><tr><th>No.</th><th>Date</th><th>Customer</th><th>Type</th><th className="text-right">Total</th></tr></thead>
            <tbody>{recent.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/invoices/${r.id}/print`} className="font-medium text-brand hover:underline">{r.invoiceNumber}</Link></td>
                <td>{displayDate(r.invoiceDate)}</td><td>{r.customerName}</td>
                <td><Badge tone={r.status === "CANCELLED" ? "red" : "slate"}>{r.status === "CANCELLED" ? "CANCELLED" : `${r.category.replace(/_/g, " ").toLowerCase()} · ${r.saleType}`}</Badge></td>
                <td className="num text-right">{inr(r.grandTotal)}</td>
              </tr>))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader title="Action items" />
          <div className="space-y-3 p-4 text-sm">
            <Link href="/purchases" className="flex justify-between rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><span>Purchase bills pending review</span><b>{pending}</b></Link>
            <div className="rounded-lg bg-red-50 px-3 py-2 text-red-900"><div className="flex justify-between"><span>Low-stock SKUs</span><b>{low.length}</b></div>
              <ul className="mt-1 text-xs">{low.slice(0, 5).map((p) => <li key={p.name}>{p.name} — {D(p.currentStockQty).toString()} left</li>)}</ul></div>
            <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"><span>Spares stock value (WAC)</span><b className="num">{inr(stockValue, false)}</b></div>
          </div>
        </Card>
      </div>
    </div>
  );
}
