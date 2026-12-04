import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma, getSettings, audit } from "@/server/db";
import { hashPassword, requireOwner } from "@/server/auth";
import { Badge } from "@/components/ui";
import { Button, Card, CardHeader, Input, Label, PageTitle } from "@/components/ui";
import { validateGstin } from "@/lib/gst/gstin";
import { GST_STATES } from "@/lib/gst/states";
import { D } from "@/lib/money";

export const dynamic = "force-dynamic";

async function _saveSettings(form: FormData) {
  await requireOwner();
  const gstin = String(form.get("gstin") ?? "").toUpperCase().trim();
  const chk = validateGstin(gstin);
  if (!chk.valid) throw new Error(`GSTIN invalid: ${chk.reason}`);
  const prefixes = ["vehicleInvoicePrefix", "sparesInvoicePrefix", "serviceInvoicePrefix"].map((k) => String(form.get(k) ?? "").toUpperCase());
  if (prefixes.some((p) => !/^[A-Z0-9]{1,6}$/.test(p))) throw new Error("Prefixes must be 1–6 letters/digits");
  if (new Set(prefixes).size !== 3) throw new Error("Vehicle, spares and workshop prefixes must all be different");
  const legalName = String(form.get("legalName") ?? "").trim();
  if (legalName.length < 3 || legalName === "YOUR LEGAL BUSINESS NAME") throw new Error("Enter your real legal business name");
  await prisma.showroomSettings.update({
    where: { id: 1 },
    data: {
      legalName, tradeName: String(form.get("tradeName")), address: String(form.get("address")),
      gstin, stateCode: chk.stateCode, stateName: GST_STATES[chk.stateCode] ?? "", phone: String(form.get("phone") ?? "") || null, financialYear: String(form.get("financialYear")),
      vehicleInvoicePrefix: prefixes[0], sparesInvoicePrefix: prefixes[1], serviceInvoicePrefix: prefixes[2],
      b2clThreshold: D(String(form.get("b2clThreshold"))),
    },
  });
  await audit("SETTINGS_UPDATED", "ShowroomSettings", "1");
  revalidatePath("/settings");
}

async function _saveRate(form: FormData) {
  await requireOwner();
  const id = Number(form.get("id"));
  const rate = D(String(form.get("rate")));
  if (rate.lt(0) || rate.gt(40)) throw new Error("Rate must be between 0 and 40");
  await prisma.hsnRate.update({ where: { id }, data: { rate, description: String(form.get("description")) } });
  await audit("HSN_RATE_UPDATED", "HsnRate", String(id), { rate: rate.toString() });
  revalidatePath("/settings");
}

async function _addUser(form: FormData) {
  await requireOwner();
  const name = String(form.get("name") ?? "").trim();
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const role = form.get("role") === "OWNER" ? "OWNER" : "STAFF";
  if (name.length < 2 || !/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error("Name and a username of 3–30 letters/digits are required");
  if (password.length < 6) throw new Error("Password must be at least 6 characters");
  await prisma.user.create({ data: { name, username, role, passwordHash: await hashPassword(password) } });
  await audit("USER_CREATED", "User", username, { role });
  revalidatePath("/settings");
}

async function _updateUser(form: FormData) {
  const me = await requireOwner();
  const id = String(form.get("id"));
  const password = String(form.get("password") ?? "");
  const action = String(form.get("action"));
  if (action === "toggle") {
    if (id === me.uid) throw new Error("You cannot disable your own account");
    const u = await prisma.user.findUniqueOrThrow({ where: { id } });
    await prisma.user.update({ where: { id }, data: { active: !u.active } });
  } else {
    if (password.length < 6) throw new Error("Password must be at least 6 characters");
    await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(password) } });
  }
  await audit(action === "toggle" ? "USER_TOGGLED" : "USER_PASSWORD_RESET", "User", id);
  revalidatePath("/settings");
}

/** Server actions report success/errors back to the page instead of crashing it. */
async function run(fn: () => Promise<void>) {
  let msg = "✅ Saved";
  try { await fn(); } catch (e) {
    const unique = typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
    msg = `❌ ${unique ? "That username is already taken" : e instanceof Error ? e.message : "Something went wrong"}`;
  }
  redirect(`/settings?msg=${encodeURIComponent(msg)}`);
}
async function saveSettings(form: FormData) { "use server"; await run(() => _saveSettings(form)); }
async function saveRate(form: FormData) { "use server"; await run(() => _saveRate(form)); }
async function addUser(form: FormData) { "use server"; await run(() => _addUser(form)); }
async function updateUser(form: FormData) { "use server"; await run(() => _updateUser(form)); }

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const [s, rates, users] = await Promise.all([
    getSettings(), prisma.hsnRate.findMany({ orderBy: [{ code: "asc" }, { variantKey: "asc" }] }),
    prisma.user.findMany({ orderBy: [{ role: "asc" }, { name: "asc" }] }),
  ]);
  return (
    <div className="space-y-5">
      <PageTitle title="Settings" subtitle="Showroom identity, invoice series, user accounts and the HSN/SAC rate master." />
      {msg && <div className={`rounded-lg px-4 py-3 text-sm ${msg.startsWith("✅") ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>{msg}</div>}
      <Card>
        <CardHeader title="Showroom" />
        <form action={saveSettings} className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-3">
          {([["legalName", "Legal name", s.legalName], ["tradeName", "Trade name", s.tradeName], ["gstin", "GSTIN", s.gstin], ["address", "Address", s.address], ["phone", "Phone", s.phone ?? ""], ["financialYear", "Financial year", s.financialYear],
            ["vehicleInvoicePrefix", "Vehicle invoice prefix", s.vehicleInvoicePrefix], ["sparesInvoicePrefix", "Spares invoice prefix", s.sparesInvoicePrefix], ["serviceInvoicePrefix", "Workshop invoice prefix", s.serviceInvoicePrefix],
            ["b2clThreshold", "B2CL threshold ₹", s.b2clThreshold.toString()]] as const).map(([name, label, val]) => (
            <div key={name}><Label>{label}</Label><Input name={name} defaultValue={val} /></div>
          ))}
          <div className="col-span-full flex justify-end"><Button type="submit">Save</Button></div>
        </form>
      </Card>
      <Card>
        <CardHeader title="User accounts" subtitle="Staff can only make bills, see recent invoices and print. They never see profit, purchases, stock value or GST." />
        <table className="tbl">
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Reset password</th><th></th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td className="font-mono text-xs">{u.username}</td>
              <td><Badge tone={u.role === "OWNER" ? "blue" : "slate"}>{u.role === "OWNER" ? "Owner" : "Staff"}</Badge></td>
              <td>{u.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>}</td>
              <td>
                <form action={updateUser} className="flex gap-2">
                  <input type="hidden" name="id" value={u.id} /><input type="hidden" name="action" value="password" />
                  <Input name="password" type="password" placeholder="New password" className="h-8 w-40" />
                  <Button size="sm" variant="outline" type="submit">Set</Button>
                </form>
              </td>
              <td>
                <form action={updateUser}>
                  <input type="hidden" name="id" value={u.id} /><input type="hidden" name="action" value="toggle" />
                  <Button size="sm" variant="ghost" type="submit">{u.active ? "Disable" : "Enable"}</Button>
                </form>
              </td>
            </tr>))}
          </tbody>
        </table>
        <form action={addUser} className="grid grid-cols-2 gap-3 border-t p-4 lg:grid-cols-5">
          <div><Label>Name</Label><Input name="name" placeholder="e.g. Suresh" /></div>
          <div><Label>Username</Label><Input name="username" placeholder="e.g. suresh" autoCapitalize="none" /></div>
          <div><Label>Password</Label><Input name="password" type="password" placeholder="min 6 characters" /></div>
          <div><Label>Role</Label><select name="role" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"><option value="STAFF">Staff (billing only)</option><option value="OWNER">Owner (full access)</option></select></div>
          <div className="flex items-end"><Button type="submit" className="w-full">Add user</Button></div>
        </form>
      </Card>

      <Card>
        <CardHeader title="HSN / SAC rate master" subtitle="Seeded with GST 2.0 slabs effective 22-Sep-2025. New invoices use these rates; existing invoices keep the rate they were issued at." />
        <table className="tbl">
          <thead><tr><th>Code</th><th>Applies to</th><th>Description</th><th>UQC</th><th>GST %</th><th></th></tr></thead>
          <tbody>{rates.map((r) => (
            <tr key={r.id}>
              <td className="font-mono">{r.code}</td><td className="text-xs text-slate-500">{r.variantKey ?? "—"}</td>
              <td colSpan={4}>
                <form action={saveRate} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={r.id} />
                  <Input name="description" defaultValue={r.description} className="h-8" />
                  <span className="w-12 text-xs">{r.isService ? "NA" : r.uqc}</span>
                  <Input name="rate" defaultValue={r.rate.toString()} className="h-8 w-20" />
                  <Button size="sm" variant="outline" type="submit">Update</Button>
                </form>
              </td>
            </tr>))}</tbody>
        </table>
      </Card>
    </div>
  );
}
