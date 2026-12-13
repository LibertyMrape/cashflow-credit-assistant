"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { compact, money, monthLabel } from "@/lib/format";
import type { MonthPoint } from "@/lib/types";

export function CashFlowChart({ data, currency, instalment }: { data: MonthPoint[]; currency: string; instalment: number }) {
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.month) }));
  return (
    <div className="h-72 w-full" role="img" aria-label="Monthly money in, money out and net cash flow">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={(v: number) => compact(v)} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            formatter={(value, name) => [money(Number(value), currency), String(name)]}
            contentStyle={{ borderRadius: 8, borderColor: "var(--border)", background: "var(--surface)", color: "var(--fg)", fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="inflow" name="Money in" fill="var(--chart-in)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Bar dataKey="outflow" name="Money out" fill="var(--chart-out)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Line dataKey="net" name="Net cash flow" stroke="var(--chart-line)" strokeWidth={2.5} dot={{ r: 3 }} type="monotone" />
          {instalment > 0 && (
            <ReferenceLine
              y={instalment}
              stroke="var(--warning)"
              strokeDasharray="6 4"
            />
          )}
          <ReferenceLine y={0} stroke="var(--border-strong)" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
