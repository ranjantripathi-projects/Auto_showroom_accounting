import { getSettings } from "@/server/db";
import { PageTitle } from "@/components/ui";
import { BillingDesk } from "./BillingDesk";
import { needsSetup } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const s = await getSettings();
  return (
    <div>
      <PageTitle title="Billing Desk" subtitle={`${s.tradeName} · GSTIN ${s.gstin} · ${s.stateName}`} />
      {needsSetup(s) && <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">Showroom details are not set yet. The owner must enter the real name, address and GSTIN in <b>Settings</b> before bills can be saved.</div>}
      <BillingDesk sellerState={s.stateCode} />
    </div>
  );
}
