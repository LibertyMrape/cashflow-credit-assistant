"use client";

import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { FactorContribution } from "@/lib/types";

export function ContributionChart({ contributions }: { contributions: FactorContribution[] }) {
  const rows = [...contributions].sort((a, b) => b.points - a.points);
  return (
    <div className="h-72 w-full" role="img" aria-label="Points each factor added to or removed from the score">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
          <XAxis type="number" tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 11, fill: "var(--fg-2)" }} tickLine={false} axisLine={false} />
          <Tooltip
            formatter={(value) => [`${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(1)} pts`, "Impact"]}
            labelFormatter={(label) => String(label)}
            contentStyle={{ borderRadius: 8, borderColor: "var(--border)", background: "var(--surface)", color: "var(--fg)", fontSize: 12 }}
          />
          <ReferenceLine x={0} stroke="var(--border-strong)" />
          <Bar dataKey="points" radius={4} maxBarSize={18}>
            {rows.map((r) => (
              <Cell key={r.code} fill={r.points >= 0 ? "var(--positive)" : "var(--danger)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
