"use client";

import { Bar, BarChart, Cell, ReferenceLine, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import type { FactorContribution } from "@/lib/types";

const config = {
  points: { label: "Impact" },
} satisfies ChartConfig;

export function ContributionChart({ contributions }: { contributions: FactorContribution[] }) {
  const rows = [...contributions].sort((a, b) => b.points - a.points);
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-80 w-full"
      role="img"
      aria-label={`Points each factor added to or removed from the score: ${rows.map((r) => `${r.label} ${r.points > 0 ? "+" : ""}${r.points.toFixed(0)}`).join(", ")}`}
    >
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
        <XAxis type="number" tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="label" width={150} tickLine={false} axisLine={false} />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              hideIndicator
              formatter={(value) => (
                <div className="flex w-full items-center justify-between gap-3">
                  <span className="text-muted-foreground">Impact</span>
                  <span className="font-mono font-medium text-foreground tabular-nums">
                    {Number(value) > 0 ? "+" : ""}
                    {Number(value).toFixed(1)} pts
                  </span>
                </div>
              )}
            />
          }
        />
        <ReferenceLine x={0} stroke="var(--border)" />
        <Bar dataKey="points" radius={4} maxBarSize={16}>
          {rows.map((r) => (
            <Cell key={r.code} fill={r.points >= 0 ? "var(--positive)" : "var(--danger)"} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
