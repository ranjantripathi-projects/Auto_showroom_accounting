"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, FileCheck2, FileText, Landmark, LogOut, Package, Receipt, Settings } from "lucide-react";
import { cn } from "./ui";

const NAV: { href: string; label: string; icon: typeof BarChart3; staff?: boolean }[] = [
  { href: "/", label: "Dashboard", icon: BarChart3 },
  { href: "/purchases", label: "Purchase Bills", icon: FileCheck2 },
  { href: "/billing", label: "Billing Desk", icon: Receipt, staff: true },
  { href: "/invoices", label: "Invoices & Reprint", icon: FileText, staff: true },
  { href: "/sales-register", label: "Sales Register Import", icon: BookOpen },
  { href: "/inventory", label: "Inventory & Ledger", icon: Package },
  { href: "/gst", label: "GST Filing Center", icon: Landmark },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar({ role, name }: { role: "OWNER" | "STAFF"; name: string }) {
  const path = usePathname();
  if (path.startsWith("/mobile") || path.includes("/print")) return null;
  const items = NAV.filter((n) => role === "OWNER" || n.staff);
  const signOut = async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; };
  return (
    <>
    {/* Phone / small-screen top bar */}
    <div className="no-print fixed inset-x-0 top-0 z-40 flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-2 md:hidden">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return <Link key={href} href={href} className={cn("flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm", active ? "bg-brand-light font-medium text-brand" : "text-slate-600")}><Icon className="h-4 w-4" />{label}</Link>;
      })}
      <button onClick={signOut} className="ml-auto shrink-0 rounded-md px-3 py-2 text-sm text-slate-600"><LogOut className="h-4 w-4" /></button>
    </div>
    <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
      <div className="border-b border-slate-100 px-5 py-4">
        <div className="text-sm font-bold tracking-tight text-brand">TVS Dealer Workspace</div>
        <div className="text-[11px] text-slate-500">Accounts · Stock · GST</div>
      </div>
      <nav className="flex-1 space-y-0.5 p-3">
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <Link key={href} href={href} className={cn("flex items-center gap-2.5 rounded-md px-3 py-2 text-sm", active ? "bg-brand-light font-medium text-brand" : "text-slate-600 hover:bg-slate-50")}>
              <Icon className="h-4 w-4" /> {label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-slate-100 p-3">
        <div className="px-3 text-xs text-slate-500">{name} · {role === "OWNER" ? "Owner" : "Staff"}</div>
        <button onClick={signOut}
          className="mt-1 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><LogOut className="h-4 w-4" /> Sign out</button>
      </div>
    </aside>
    </>
  );
}
