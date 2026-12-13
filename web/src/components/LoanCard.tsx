import { ShieldAlert, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { money, pct } from "@/lib/format";
import type { LoanRecommendation } from "@/lib/types";

import { Stat } from "./shared";

/** The model's loan offer and the affordability checks behind it. */
export function LoanCard({ loan }: { loan: LoanRecommendation }) {
  const cur = loan.currency;
  const capShare = loan.median_monthly_net > 0 ? loan.instalment / loan.median_monthly_net : 0;
  const hasOffer = loan.amount > 0;

  return (
    <div className="space-y-4">
      {hasOffer ? (
        <>
          <div>
            <div className="text-xs text-muted-foreground">{loan.decision === "refer" ? "Indicative amount, pending review" : "Model offer, up to"}</div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums">{money(loan.amount, cur)}</div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Tenor" value={`${loan.tenor_months} mo`} />
            <Stat label="Instalment" value={money(loan.instalment, cur)} hint="per month" />
            <Stat label="Rate" value={pct(loan.monthly_interest_rate, 1)} hint="per month" />
          </div>
          <div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Instalment vs typical monthly surplus</span>
              <span className="font-medium text-foreground tabular-nums">
                {pct(capShare)} <span className="font-normal text-muted-foreground">/ cap {pct(loan.max_instalment_share)}</span>
              </span>
            </div>
            <div
              className="relative mt-1.5 h-2 rounded-full bg-muted"
              role="meter"
              aria-label="Instalment share of typical monthly surplus"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(capShare * 100)}
            >
              <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, capShare * 100)}%` }} />
              <div
                className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground"
                style={{ left: `${Math.min(100, loan.max_instalment_share * 100)}%` }}
                title="Affordability cap"
              />
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">The cash flow cannot safely carry a loan right now. The score drivers explain why.</p>
      )}

      <Alert variant={loan.stress_test.passed ? "positive" : "danger"}>
        {loan.stress_test.passed ? <ShieldCheck /> : <ShieldAlert />}
        <AlertTitle>Worst-month stress test {loan.stress_test.passed ? "passed" : "failed"}</AlertTitle>
        <AlertDescription className="text-xs">
          Weakest month net cash flow {money(loan.stress_test.worst_month_net, cur)}
          {hasOffer && `, covering the instalment ${loan.stress_test.worst_month_coverage.toFixed(1)} times`}
        </AlertDescription>
      </Alert>

      {loan.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {loan.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
