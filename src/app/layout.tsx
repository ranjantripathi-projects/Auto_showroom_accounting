import "./globals.css";
import type { Metadata } from "next";
import { Sidebar } from "@/components/Sidebar";
import { VoiceWidget } from "@/components/VoiceWidget";
import { currentUser } from "@/server/auth";

export const metadata: Metadata = { title: "TVS Dealer Workspace — Accounts & GST", description: "Dealership, spares & workshop accounting with GST filing" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en-IN">
      <body>
        <div className="flex min-h-screen">
          {user && <Sidebar role={user.role} name={user.name} />}
          <main className={user ? "flex-1 overflow-x-hidden px-3 pb-6 pt-16 md:px-8 md:pt-6" : "flex-1 px-4 py-6"}>{children}</main>
        </div>
        {user?.role === "OWNER" && <VoiceWidget />}
      </body>
    </html>
  );
}
