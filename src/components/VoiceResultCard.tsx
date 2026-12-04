"use client";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { VoiceAnswer } from "@/lib/voice/intents";
import { cn } from "./ui";

const fmt = new Intl.NumberFormat("en-IN");

export function VoiceResultCard({ a }: { a: VoiceAnswer }) {
  const c = a.card;
  return (
    <div className="space-y-3">
      <div className="text-sm font-semibold">{c.title}</div>
      {c.kpis && (
        <div className="grid grid-cols-2 gap-2">
          {c.kpis.map((k) => (
            <div key={k.label} className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="text-[11px] text-slate-500">{k.label}</div>
              <div className={cn("num text-base font-semibold", k.tone === "good" && "text-emerald-700", k.tone === "bad" && "text-accent")}>{k.value}</div>
            </div>
          ))}
        </div>
      )}
      {c.kind === "bar" && c.bars && c.bars.length > 0 && (
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={c.bars} layout="vertical" margin={{ left: 8, right: 16 }}>
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: number) => fmt.format(v)} />
              <Bar dataKey="value" fill="#1d3f8f" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {c.columns && c.rows && c.rows.length > 0 && (
        <div className="max-h-48 overflow-auto rounded border">
          <table className="tbl">
            <thead><tr>{c.columns.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{c.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="num">{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <div className="inline-flex rounded-full bg-brand-light px-2.5 py-1 text-[11px] text-brand">{a.calc}</div>
    </div>
  );
}
