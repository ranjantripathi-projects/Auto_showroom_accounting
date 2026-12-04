"use client";
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmt = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const SERIES = [
  { key: "VEHICLE_SALE", name: "Vehicles", color: "#1d3f8f" },
  { key: "SPARES_COUNTER", name: "Spares counter", color: "#0f9d8a" },
  { key: "WORKSHOP_JOB_CARD", name: "Workshop", color: "#e0892b" },
];

export function DashboardCharts({ data }: { data: Record<string, string | number>[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />
        <XAxis dataKey="date" tick={{ fontSize: 10 }} interval={9} />
        <YAxis tickFormatter={(v) => "₹" + fmt.format(v)} tick={{ fontSize: 10 }} width={56} />
        <Tooltip formatter={(v: number) => "₹" + new Intl.NumberFormat("en-IN").format(v)} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        {SERIES.map((s) => <Area key={s.key} type="monotone" stackId="1" dataKey={s.key} name={s.name} stroke={s.color} fill={s.color} fillOpacity={0.25} />)}
      </AreaChart>
    </ResponsiveContainer>
  );
}
