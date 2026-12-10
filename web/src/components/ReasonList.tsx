import type { FactorContribution } from "@/lib/types";

export function ReasonList({ title, reasons, tone }: { title: string; reasons: FactorContribution[]; tone: "positive" | "negative" }) {
  const positive = tone === "positive";
  return (
    <div>
      <h3 className={`text-sm font-semibold ${positive ? "text-emerald-700" : "text-rose-700"}`}>{title}</h3>
      {reasons.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">None stand out.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {reasons.map((r) => (
            <li
              key={r.code}
              className={`rounded-xl border p-3 ${positive ? "border-emerald-100 bg-emerald-50/60" : "border-rose-100 bg-rose-50/60"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">
                  <span className="mr-2 font-mono text-[11px] text-slate-400">{r.code}</span>
                  {r.label}
                </span>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${positive ? "text-emerald-700" : "text-rose-700"}`}>
                  {r.points > 0 ? "+" : ""}
                  {r.points.toFixed(0)} pts
                </span>
              </div>
              <p className="mt-1 text-sm leading-snug text-slate-600">{r.explanation}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
