"use client";
import { useState } from "react";
import { Button, Card, Input, Label } from "@/components/ui";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setErr(data.error ?? "Login failed");
    const next = new URLSearchParams(window.location.search).get("next");
    window.location.href = data.role === "STAFF" ? "/billing" : next && next.startsWith("/") ? next : "/";
  };

  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold text-brand">TVS Dealer Workspace</h1>
        <p className="mb-5 text-sm text-slate-500">Sign in to continue</p>
        <form onSubmit={submit} className="space-y-3">
          <div><Label>Username</Label><Input autoFocus autoCapitalize="none" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></div>
          <div><Label>Password</Label><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          {err && <p className="text-sm text-accent">{err}</p>}
          <Button className="w-full" size="lg" disabled={busy || !username || !password}>{busy ? "Signing in…" : "Sign in"}</Button>
        </form>
      </Card>
    </div>
  );
}
