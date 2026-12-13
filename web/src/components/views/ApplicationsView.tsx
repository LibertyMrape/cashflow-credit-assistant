"use client";

import { Download, PlusCircle, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { cn, STATUS_META } from "@/lib/format";
import type { ApplicationSummary } from "@/lib/types";
import { useApi } from "@/lib/useApi";

import { ApplicationsTable } from "../ApplicationsTable";
import { Button, Card, EmptyState, Input, PageHeader } from "../ui";

const FILTERS = ["", "in_review", "referred", "approved", "disbursed", "declined", "withdrawn"];

function toCsv(rows: ApplicationSummary[]): string {
  const cols: (keyof ApplicationSummary)[] = [
    "reference",
    "merchant_name",
    "business_type",
    "location",
    "status",
    "model_decision",
    "score",
    "band",
    "fraud_risk",
    "offered_amount",
    "approved_amount",
    "currency",
    "source",
    "created_at",
  ];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    // Neutralise spreadsheet formulas and quote everything.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

export function ApplicationsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const status = params.get("status") ?? "";
  const [q, setQ] = useState(params.get("q") ?? "");
  const [debounced, setDebounced] = useState(q);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const list = useApi(`apps:${status}:${debounced}`, () => api.applications({ status: status || undefined, q: debounced || undefined }));

  const setStatus = (s: string) => {
    const next = new URLSearchParams(params.toString());
    if (s) next.set("status", s);
    else next.delete("status");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(list.data ?? [])], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `applications${status ? `-${status}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader
        title="Applications"
        description="Every loan application from the web console and WhatsApp, with the model's view and the officer's decision."
        actions={
          <>
            <Button onClick={exportCsv} disabled={!list.data?.length}>
              <Download aria-hidden className="h-4 w-4" /> Export CSV
            </Button>
            <Link
              href="/assess"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-accent px-3.5 text-sm font-medium text-accent-fg hover:opacity-90"
            >
              <PlusCircle aria-hidden className="h-4 w-4" /> New assessment
            </Link>
          </>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:items-center md:justify-between">
          <div role="tablist" aria-label="Filter by status" className="-mx-1 flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f || "all"}
                role="tab"
                aria-selected={status === f}
                onClick={() => setStatus(f)}
                className={cn(
                  "rounded-md px-2.5 py-1.5 text-xs font-medium",
                  status === f ? "bg-fg text-bg" : "text-fg-2 hover:bg-surface-2",
                )}
              >
                {f ? STATUS_META[f].label : "All"}
              </button>
            ))}
          </div>
          <div className="relative md:w-72">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <label htmlFor="app-search" className="sr-only">
              Search applications
            </label>
            <Input id="app-search" type="search" placeholder="Search merchant or reference" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
        </div>
        <ApplicationsTable
          rows={list.data ?? []}
          loading={list.loading && !list.data}
          error={list.error}
          empty={
            <EmptyState title="No applications match" action={debounced || status ? <Button size="sm" onClick={() => { setQ(""); setStatus(""); }}>Clear filters</Button> : undefined}>
              Try another status or search term.
            </EmptyState>
          }
        />
        {list.data && list.data.length > 0 && (
          <p className="border-t border-line px-5 py-3 text-xs text-muted" aria-live="polite">
            {list.data.length} application{list.data.length === 1 ? "" : "s"}
          </p>
        )}
      </Card>
    </>
  );
}
