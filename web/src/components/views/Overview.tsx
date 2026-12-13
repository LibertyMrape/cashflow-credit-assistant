"use client";

import { AlertTriangle, ArrowRight, Banknote, Gauge, Phone, PlusCircle, Users } from "lucide-react";
import Link from "next/link";

import { api } from "@/lib/api";
import { BAND_COLORS, compact, money, pct, relative, STATUS_META } from "@/lib/format";
import { useApi } from "@/lib/useApi";

import { ApplicationsTable } from "../ApplicationsTable";
import { Alert, Card, CardBody, CardHeader, Kpi, PageHeader, Skeleton } from "../ui";

const PIPELINE = ["in_review", "referred", "approved", "disbursed", "declined", "withdrawn"] as const;
const TONE_BAR: Record<string, string> = {
  info: "bg-info",
  warning: "bg-warning",
  positive: "bg-positive",
  accent: "bg-accent",
  danger: "bg-danger",
  neutral: "bg-line-strong",
};

export function Overview() {
  const summary = useApi("portfolio", api.portfolio);
  const recent = useApi("recent", () => api.applications());
  const s = summary.data;
  const apps = recent.data ?? [];
  const attention = apps.filter((a) => a.status === "in_review" || a.status === "referred" || a.needs_callback);

  return (
    <>
      <PageHeader
        title="Portfolio overview"
        description="Where every application stands, how the book is performing and what needs an officer today."
        actions={
          <Link
            href="/assess"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-accent px-3.5 text-sm font-medium text-accent-fg hover:opacity-90"
          >
            <PlusCircle aria-hidden className="h-4 w-4" /> New assessment
          </Link>
        }
      />

      {summary.error && (
        <div className="mb-6">
          <Alert tone="danger" title="Could not load the portfolio">
            {summary.error.message}
          </Alert>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {s ? (
          <>
            <Kpi label="Applications" value={s.total_applications} hint={`${s.by_status.in_review ?? 0} waiting for a decision`} icon={<Users className="h-4 w-4" />} />
            <Kpi label="Approval rate" value={pct(s.approval_rate)} hint="Approved or disbursed, of decided" icon={<Gauge className="h-4 w-4" />} />
            <Kpi
              label="Disbursed"
              value={money(s.disbursed_volume, "USD")}
              hint={`${money(s.approved_volume, "USD")} approved, not yet paid out`}
              icon={<Banknote className="h-4 w-4" />}
            />
            <Kpi label="Average score" value={s.average_score.toFixed(0)} hint="Scale 300 to 850" icon={<Gauge className="h-4 w-4" />} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[118px] rounded-xl" />)
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card aria-labelledby="pipeline-h">
          <CardHeader id="pipeline-h" title="Pipeline" description="Applications by status" />
          <CardBody>
            {s ? (
              <ul className="space-y-3">
                {PIPELINE.map((st) => {
                  const n = s.by_status[st] ?? 0;
                  const meta = STATUS_META[st];
                  const share = s.total_applications ? n / s.total_applications : 0;
                  return (
                    <li key={st}>
                      <Link href={`/applications?status=${st}`} className="group block rounded-md">
                        <div className="flex justify-between text-sm">
                          <span className="text-fg-2 group-hover:text-fg">{meta.label}</span>
                          <span className="font-medium tabular-nums text-fg">{n}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-surface-2">
                          <div className={`h-1.5 rounded-full ${TONE_BAR[meta.tone]}`} style={{ width: `${share * 100}%` }} />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Skeleton className="h-48" />
            )}
          </CardBody>
        </Card>

        <Card aria-labelledby="bands-h">
          <CardHeader id="bands-h" title="Risk mix" description="Applications by score band, A is lowest risk" />
          <CardBody>
            {s ? (
              <div className="flex h-48 items-end gap-3" role="img" aria-label={`Band counts: ${Object.entries(s.score_distribution).map(([b, n]) => `${b} ${n}`).join(", ")}`}>
                {Object.entries(s.score_distribution).map(([band, n]) => {
                  const max = Math.max(1, ...Object.values(s.score_distribution));
                  return (
                    <div key={band} className="flex flex-1 flex-col items-center gap-2">
                      <span className="text-xs font-medium tabular-nums text-fg">{n}</span>
                      <div className="flex h-32 w-full items-end">
                        <div className="w-full rounded-t-md" style={{ height: n ? `${Math.max(4, (n / max) * 100)}%` : "2px", backgroundColor: BAND_COLORS[band] }} />
                      </div>
                      <span className="text-xs font-semibold text-fg-2">{band}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Skeleton className="h-48" />
            )}
          </CardBody>
        </Card>

        <Card aria-labelledby="attention-h">
          <CardHeader id="attention-h" title="Needs attention" description="Waiting on an officer" />
          <CardBody className="p-0">
            {recent.loading && !recent.data ? (
              <div className="p-5">
                <Skeleton className="h-40" />
              </div>
            ) : attention.length === 0 ? (
              <p className="p-5 text-sm text-muted">Nothing is waiting. Every application has a decision.</p>
            ) : (
              <ul className="divide-y divide-line">
                {attention.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <Link href={`/applications/${a.id}`} className="flex items-start gap-3 px-5 py-3 hover:bg-surface-2">
                      <span aria-hidden className="mt-0.5 text-muted">
                        {a.needs_callback ? <Phone className="h-4 w-4" /> : a.fraud_risk === "high" ? <AlertTriangle className="h-4 w-4 text-danger" /> : <Users className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg">{a.merchant_name}</span>
                        <span className="block text-xs text-muted">
                          {a.needs_callback ? "Asked for a call-back on WhatsApp" : STATUS_META[a.status].label} · {relative(a.updated_at)}
                        </span>
                      </span>
                      <ArrowRight aria-hidden className="mt-0.5 h-4 w-4 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card className="mt-6" aria-labelledby="recent-h">
        <CardHeader
          id="recent-h"
          title="Recent applications"
          description={s ? `${compact(s.whatsapp_conversations)} WhatsApp conversations on record` : undefined}
          actions={
            <Link href="/applications" className="text-sm font-medium text-accent hover:underline">
              View all
            </Link>
          }
        />
        <ApplicationsTable rows={apps.slice(0, 6)} loading={recent.loading && !recent.data} error={recent.error} compact />
      </Card>
    </>
  );
}
