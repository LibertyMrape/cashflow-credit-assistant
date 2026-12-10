import { cn, SEVERITY_STYLES } from "@/lib/format";
import type { Assessment } from "@/lib/types";

const RISK_TEXT: Record<string, string> = {
  none: "No suspicious patterns found",
  low: "Minor anomalies, no action needed",
  medium: "Verify flagged activity before lending",
  high: "Manual review required",
};

export function FraudSummary({ fraud }: { fraud: Assessment["fraud"] }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cn("rounded-full px-3 py-1 text-xs font-semibold uppercase ring-1 ring-inset", SEVERITY_STYLES[fraud.risk_level])}>
        Fraud check: {fraud.risk_level === "none" ? "clear" : fraud.risk_level}
      </span>
      <span className="text-sm text-slate-600">{RISK_TEXT[fraud.risk_level]}</span>
    </div>
  );
}

export function FraudPanel({ fraud }: { fraud: Assessment["fraud"] }) {
  if (fraud.flags.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        None of the six fraud rules or the anomaly model raised a flag for this merchant.
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {fraud.flags.map((f) => (
        <li key={f.rule} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900">{f.title}</h3>
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ring-1 ring-inset", SEVERITY_STYLES[f.severity])}>
              {f.severity}
            </span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.explanation}</p>
          {f.evidence.length > 0 && (
            <details className="mt-2 text-xs text-slate-500">
              <summary className="cursor-pointer select-none font-medium text-slate-600">Evidence ({f.evidence.length})</summary>
              <ul className="mt-1.5 space-y-0.5 font-mono">
                {f.evidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
