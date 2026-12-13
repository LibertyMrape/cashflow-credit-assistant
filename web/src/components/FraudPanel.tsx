import { SEVERITY_TONE } from "@/lib/format";
import type { Assessment } from "@/lib/types";

import { Alert, Badge } from "./ui";

export function FraudPanel({ fraud }: { fraud: Assessment["fraud"] }) {
  if (fraud.flags.length === 0) {
    return (
      <Alert tone="positive" title="No fraud signals">
        None of the six fraud rules or the anomaly model raised a flag for this merchant.
      </Alert>
    );
  }
  return (
    <ul className="space-y-3">
      {fraud.flags.map((f) => (
        <li key={f.rule} className="rounded-lg border border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-fg">{f.title}</h3>
            <Badge tone={SEVERITY_TONE[f.severity]}>{f.severity}</Badge>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-2">{f.explanation}</p>
          {f.evidence.length > 0 && (
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer select-none font-medium text-fg-2">Evidence ({f.evidence.length})</summary>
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
