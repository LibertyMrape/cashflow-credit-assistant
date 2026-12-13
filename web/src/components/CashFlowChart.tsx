"use client";

import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { compact, money, monthLabel } from "@/lib/format";
import type { MonthPoint } from "@/lib/types";

const config = {
  inflow: { label: "Money in", color: "var(--chart-1)" },
  outflow: { label: "Money out", color: "var(--chart-2)" },
  net: { label: "Net cash flow", color: "var(--chart-3)" },
} satisfies ChartConfig;

export function CashFlowChart({ data, currency, instalment }: { data: MonthPoint[]; currency: string; instalment: number }) {
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.month) }));
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-72 w-full"
      role="img"
      aria-label={`Monthly money in, money out and net cash flow over ${rows.length} months${instalment > 0 ? `, with the proposed instalment of ${money(instalment, currency)} marked` : ""}`}
    >
      <ComposedChart data={rows} margin={{ top: 10, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis tickFormatter={(v: number) => compact(v)} tickLine={false} axisLine={false} width={48} />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              formatter={(value, name, item) => (
                <div className="flex w-full items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: item.color }} />
                  <span className="text-muted-foreground">{config[name as keyof typeof config]?.label ?? name}</span>
                  <span className="ml-auto font-mono font-medium text-foreground tabular-nums">{money(Number(value), currency)}</span>
                </div>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="inflow" fill="var(--color-inflow)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="outflow" fill="var(--color-outflow)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Line dataKey="net" stroke="var(--color-net)" strokeWidth={2} dot={{ r: 2.5 }} type="monotone" />
        {instalment > 0 && (
          <ReferenceLine
            y={instalment}
            stroke="var(--warning)"
            strokeDasharray="6 4"
            label={{ value: "Instalment", position: "insideTopRight", fill: "var(--warning)", fontSize: 11 }}
          />
        )}
        <ReferenceLine y={0} stroke="var(--border)" />
      </ComposedChart>
    </ChartContainer>
  );
}
