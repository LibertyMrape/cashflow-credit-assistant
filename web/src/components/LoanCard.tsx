import { cn, money, pct } from "@/lib/format";
import type { LoanRecommendation } from "@/lib/types";

const DECISION: Record<LoanRecommendation["decision"], { label: string; cls: string }> = {
  approve: { label: "Recommended", cls: "bg-emerald-600 text-white" },
  refer: { label: "Refer to loan officer", cls: "bg-amber-500 text-white" },
  decline: { label: "No safe offer", cls: "bg-rose-600 text-white" },
};

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{value}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function LoanCard({ loan }: { loan: LoanRecommendation }) {
  const d = DECISION[loan.decision];
  const cur = loan.currency;
  const capShare = loan.median_monthly_net > 0 ? loan.instalment / loan.median_monthly_net : 0;
  const hasOffer = loan.amount > 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Loan recommendation</h2>
        <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", d.cls)}>{d.label}</span>
      </div>

      {hasOffer ? (
        <>
          <div className="mt-4">
            <div className="text-xs text-slate-500">{loan.decision === "refer" ? "Indicative amount (pending review)" : "Up to"}</div>
            <div className="text-4xl font-bold tracking-tight text-slate-900 tabular-nums">{money(loan.amount, cur)}</div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Stat label="Tenor" value={`${loan.tenor_months} mo`} />
            <Stat label="Instalment" value={money(loan.instalment, cur)} hint="per month" />
            <Stat label="Rate" value={pct(loan.monthly_interest_rate, 1)} hint="per month" />
          </div>

          <div className="mt-4">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Instalment vs typical monthly surplus</span>
              <span className="font-semibold tabular-nums">
                {pct(capShare)} <span className="font-normal text-slate-400">/ cap {pct(loan.max_instalment_share)}</span>
              </span>
            </div>
            <div className="relative mt-1.5 h-2.5 rounded-full bg-slate-100">
              <div className="h-2.5 rounded-full bg-indigo-500" style={{ width: `${Math.min(100, capShare * 100)}%` }} />
              <div
                className="absolute -top-1 h-4.5 w-0.5 bg-slate-700"
                style={{ left: `${loan.max_instalment_share * 100}%` }}
                title="Affordability cap"
              />
            </div>
          </div>
        </>
      ) : (
        <p className="mt-4 text-sm text-slate-600">
          The merchant&apos;s cash flow cannot safely carry a loan right now. See the reasons below and the improvement tips in the
          explanation.
        </p>
      )}

      <div
        className={cn(
          "mt-4 rounded-xl border p-3 text-sm",
          loan.stress_test.passed ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900",
        )}
      >
        <div className="font-semibold">Worst-month stress test: {loan.stress_test.passed ? "passed" : "failed"}</div>
        <div className="mt-0.5 text-xs opacity-80">
          Weakest month net cash flow {money(loan.stress_test.worst_month_net, cur)}
          {hasOffer && ` · covers the instalment ${loan.stress_test.worst_month_coverage.toFixed(1)}x`}
        </div>
      </div>

      {loan.notes.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-600">
          {loan.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
