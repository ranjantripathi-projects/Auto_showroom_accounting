import Link from "next/link";
import { prisma } from "@/server/db";
import { currentUser } from "@/server/auth";
import { Badge, Button, Card, Input, PageTitle } from "@/components/ui";
import { inr } from "@/lib/money";
import { displayDate } from "@/lib/dates";
import { CancelButton } from "./CancelButton";

export const dynamic = "force-dynamic";

/** Invoice list for reprinting. Staff see the last 30 days; the owner sees everything and can cancel. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const user = await currentUser();
  const owner = user?.role === "OWNER";
  const since = new Date(Date.now() - 30 * 86_400_000);
  const term = q.trim();
  const rows = await prisma.salesInvoice.findMany({
    where: {
      ...(owner ? {} : { invoiceDate: { gte: since } }),
      ...(term ? { OR: [
        { invoiceNumber: { contains: term, mode: "insensitive" } }, { customerName: { contains: term, mode: "insensitive" } },
        { customerPhone: { contains: term } }, { lines: { some: { description: { contains: term, mode: "insensitive" } } } },
      ] } : {}),
    },
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }], take: 100,
    select: { id: true, invoiceNumber: true, invoiceDate: true, customerName: true, customerPhone: true, category: true, grandTotal: true, status: true, createdBy: true },
  });
  return (
    <div>
      <PageTitle title="Invoices & Reprint" subtitle={owner ? "All invoices" : "Invoices from the last 30 days"} right={<Link href="/billing"><Button>New bill</Button></Link>} />
      <form className="mb-4 flex max-w-xl gap-2">
        <Input name="q" defaultValue={q} placeholder="Search invoice no., customer, mobile or last 6 of chassis" />
        <Button variant="outline" type="submit">Search</Button>
      </form>
      <Card className="overflow-x-auto">
        <table className="tbl min-w-[720px]">
          <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Type</th><th className="text-right">Amount</th><th>Made by</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{r.invoiceNumber}</td>
                <td>{displayDate(r.invoiceDate)}</td>
                <td>{r.customerName}<div className="text-xs text-slate-500">{r.customerPhone}</div></td>
                <td>{r.status === "CANCELLED" ? <Badge tone="red">Cancelled</Badge> : <Badge>{r.category === "VEHICLE_SALE" ? "Vehicle" : r.category === "SPARES_COUNTER" ? "Spares" : "Workshop"}</Badge>}</td>
                <td className="num text-right">{inr(r.grandTotal)}</td>
                <td className="text-xs text-slate-500">{r.createdBy ?? "—"}</td>
                <td className="whitespace-nowrap text-right">
                  <Link href={`/invoices/${r.id}/print`} target="_blank"><Button size="sm" variant="outline">A4</Button></Link>{" "}
                  <Link href={`/invoices/${r.id}/print?format=thermal`} target="_blank"><Button size="sm" variant="outline">Thermal</Button></Link>
                  {owner && r.status === "ISSUED" && <> <CancelButton id={r.id} number={r.invoiceNumber} /></>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="py-8 text-center text-slate-400">No invoices found</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
