"use client";

import { Download, History, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { actionStyle } from "@/lib/activity";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { ROLE_LABEL, useSession } from "@/lib/session";
import type { ActivityEvent } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";

import { AUDIT_LABEL, describeDetail } from "../AuditTimeline";
import { EmptyState, ErrorAlert, NoAccess, PageHeader } from "../shared";

const ALL = "all";
const PAGE = 50;

function dayLabel(iso: string, today: string, yesterday: string) {
  const d = iso.slice(0, 10);
  if (d === today) return "Today";
  if (d === yesterday) return "Yesterday";
  return new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function toCsv(rows: ActivityEvent[]) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const head = ["at", "event", "actor", "role", "reference", "merchant", "detail"];
  return [
    head.join(","),
    ...rows.map((e) =>
      [e.at, AUDIT_LABEL[e.action] ?? e.action, e.actor, e.actor_role ?? "", e.reference ?? "", e.merchant_name ?? "", describeDetail(e.detail ?? {}) ?? ""]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}

export function ActivityView() {
  const { isAdmin, status } = useSession();
  const [action, setAction] = useState(ALL);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const key = isAdmin ? `activity:${action}:${debounced}:${limit}` : null;
  const log = useApi(key, () => api.activity({ limit, action: action === ALL ? undefined : action, q: debounced || undefined }));
  const events = useMemo(() => log.data ?? [], [log.data]);

  const groups = useMemo(() => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
    const out: { label: string; items: ActivityEvent[] }[] = [];
    for (const e of events) {
      const label = dayLabel(e.at, today, yesterday);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(e);
      else out.push({ label, items: [e] });
    }
    return out;
  }, [events]);

  if (status === "ready" && !isAdmin) {
    return (
      <>
        <PageHeader title="Activity log" />
        <NoAccess
          title="The activity log is for administrators"
          action={
            <Button asChild variant="outline">
              <Link href="/applications">Go to applications</Link>
            </Button>
          }
        >
          Each application still shows its own history on its page.
        </NoAccess>
      </>
    );
  }

  const exportCsv = () => {
    const blob = new Blob([toCsv(events)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "activity-log.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export ready", { description: `${events.length} events saved as CSV.` });
  };

  const filtered = action !== ALL || Boolean(debounced);

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Activity log"
        description="Every action on every application: who did it, in which role, and when. Kept for audit and compliance reviews."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!events.length}>
            <Download aria-hidden /> Export CSV
          </Button>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-col gap-2 border-b p-3 sm:flex-row sm:items-center">
          <Select value={action} onValueChange={setAction}>
            <SelectTrigger size="sm" className="sm:w-56" aria-label="Event type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All events</SelectItem>
              {Object.entries(AUDIT_LABEL).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative sm:ml-auto sm:w-72">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <label htmlFor="activity-search" className="sr-only">
              Search activity
            </label>
            <Input
              id="activity-search"
              type="search"
              placeholder="Search merchant, reference or person"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="h-8 pl-8"
            />
          </div>
        </div>

        {log.error ? (
          <div className="p-5">
            <ErrorAlert title="Could not load the activity log">{log.error.message}</ErrorAlert>
          </div>
        ) : !log.data ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            icon={filtered ? <Search /> : <History />}
            title={filtered ? "No events match" : "No activity yet"}
            action={
              filtered && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAction(ALL);
                    setQ("");
                  }}
                >
                  <X aria-hidden /> Clear filters
                </Button>
              )
            }
          >
            {filtered ? "Try another event type or search term." : "Events appear here as soon as an application is created or decided."}
          </EmptyState>
        ) : (
          <div>
            {groups.map((g) => (
              <section key={g.label} aria-label={g.label}>
                <h2 className="sticky top-14 z-[1] border-b bg-muted/60 px-5 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur">{g.label}</h2>
                <ul className="divide-y">
                  {g.items.map((e) => {
                    const { icon: Icon, className } = actionStyle(e.action);
                    const extra = describeDetail(e.detail ?? {});
                    return (
                      <li key={e.id} className="flex items-start gap-3 px-5 py-3">
                        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", className)}>
                          <Icon aria-hidden className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm">
                            <span className="font-medium">{AUDIT_LABEL[e.action] ?? e.action.replace(/_/g, " ")}</span>
                            {e.merchant_name && (
                              <>
                                <span className="text-muted-foreground"> · </span>
                                {e.application_id ? (
                                  <Link href={`/applications/${e.application_id}`} className="hover:underline">
                                    {e.merchant_name}
                                  </Link>
                                ) : (
                                  e.merchant_name
                                )}
                              </>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            <span className="text-foreground/80">{e.actor}</span>
                            {e.actor_role && <> · {ROLE_LABEL[e.actor_role] ?? e.actor_role}</>}
                            {e.reference && (
                              <>
                                {" "}
                                · <span className="font-mono">{e.reference}</span>
                              </>
                            )}
                          </p>
                          {extra && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{extra}</p>}
                        </div>
                        <time dateTime={e.at} title={dateTime(e.at)} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {new Date(e.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        {log.data && events.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t px-5 py-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums">{events.length} events</span>
            {events.length >= limit && (
              <Button size="sm" variant="outline" onClick={() => setLimit((n) => n + PAGE)} disabled={log.loading}>
                Load more
              </Button>
            )}
          </div>
        )}
      </Card>
    </>
  );
}
