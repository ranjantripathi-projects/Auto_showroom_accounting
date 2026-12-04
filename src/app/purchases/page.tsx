import Link from "next/link";
import { prisma } from "@/server/db";
import { Badge, Card, CardHeader, PageTitle } from "@/components/ui";
import { Uploader } from "./Uploader";
import { OtherWays } from "./OtherWays";
import { QrPairModal } from "@/components/QrPairModal";
import { inr } from "@/lib/money";
import { displayDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function PurchasesPage() {
  const bills = await prisma.purchaseInvoice.findMany({ orderBy: [{ verificationStatus: "asc" }, { createdAt: "desc" }], take: 100, include: { supplier: true, _count: { select: { lines: true } } } });
  return (
    <div>
      <PageTitle title="Purchase Bills" subtitle="Upload TVS OEM invoices or local supplier bills — AI reads them, you verify side-by-side." right={<QrPairModal />} />
      <Uploader />
      <OtherWays />
      <Card className="mt-6">
        <CardHeader title="All purchase bills" subtitle="Unverified bills are excluded from ITC until you verify them." />
        <table className="tbl">
          <thead><tr><th>Status</th><th>Bill no.</th><th>Date</th><th>Supplier</th><th>Stream</th><th className="text-right">Taxable</th><th className="text-right">GST</th><th className="text-right">Total</th><th>ITC</th></tr></thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id} className="hover:bg-slate-50">
                <td><Badge tone={b.verificationStatus === "VERIFIED" ? "green" : b.verificationStatus === "REJECTED" ? "red" : "amber"}>{b.verificationStatus.replace("_", " ")}</Badge></td>
                <td><Link className="font-medium text-brand hover:underline" href={`/purchases/${b.id}`}>{b.invoiceNumber}</Link>{b.ocrWarnings.length > 0 && <span className="ml-1 text-[10px] text-amber-700">⚠ {b.ocrWarnings.length}</span>}</td>
                <td>{displayDate(b.invoiceDate)}</td>
                <td>{b.supplier?.name ?? "—"}</td>
                <td><Badge tone={b.sourceType === "TVS_OEM" ? "blue" : "slate"}>{b.sourceType === "TVS_OEM" ? "TVS OEM" : "Local"}</Badge></td>
                <td className="num text-right">{inr(b.taxableTotal)}</td>
                <td className="num text-right">{inr(b.cgst.plus(b.sgst).plus(b.igst))}</td>
                <td className="num text-right font-medium">{inr(b.grandTotal)}</td>
                <td>{b.itcEligible ? "✓" : <span className="text-accent">✗</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
