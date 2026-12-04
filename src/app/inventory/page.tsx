import { prisma } from "@/server/db";
import { Badge, Card, CardHeader, PageTitle } from "@/components/ui";
import { D, inr } from "@/lib/money";
import { displayDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ sku?: string }> }) {
  const { sku } = await searchParams;
  const [vehicles, parts, movements] = await Promise.all([
    prisma.vehicleInventory.findMany({ where: { status: { not: "SOLD" } }, orderBy: [{ model: "asc" }, { stockInDate: "asc" }] }),
    prisma.partsAndAccessories.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.stockMovement.findMany({ where: sku ? { part: { sku } } : {}, orderBy: { timestamp: "desc" }, take: 60, include: { part: { select: { name: true, sku: true } } } }),
  ]);
  const today = Date.now();
  return (
    <div className="space-y-5">
      <PageTitle title="Inventory & Stock Ledger" subtitle="Vehicles by chassis, spares at weighted-average cost, every movement logged." />
      <Card>
        <CardHeader title={`Vehicles in stock (${vehicles.length})`} subtitle="Ageing helps you push old stock first" />
        <div className="max-h-[420px] overflow-auto">
          <table className="tbl">
            <thead><tr><th>Model</th><th>Colour</th><th>Chassis</th><th>Engine</th><th>Fuel / GST</th><th className="text-right">Landed cost</th><th className="text-right">Ex-showroom</th><th>Age</th><th>Status</th></tr></thead>
            <tbody>{vehicles.map((v) => {
              const age = Math.floor((today - v.stockInDate.getTime()) / 86_400_000);
              return (
                <tr key={v.id}>
                  <td className="font-medium">{v.model} <span className="text-xs text-slate-500">{v.variant}</span></td><td>{v.color}</td>
                  <td className="font-mono text-xs">{v.chassisNo}</td><td className="font-mono text-xs">{v.engineNo}</td>
                  <td><Badge tone={v.fuelType === "EV" ? "green" : "slate"}>{v.fuelType} · {D(v.gstRate).toString()}%</Badge></td>
                  <td className="num text-right">{inr(D(v.basePurchaseCost).plus(D(v.freightPdiCost)))}</td>
                  <td className="num text-right">{v.exShowroomPrice ? inr(v.exShowroomPrice) : "—"}</td>
                  <td><Badge tone={age > 60 ? "red" : age > 30 ? "amber" : "slate"}>{age}d</Badge></td>
                  <td>{v.status}</td>
                </tr>);
            })}</tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader title={`Spares, helmets & accessories (${parts.length} SKUs)`} />
        <table className="tbl">
          <thead><tr><th>SKU</th><th>Name</th><th>Category</th><th>HSN</th><th className="text-right">On hand</th><th className="text-right">WAC</th><th className="text-right">Sell price</th><th className="text-right">Stock value</th></tr></thead>
          <tbody>{parts.map((p) => {
            const low = D(p.currentStockQty).lte(D(p.lowStockThreshold));
            return (
              <tr key={p.id} className={low ? "bg-red-50/50" : ""}>
                <td><a href={`/inventory?sku=${encodeURIComponent(p.sku)}`} className="font-mono text-xs text-brand hover:underline">{p.sku}</a></td>
                <td>{p.name}</td><td><Badge>{p.category}</Badge></td><td className="font-mono text-xs">{p.hsnCode}</td>
                <td className={`num text-right font-medium ${low ? "text-accent" : ""}`}>{D(p.currentStockQty).toString()}</td>
                <td className="num text-right">{inr(p.avgPurchaseCost)}</td><td className="num text-right">{inr(p.defaultSellPrice)}</td>
                <td className="num text-right">{inr(D(p.currentStockQty).mul(D(p.avgPurchaseCost)))}</td>
              </tr>);
          })}</tbody>
        </table>
      </Card>

      <Card>
        <CardHeader title={sku ? `Stock ledger · ${sku}` : "Stock ledger · latest movements"} right={sku && <a href="/inventory" className="text-xs text-brand">Show all</a>} />
        <table className="tbl">
          <thead><tr><th>When</th><th>Item</th><th>Movement</th><th className="text-right">Qty</th><th className="text-right">Unit cost</th><th>Note</th></tr></thead>
          <tbody>{movements.map((m) => (
            <tr key={m.id}>
              <td>{displayDate(m.timestamp)}</td><td>{m.part.name}</td>
              <td><Badge tone={m.movementType === "PURCHASE_IN" ? "green" : m.movementType === "ADJUSTMENT" ? "amber" : "slate"}>{m.movementType.replace("_", " ")}</Badge></td>
              <td className={`num text-right ${D(m.quantity).isNegative() ? "text-accent" : "text-emerald-700"}`}>{D(m.quantity).toString()}</td>
              <td className="num text-right">{inr(m.unitCost)}</td><td className="text-xs text-slate-500">{m.note}</td>
            </tr>))}</tbody>
        </table>
      </Card>
    </div>
  );
}
