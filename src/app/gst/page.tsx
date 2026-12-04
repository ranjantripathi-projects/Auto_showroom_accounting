import { getSettings } from "@/server/db";
import { PageTitle } from "@/components/ui";
import { istToday, pad2 } from "@/lib/dates";
import { GstCenter } from "./GstCenter";

export const dynamic = "force-dynamic";

export default async function GstPage() {
  const s = await getSettings();
  const t = istToday();
  // Default to the previous month — the one normally being filed.
  const prev = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
  return (
    <div>
      <PageTitle title="GST Filing Center" subtitle={`GSTIN ${s.gstin} · ${s.legalName}`} />
      <GstCenter defaultPeriod={`${pad2(prev.getUTCMonth() + 1)}${prev.getUTCFullYear()}`} gstin={s.gstin} />
    </div>
  );
}
