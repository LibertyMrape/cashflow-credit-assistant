"use client";

import { ArrowLeft, MapPin, MessageCircle, Phone, RotateCw, SearchX, Store } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { dateTime, initials, money, relative } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { MerchantProfile } from "@/lib/types";

import { ApplicationsTable } from "../ApplicationsTable";
import { AuditTimeline } from "../AuditTimeline";
import { useCrumb } from "../shell/crumb";
import { BandBadge, DescriptionList, EmptyState, ErrorAlert, Kpi, Panel, StatusBadge, ToneBadge } from "../shared";

function slugToWords(slug: string) {
  return decodeURIComponent(slug).replace(/-+/g, " ").trim();
}

function LoadingProfile() {
  return (
    <div aria-busy="true" aria-label="Loading merchant">
      <div className="mb-6 flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-72" />
        </div>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

export function MerchantProfileView() {
  const { id } = useParams<{ id: string }>();
  const { canWork } = useSession();
  const [state, setState] = useState<{ id: string; data?: MerchantProfile; error?: Error } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.merchant(id);
      setState({ id, data });
    } catch (e) {
      setState({ id, error: e instanceof Error ? e : new Error(String(e)) });
    }
  }, [id]);

  useEffect(() => {
    let live = true;
    api.merchant(id).then(
      (data) => live && setState({ id, data }),
      (e) => live && setState({ id, error: e instanceof Error ? e : new Error(String(e)) }),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const current = state?.id === id ? state : null;
  const m = current?.data;
  useCrumb(m?.name ?? null);

  if (current?.error) {
    if (current.error instanceof ApiError && current.error.status === 404) {
      const words = slugToWords(id);
      return (
        <Card className="py-0">
          <EmptyState
            icon={<SearchX />}
            title="We could not find this merchant"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link href={`/merchants?q=${encodeURIComponent(words)}`}>Search for “{words}”</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/merchants">All merchants</Link>
                </Button>
              </div>
            }
          >
            The link may be out of date, or the business may be recorded under a slightly different name.
          </EmptyState>
        </Card>
      );
    }
    return (
      <ErrorAlert
        title="Could not load this merchant"
        action={
          <Button size="sm" variant="outline" onClick={load}>
            <RotateCw />
            Try again
          </Button>
        }
      >
        {current.error.message}
      </ErrorAlert>
    );
  }

  if (!m) return <LoadingProfile />;

  const wa = m.whatsapp;
  const meta = [
    m.sector && { icon: <Store />, label: m.sector },
    m.location && { icon: <MapPin />, label: m.location },
    m.phone && { icon: <Phone />, label: m.phone },
  ].filter(Boolean) as { icon: React.ReactNode; label: string }[];

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <Avatar className="size-14 rounded-xl">
            <AvatarFallback className="rounded-xl bg-brand-soft text-lg font-semibold text-primary">{initials(m.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{m.name}</h1>
              <StatusBadge status={m.latest_status} />
            </div>
            <ul className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {meta.map((x) => (
                <li key={x.label} className="flex items-center gap-1.5 [&_svg]:size-3.5">
                  <span aria-hidden>{x.icon}</span>
                  {x.label}
                </li>
              ))}
              <li>
                {wa?.opted_out ? (
                  <ToneBadge tone="warning">WhatsApp opted out</ToneBadge>
                ) : m.whatsapp_consent ? (
                  <ToneBadge tone="positive">WhatsApp consent</ToneBadge>
                ) : (
                  <ToneBadge tone="neutral">No WhatsApp consent</ToneBadge>
                )}
              </li>
            </ul>
          </div>
        </div>
        <div className="flex shrink-0 gap-2 print:hidden">
          <Button asChild variant="outline">
            <Link href="/merchants">
              <ArrowLeft />
              Merchants
            </Link>
          </Button>
          {canWork && (
            <Button asChild>
              <Link href="/assess">New assessment</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi label="Applications" value={m.applications} hint={`Last activity ${relative(m.last_activity_at)}`} />
        <Kpi label="Total approved" value={money(m.total_approved, m.currency)} />
        <Kpi label="Total disbursed" value={money(m.total_disbursed, m.currency)} />
        <Kpi
          label="Latest score"
          value={
            <span className="flex items-center gap-2">
              {m.latest_score ?? "—"}
              <BandBadge band={m.latest_band} />
            </span>
          }
          hint="300 to 850, higher is lower risk"
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 gap-6">
          <Panel id="apps" title="Applications" description="Newest first." bodyClassName="p-0 overflow-x-auto">
            <ApplicationsTable
              rows={m.application_list}
              compact
              empty={<EmptyState title="No applications on record">This merchant has no applications you can see.</EmptyState>}
            />
          </Panel>
          <Panel id="timeline" title="Activity" description="Decisions, messages and changes across all their applications.">
            <AuditTimeline events={m.timeline} empty="No activity recorded for this merchant yet." />
          </Panel>
        </div>

        <Panel
          id="whatsapp"
          title="WhatsApp"
          actions={
            wa && (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/whatsapp?phone=${encodeURIComponent(wa.phone)}`}>
                  <MessageCircle />
                  Open
                </Link>
              </Button>
            )
          }
          bodyClassName="py-2"
        >
          {wa ? (
            <DescriptionList
              items={[
                ["Number", <span key="p" className="tabular-nums">{wa.phone}</span>],
                ["Consent", wa.consent ? "Given" : "Not given"],
                ["Status", wa.opted_out ? "Opted out" : "Subscribed"],
                ["Last message", <span key="l" title={dateTime(wa.last_message_at)}>{relative(wa.last_message_at)}</span>],
              ]}
            />
          ) : (
            <p className="py-3 text-sm text-muted-foreground">No WhatsApp conversation with this merchant yet.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
