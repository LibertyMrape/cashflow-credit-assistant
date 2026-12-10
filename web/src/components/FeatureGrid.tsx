import { money, pct } from "@/lib/format";
import type { CashFlowFeatures } from "@/lib/types";

export function FeatureGrid({ f, currency }: { f: CashFlowFeatures; currency: string }) {
  const items: [string, string, string][] = [
    ["Avg monthly inflow", money(f.avg_monthly_inflow, currency), "Average money in per month"],
    ["Median monthly net", money(f.median_monthly_net, currency), "Typical monthly surplus"],
    ["Worst month net", money(f.worst_month_net, currency), "Used for the stress test"],
    ["Income volatility", pct(f.inflow_volatility), "Variation of monthly inflow"],
    ["Growth trend", `${f.growth_trend >= 0 ? "+" : ""}${pct(f.growth_trend, 1)}/mo`, "Fitted monthly sales trend"],
    ["Seasonality", `${f.seasonality_index.toFixed(1)}x`, "Best month vs weakest month"],
    ["In / out ratio", f.inflow_outflow_ratio.toFixed(2), "Money in per unit spent"],
    ["Days with sales", pct(f.days_with_sales_ratio), "Share of days trading"],
    ["Top-3 payer share", pct(f.customer_concentration), `${f.unique_customers.toLocaleString()} distinct payers`],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map(([label, value, hint]) => (
        <div key={label} className="rounded-xl bg-slate-50 p-3">
          <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{value}</dd>
          <dd className="text-xs text-slate-500">{hint}</dd>
        </div>
      ))}
    </dl>
  );
}
