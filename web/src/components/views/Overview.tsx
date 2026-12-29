"use client";

import { ArrowRight, Banknote, CirclePlus, Gauge, Phone, TriangleAlert, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { BAND_COLORS, compact, money, pct, relative, STATUS_META } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/useApi";
import type { TrendPoint } from "@/lib/types";
import { cn } from "@/lib/utils";

import { ApplicationsTable } from "../ApplicationsTable";
import { AUDIT_LABEL } from "../AuditTimeline";
import { ErrorAlert, Kpi, type KpiDelta, PageHeader, Panel, SectionHeader } from "../shared";

const PIPELINE = ["in_review", "referred", "approved", "disbursed", "declined", "withdrawn"] as const;
const TONE_BAR: Record<string, string> = {
  info: "bg-info",
  warning: "bg-warning",
  positive: "bg-positive",
  accent: "bg-primary",
  danger: "bg-danger",
  neutral: "bg-muted-foreground/40",
};

const bandConfig = { count: { label: "Applications" } } satisfies ChartConfig;
const trendConfig = {
  applications: { label: "Applications", color: "var(--chart-5)" },
  approved: { label: "Approved", color: "var(--chart-1)" },
  declined: { label: "Declined", color: "var(--danger)" },
} satisfies ChartConfig;

const PERIODS = [7, 30, 90] as const;

const DOT: Record<string, string> = {
  approve: "bg-positive",
  disburse: "bg-primary",
  decline: "bg-danger",
  refer: "bg-warning",
  callback_requested: "bg-warning",
  created: "bg-info",
};

/** Change in a count: a percentage when there is a base, the plain difference when there is none. */
function countDelta(cur: number, prev: number, against: string, upIsGood = true): KpiDelta {
  const diff = cur - prev;
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  const text = prev > 0 ? `${diff >= 0 ? "+" : ""}${Math.round((diff / prev) * 100)}%` : `${diff >= 0 ? "+" : ""}${diff.toLocaleString()}`;
  return { text, direction, good: direction === "up" ? upIsGood : !upIsGood, against };
}

function pointDelta(cur: number, prev: number, against: string, unit = ""): KpiDelta {
  const diff = Math.round(cur - prev);
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  return { text: `${diff >= 0 ? "+" : ""}${diff}${unit}`, direction, good: diff > 0, against };
}

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

/** Daily points for short periods, weekly buckets for long ones so bars stay readable. */
function bucket(points: TrendPoint[], days: number) {
  if (days <= 30) return points.map((p) => ({ ...p, label: shortDate(p.date) }));
  const out: (TrendPoint & { label: string })[] = [];
  for (let i = 0; i < points.length; i += 7) {
    const week = points.slice(i, i + 7);
    out.push({
      date: week[0].date,
      label: shortDate(week[0].date),
      applications: week.reduce((n, p) => n + p.applications, 0),
      approved: week.reduce((n, p) => n + p.approved, 0),
      declined: week.reduce((n, p) => n + p.declined, 0),
      approved_volume: week.reduce((n, p) => n + p.approved_volume, 0),
    });
  }
  return out;
}

/** Only runs once the user has loaded in the browser, so the clock never differs between server and client. */
function greeting(name: string | undefined) {
  if (!name) return "Portfolio overview";
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return `${part}, ${name.split(" ")[0]}`;
}

export function Overview() {
  const { user, canWork, isAdmin } = useSession();
  const summary = useApi("portfolio", api.portfolio);
  const recent = useApi("recent", () => api.applications());
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const trends = useApi(`trends:${days}`, () => api.trends(days));
  const feed = useApi("activity:overview", () => api.activity({ limit: 6 }));
  const t = trends.data;
  const against = `vs previous ${days} days`;
  const chartData = useMemo(() => (t ? bucket(t.points, t.days) : []), [t]);
  const s = summary.data;
  const apps = recent.data ?? [];
  const attention = apps.filter((a) => a.status === "in_review" || a.status === "referred" || a.needs_callback);
  const bands = s ? Object.entries(s.score_distribution).map(([band, count]) => ({ band, count })) : [];

  return (
    <>
      <PageHeader
        eyebrow="Portfolio overview"
        title={greeting(user?.name)}
        description="Where every application stands, how the book is performing and what needs an officer today."
        actions={
          canWork && (
            <Button asChild className="hidden md:inline-flex">
              <Link href="/assess">
                <CirclePlus aria-hidden /> New assessment
              </Link>
            </Button>
          )
        }
      />

      {summary.error && (
        <div className="mb-6">
          <ErrorAlert
            title="Could not load the portfolio"
            action={
              <Button size="sm" variant="outline" onClick={() => void summary.reload()}>
                Try again
              </Button>
            }
          >
            {summary.error.message}
          </ErrorAlert>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-4">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          Last {days} days{t ? `, ${shortDate(t.start)} to ${shortDate(t.end)}` : ""}
        </p>
        <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v) as (typeof PERIODS)[number])}>
          <TabsList aria-label="Period">
            {PERIODS.map((d) => (
              <TabsTrigger key={d} value={String(d)} className="px-3 text-xs">
                {d} days
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {s && t ? (
          <>
            <Kpi
              label="New applications"
              value={t.current.applications.toLocaleString()}
              delta={countDelta(t.current.applications, t.previous.applications, against)}
              spark={t.points.map((p) => p.applications)}
              hint={`${s.by_status.in_review ?? 0} waiting for a decision · ${s.total_applications} in total`}
              icon={<Users />}
            />
            <Kpi
              label="Approval rate"
              value={t.current.approved + t.current.declined ? pct(t.current.approval_rate) : "No decisions"}
              delta={pointDelta(t.current.approval_rate * 100, t.previous.approval_rate * 100, against, " pts")}
              spark={t.points.map((p) => p.approved)}
              hint={`${t.current.approved} approved, ${t.current.declined} declined in the period`}
              icon={<Gauge />}
            />
            <Kpi
              label="Approved volume"
              value={money(t.current.approved_volume, "USD")}
              delta={countDelta(t.current.approved_volume, t.previous.approved_volume, against)}
              spark={t.points.map((p) => p.approved_volume)}
              hint={
                s.repayments?.tracked_loans
                  ? `${money(s.disbursed_volume, "USD")} disbursed · ${pct(s.repayments.portfolio_at_risk)} at risk`
                  : `${money(s.disbursed_volume, "USD")} disbursed to date`
              }
              icon={<Banknote />}
            />
            <Kpi
              label="Average score"
              value={t.current.applications ? t.current.average_score.toFixed(0) : s.average_score.toFixed(0)}
              delta={t.current.applications && t.previous.applications ? pointDelta(t.current.average_score, t.previous.average_score, against) : null}
              hint={`${t.current.fraud_referrals} high fraud risk · scale 300 to 850`}
              icon={<Gauge />}
            />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[104px] rounded-xl sm:h-[128px]" />)
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:mt-6 sm:gap-6 lg:grid-cols-3">
        <Panel
          id="trend"
          title="Activity over time"
          description={days > 30 ? "Applications and decisions per week" : "Applications and decisions per day"}
          className="lg:col-span-2"
        >
          {trends.error ? (
            <p className="text-sm text-muted-foreground">{trends.error.message}</p>
          ) : !t ? (
            <Skeleton className="h-64" />
          ) : (
            <ChartContainer
              config={trendConfig}
              className="aspect-auto h-64 w-full"
              role="img"
              aria-label={`${t.current.applications} applications, ${t.current.approved} approved and ${t.current.declined} declined in the last ${days} days`}
            >
              <BarChart data={chartData} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
                <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="applications" fill="var(--color-applications)" radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                <Bar dataKey="approved" fill="var(--color-approved)" radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                <Bar dataKey="declined" fill="var(--color-declined)" radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
          )}
        </Panel>

        <Panel
          id="feed"
          title="Recent activity"
          description="Across every application"
          bodyClassName="p-0"
          actions={
            isAdmin && (
              <Button asChild variant="ghost" size="sm">
                <Link href="/activity">
                  View log <ArrowRight aria-hidden />
                </Link>
              </Button>
            )
          }
        >
          {feed.error ? (
            <p className="p-5 text-sm text-muted-foreground">{feed.error.message}</p>
          ) : !feed.data ? (
            <div className="p-5">
              <Skeleton className="h-56" />
            </div>
          ) : feed.data.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No activity yet.</p>
          ) : (
            <ul className="divide-y">
              {feed.data.map((e) => (
                <li key={e.id}>
                  <Link
                    href={e.application_id ? `/applications/${e.application_id}` : "/applications"}
                    className="flex items-start gap-3 px-5 py-2.5 outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-1.5 size-2 shrink-0 rounded-full",
                        DOT[e.action] ?? (e.action.startsWith("whatsapp") ? "bg-info" : "bg-muted-foreground/50"),
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        <span className="font-medium">{AUDIT_LABEL[e.action] ?? e.action.replace(/_/g, " ")}</span>
                        {e.merchant_name && <span className="text-muted-foreground"> · {e.merchant_name}</span>}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {e.actor} · {relative(e.at)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 sm:mt-6 sm:gap-6 lg:grid-cols-3">
        <Panel id="pipeline" title="Pipeline" description="Applications by status">
          {s ? (
            <ul className="space-y-3.5">
              {PIPELINE.map((st) => {
                const n = s.by_status[st] ?? 0;
                const meta = STATUS_META[st];
                const share = s.total_applications ? n / s.total_applications : 0;
                return (
                  <li key={st}>
                    <Link href={`/applications?status=${st}`} className="group block rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground group-hover:text-foreground">{meta.label}</span>
                        <span className="font-medium tabular-nums">{n}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                        <div className={cn("h-1.5 rounded-full", TONE_BAR[meta.tone])} style={{ width: `${share * 100}%` }} />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Skeleton className="h-52" />
          )}
        </Panel>

        <Panel id="bands" title="Risk mix" description="Applications by score band, A is lowest risk">
          {s ? (
            <ChartContainer
              config={bandConfig}
              className="aspect-auto h-52 w-full"
              role="img"
              aria-label={`Band counts: ${bands.map((b) => `${b.band} ${b.count}`).join(", ")}`}
            >
              <BarChart data={bands} margin={{ top: 16, right: 4, left: 4, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="band" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator labelFormatter={(l) => `Band ${l}`} />} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} label={{ position: "top", fontSize: 11, fill: "var(--muted-foreground)" }}>
                  {bands.map((b) => (
                    <Cell key={b.band} fill={BAND_COLORS[b.band] ?? "var(--chart-2)"} />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          ) : (
            <Skeleton className="h-52" />
          )}
        </Panel>

        <Panel id="attention" title="Needs attention" description="Waiting on an officer" bodyClassName="p-0">
          {recent.loading && !recent.data ? (
            <div className="p-5">
              <Skeleton className="h-44" />
            </div>
          ) : recent.error ? (
            <p className="p-5 text-sm text-muted-foreground">{recent.error.message}</p>
          ) : attention.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">Nothing is waiting. Every application has a decision.</p>
          ) : (
            <ul className="divide-y">
              {attention.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/applications/${a.id}`}
                    className="flex items-start gap-3 px-5 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
                  >
                    <span aria-hidden className="mt-0.5 text-muted-foreground">
                      {a.needs_callback ? (
                        <Phone className="size-4 text-warning" />
                      ) : a.fraud_risk === "high" ? (
                        <TriangleAlert className="size-4 text-danger" />
                      ) : (
                        <Users className="size-4" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.merchant_name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {a.needs_callback ? "Asked for a call-back on WhatsApp" : STATUS_META[a.status].label} · {relative(a.updated_at)}
                      </span>
                    </span>
                    <ArrowRight aria-hidden className="mt-0.5 size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Card className="mt-4 gap-0 overflow-hidden py-0 sm:mt-6" role="region" aria-labelledby="recent-h">
        <SectionHeader
          id="recent-h"
          title="Recent applications"
          description={s ? `${compact(s.whatsapp_conversations)} WhatsApp conversations on record` : undefined}
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href="/applications">
                View all <ArrowRight aria-hidden />
              </Link>
            </Button>
          }
        />
        <ApplicationsTable rows={apps.slice(0, 6)} loading={recent.loading && !recent.data} error={recent.error} onRetry={() => void recent.reload()} compact />
      </Card>
    </>
  );
}
