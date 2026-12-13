import { cn } from "@/lib/format";
import type { FactorContribution } from "@/lib/types";

export function ReasonList({ title, reasons, tone }: { title: string; reasons: FactorContribution[]; tone: "positive" | "negative" }) {
  const positive = tone === "positive";
  return (
    <div>
      <h3 className={cn("text-xs font-semibold uppercase tracking-wide", positive ? "text-positive" : "text-danger")}>{title}</h3>
      {reasons.length === 0 ? (
        <p className="mt-2 text-sm text-muted">None stand out.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {reasons.map((r) => (
            <li key={r.code} className="p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-fg">
                  <span className="mr-2 font-mono text-[11px] text-muted">{r.code}</span>
                  {r.label}
                </span>
                <span className={cn("shrink-0 text-sm font-semibold tabular-nums", positive ? "text-positive" : "text-danger")}>
                  {r.points > 0 ? "+" : ""}
                  {r.points.toFixed(0)} pts
                </span>
              </div>
              <p className="mt-1 text-sm leading-snug text-fg-2">{r.explanation}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
