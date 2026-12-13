"use client";

import { ArrowRight, Banknote, CirclePlus, Gauge, Phone, TriangleAlert, Users } from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Cell, XAxis } from "recharts";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { BAND_COLORS, compact, money, pct, relative, STATUS_META } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";

import { ApplicationsTable } from "../ApplicationsTable";
import { ErrorAlert, Kpi, PageHeader, Panel, SectionHeader } from "../shared";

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

/** Only runs once the user has loaded in the browser, so the clock never differs between server and client. */
function greeting(name: string | undefined) {
  if (!name) return "Portfolio overview";
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return `${part}, ${name.split(" ")[0]}`;
}

export function Overview() {
  const { user, canWork } = useSession();
  const summary = useApi("portfolio", api.portfolio);
  const recent = useApi("recent", () => api.applications());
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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {s ? (
          <>
            <Kpi label="Applications" value={s.total_applications.toLocaleString()} hint={`${s.by_status.in_review ?? 0} waiting for a decision`} icon={<Users />} />
            <Kpi label="Approval rate" value={pct(s.approval_rate)} hint="Approved or disbursed, of decided" icon={<Gauge />} />
            <Kpi
              label="Disbursed"
              value={money(s.disbursed_volume, "USD")}
              hint={`${money(s.approved_volume, "USD")} approved, not yet paid out`}
              icon={<Banknote />}
            />
            <Kpi label="Average score" value={s.average_score.toFixed(0)} hint="Scale 300 to 850" icon={<Gauge />} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[96px] rounded-xl sm:h-[110px]" />)
        )}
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
                <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={44} label={{ position: "top", fontSize: 11, fill: "var(--muted-foreground)" }}>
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
