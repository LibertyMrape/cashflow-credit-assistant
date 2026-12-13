import { money, pct } from "@/lib/format";
import type { CashFlowFeatures } from "@/lib/types";

import { Stat } from "./shared";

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
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map(([label, value, hint]) => (
        <Stat key={label} label={label} value={value} hint={hint} />
      ))}
    </div>
  );
}
