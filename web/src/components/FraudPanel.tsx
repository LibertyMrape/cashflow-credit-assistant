import { ChevronRight, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { SEVERITY_TONE } from "@/lib/format";
import type { Assessment } from "@/lib/types";

import { ToneBadge } from "./shared";

export function FraudPanel({ fraud }: { fraud: Assessment["fraud"] }) {
  if (fraud.flags.length === 0) {
    return (
      <Alert variant="positive">
        <ShieldCheck />
        <AlertTitle>No fraud signals</AlertTitle>
        <AlertDescription>None of the six fraud rules or the anomaly model raised a flag for this merchant.</AlertDescription>
      </Alert>
    );
  }
  return (
    <ul className="space-y-3">
      {fraud.flags.map((f) => (
        <li key={f.rule} className="rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{f.title}</h3>
            <ToneBadge tone={SEVERITY_TONE[f.severity]} className="capitalize">
              {f.severity}
            </ToneBadge>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.explanation}</p>
          {f.evidence.length > 0 && (
            <details className="group mt-2 text-xs text-muted-foreground">
              <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-foreground select-none [&::-webkit-details-marker]:hidden">
                <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" />
                Evidence ({f.evidence.length})
              </summary>
              <ul className="mt-1.5 space-y-0.5 pl-4.5 font-mono">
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
