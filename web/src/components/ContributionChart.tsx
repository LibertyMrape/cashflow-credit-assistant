"use client";

import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { FactorContribution } from "@/lib/types";

export function ContributionChart({ contributions }: { contributions: FactorContribution[] }) {
  const rows = [...contributions].sort((a, b) => b.points - a.points);
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
          <XAxis type="number" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 11, fill: "#334155" }} tickLine={false} axisLine={false} />
          <Tooltip
            formatter={(value) => [`${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(1)} pts`, "Impact"]}
            labelFormatter={(label) => String(label)}
            contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0", fontSize: 12 }}
          />
          <ReferenceLine x={0} stroke="#94a3b8" />
          <Bar dataKey="points" radius={4} maxBarSize={18}>
            {rows.map((r) => (
              <Cell key={r.code} fill={r.points >= 0 ? "#10b981" : "#f43f5e"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
