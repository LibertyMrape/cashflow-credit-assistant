"use client";

import { CircleCheck, CircleX } from "lucide-react";
import { useEffect, useState } from "react";

import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { api } from "@/lib/api";
import { money, pct } from "@/lib/format";
import type { Application, Simulation } from "@/lib/types";

import { ErrorAlert, Field, ToneBadge } from "./shared";

const VERDICT = {
  within_policy: { label: "Within policy", tone: "positive" as const },
  needs_override: { label: "Needs override", tone: "warning" as const },
  outside_policy: { label: "Outside hard limit", tone: "danger" as const },
};

/** What-if: try another amount or tenor against the same affordability rules. */
export function Simulator({ app }: { app: Application }) {
  const loan = app.assessment.loan;
  const base = Math.max(100, Math.round(loan.amount || app.assessment.features.avg_monthly_inflow * 0.5));
  const [amount, setAmount] = useState(base);
  const [tenor, setTenor] = useState(loan.tenor_months || 6);
  const [sim, setSim] = useState<Simulation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!(amount > 0) || !(tenor >= 1 && tenor <= 36)) return;
    let live = true;
    const t = setTimeout(() => {
      api
        .simulate(app.id, amount, tenor)
        .then((s) => live && (setSim(s), setError(null)))
        .catch((e: Error) => live && setError(e.message));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [app.id, amount, tenor]);

  const max = Math.max(base * 2, 1000);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Amount (${app.currency})`} htmlFor="sim-amount">
          <Input id="sim-amount" type="number" inputMode="decimal" min={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="tabular-nums" />
        </Field>
        <Field label="Tenor (months)" htmlFor="sim-tenor">
          <Input id="sim-tenor" type="number" min={1} max={36} value={tenor} onChange={(e) => setTenor(Number(e.target.value))} className="tabular-nums" />
        </Field>
      </div>
      <Slider min={100} max={max} step={50} value={[Math.min(Math.max(amount, 100), max)]} onValueChange={([v]) => setAmount(v)} aria-label="Amount" />

      {error && <ErrorAlert title="Could not run the check">{error}</ErrorAlert>}
      {sim && (
        <div className="space-y-3" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground tabular-nums">
              <span className="font-medium text-foreground">{money(sim.instalment, sim.currency)}</span>/month · {pct(sim.monthly_interest_rate, 1)} monthly
            </span>
            <ToneBadge tone={VERDICT[sim.verdict].tone}>{VERDICT[sim.verdict].label}</ToneBadge>
          </div>
          <ul className="space-y-2">
            {sim.checks.map((c) => (
              <li key={c.key} className="flex gap-2 text-sm">
                {c.passed ? (
                  <CircleCheck aria-label="Passed" className="mt-0.5 size-4 shrink-0 text-positive" />
                ) : (
                  <CircleX aria-label="Failed" className="mt-0.5 size-4 shrink-0 text-danger" />
                )}
                <span>
                  <span className="font-medium">{c.label}</span>
                  <span className="block text-xs text-muted-foreground">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Total repayable {money(sim.total_repayable, sim.currency)}.</p>
        </div>
      )}
    </div>
  );
}
