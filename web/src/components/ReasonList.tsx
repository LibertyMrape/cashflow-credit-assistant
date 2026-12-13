import type { FactorContribution } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ReasonList({ title, reasons, tone }: { title: string; reasons: FactorContribution[]; tone: "positive" | "negative" }) {
  const positive = tone === "positive";
  return (
    <div>
      <h3 className={cn("text-xs font-semibold tracking-wide uppercase", positive ? "text-positive" : "text-danger")}>{title}</h3>
      {reasons.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">None stand out.</p>
      ) : (
        <ul className="mt-2 divide-y rounded-lg border">
          {reasons.map((r) => (
            <li key={r.code} className="p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  <span className="mr-2 font-mono text-[11px] text-muted-foreground">{r.code}</span>
                  {r.label}
                </span>
                <span className={cn("shrink-0 text-sm font-semibold tabular-nums", positive ? "text-positive" : "text-danger")}>
                  {r.points > 0 ? "+" : ""}
                  {r.points.toFixed(0)} pts
                </span>
              </div>
              <p className="mt-1 text-sm leading-snug text-muted-foreground">{r.explanation}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
