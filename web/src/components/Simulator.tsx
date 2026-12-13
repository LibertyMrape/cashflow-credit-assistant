"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { money, pct } from "@/lib/format";
import type { Application, Simulation } from "@/lib/types";

import { Alert, Badge, Field, Input } from "./ui";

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
          <Input id="sim-amount" type="number" min={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
        </Field>
        <Field label="Tenor (months)" htmlFor="sim-tenor">
          <Input id="sim-tenor" type="number" min={1} max={36} value={tenor} onChange={(e) => setTenor(Number(e.target.value))} />
        </Field>
      </div>
      <input
        type="range"
        min={100}
        max={max}
        step={50}
        value={Math.min(amount, max)}
        onChange={(e) => setAmount(Number(e.target.value))}
        aria-label="Amount slider"
        className="w-full accent-[var(--accent)]"
      />

      {error && <Alert tone="danger">{error}</Alert>}
      {sim && (
        <div className="space-y-3" aria-live="polite">
          <div className="flex items-center justify-between">
            <span className="text-sm text-fg-2">
              {money(sim.instalment, sim.currency)}/month · {pct(sim.monthly_interest_rate, 1)} monthly
            </span>
            <Badge tone={VERDICT[sim.verdict].tone}>{VERDICT[sim.verdict].label}</Badge>
          </div>
          <ul className="space-y-2">
            {sim.checks.map((c) => (
              <li key={c.key} className="flex gap-2 text-sm">
                {c.passed ? (
                  <CheckCircle2 aria-label="Passed" className="mt-0.5 h-4 w-4 shrink-0 text-positive" />
                ) : (
                  <XCircle aria-label="Failed" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                )}
                <span>
                  <span className="font-medium text-fg">{c.label}</span>
                  <span className="block text-xs text-muted">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">Total repayable {money(sim.total_repayable, sim.currency)}.</p>
        </div>
      )}
    </div>
  );
}
