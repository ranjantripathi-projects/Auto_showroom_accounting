"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function CancelButton({ id, number }: { id: string; number: string }) {
  const router = useRouter();
  return (
    <Button size="sm" variant="ghost" className="text-accent" onClick={async () => {
      if (!confirm(`Cancel invoice ${number}? Stock will be returned. This cannot be undone.`)) return;
      const res = await fetch(`/api/sales/${id}/cancel`, { method: "POST" });
      if (!res.ok) alert((await res.json()).error ?? "Could not cancel");
      router.refresh();
    }}>Cancel</Button>
  );
}
