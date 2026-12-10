"use client";

import { useCallback, useEffect, useState } from "react";

import { CashFlowChart } from "@/components/CashFlowChart";
import { ContributionChart } from "@/components/ContributionChart";
import { FeatureGrid } from "@/components/FeatureGrid";
import { FraudPanel, FraudSummary } from "@/components/FraudPanel";
import { LoanCard } from "@/components/LoanCard";
import { MerchantPicker } from "@/components/MerchantPicker";
import { ReasonList } from "@/components/ReasonList";
import { ScoreGauge } from "@/components/ScoreGauge";
import { API_URL, fetchSampleAssessment, fetchSamples, uploadAssessment } from "@/lib/api";
import type { Assessment, SampleSummary } from "@/lib/types";

function Card({ title, subtitle, children, className = "" }: { title?: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {title && (
        <header className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Dashboard() {
  const [samples, setSamples] = useState<SampleSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (job: () => Promise<Assessment>, sampleId: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const result = await job();
      setAssessment(result);
      setSelected(sampleId);
      const url = new URL(window.location.href);
      if (sampleId) url.searchParams.set("sample", sampleId);
      else url.searchParams.delete("sample");
      window.history.replaceState(null, "", url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const pick = useCallback((id: string) => run(() => fetchSampleAssessment(id), id), [run]);

  useEffect(() => {
    let cancelled = false;
    fetchSamples()
      .then((list) => {
        if (cancelled) return;
        setSamples(list);
        const requested = new URLSearchParams(window.location.search).get("sample");
        const first = list.find((s) => s.id === requested)?.id ?? list[0]?.id;
        if (first) void pick(first);
      })
      .catch(() => {
        if (!cancelled) setError(`Cannot reach the API at ${API_URL}. Start it with "make api" or docker compose up.`);
      });
    return () => {
      cancelled = true;
    };
  }, [pick]);

  const a = assessment;
  const currency = a?.loan.currency ?? "USD";

  return (
    <div className="mx-auto grid max-w-[1440px] gap-6 px-4 py-6 lg:grid-cols-[300px_1fr] lg:px-8">
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <MerchantPicker
          samples={samples}
          selected={selected}
          loading={loading}
          onPick={pick}
          onUpload={(file, name, cur) => run(() => uploadAssessment(file, name, cur), null)}
        />
      </aside>

      <main className="min-w-0 space-y-6">
        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}

        {!a && !error && (
          <div className="flex h-96 items-center justify-center rounded-2xl border border-dashed border-slate-300 text-slate-500">
            Loading assessment…
          </div>
        )}

        {a && (
          <div className={loading ? "pointer-events-none opacity-60 transition" : "transition"}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">{a.merchant.name}</h1>
                <p className="text-sm text-slate-500">
                  {[a.merchant.business_type, a.merchant.location].filter(Boolean).join(" · ")}
                  {a.merchant.business_type ? " · " : ""}
                  {a.features.transaction_count.toLocaleString()} transactions, {a.features.period_start} → {a.features.period_end}
                </p>
              </div>
              <FraudSummary fraud={a.fraud} />
            </div>

            <div className="mt-5 grid gap-6 xl:grid-cols-3">
              <Card title="Cash-flow credit score" subtitle="Transparent scorecard · 300–850">
                <ScoreGauge score={a.score} />
              </Card>
              <Card className="xl:col-span-2">
                <LoanCard loan={a.loan} />
              </Card>
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              <Card title="Why this score?" subtitle="Top drivers, in plain language (reason codes)">
                <div className="grid gap-5 md:grid-cols-2">
                  <ReasonList title="Helping the score" reasons={a.score.positive_reasons} tone="positive" />
                  <ReasonList title="Holding it back" reasons={a.score.negative_reasons} tone="negative" />
                </div>
              </Card>
              <Card title="Points by factor" subtitle="Each factor's exact contribution relative to a typical merchant (600)">
                <ContributionChart contributions={a.score.contributions} />
              </Card>
            </div>

            <Card title="Monthly cash flow" subtitle="Money in, money out and net cash flow · dashed purple line = suggested monthly instalment" className="mt-6">
              <CashFlowChart data={a.monthly} currency={currency} instalment={a.loan.instalment} />
            </Card>

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              <Card title="Fraud & anomaly checks" subtitle="Six rules plus an Isolation Forest over daily behaviour">
                <FraudPanel fraud={a.fraud} />
              </Card>
              <div className="space-y-6">
                <Card
                  title="Explained to the merchant"
                  subtitle={a.narrative.source === "llm" ? "Written by an LLM from the facts above" : "Deterministic template (works offline)"}
                >
                  <div className="space-y-3 text-sm leading-relaxed text-slate-700">
                    {a.narrative.text.split("\n\n").map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                  </div>
                </Card>
                <Card title="Cash-flow features">
                  <FeatureGrid f={a.features} currency={currency} />
                </Card>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
