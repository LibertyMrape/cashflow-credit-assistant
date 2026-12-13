"use client";

import { CirclePlus, Download, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { STATUS_META } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ApplicationSummary } from "@/lib/types";
import { useApi } from "@/lib/useApi";

import { ApplicationsTable } from "../ApplicationsTable";
import { EmptyState, PageHeader } from "../shared";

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
  const { canWork } = useSession();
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
    const rows = list.data ?? [];
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `applications${status ? `-${status}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export ready", { description: `${rows.length} application${rows.length === 1 ? "" : "s"} saved as CSV.` });
  };

  const filtered = Boolean(debounced || status);

  return (
    <>
      <PageHeader
        title="Applications"
        description="Every loan application from the web console and WhatsApp, with the model's view and the officer's decision."
        actions={
          <>
            <Button variant="outline" onClick={exportCsv} disabled={!list.data?.length}>
              <Download aria-hidden /> <span className="sm:hidden">Export</span>
              <span className="hidden sm:inline">Export CSV</span>
            </Button>
            {canWork && (
              <Button asChild className="hidden md:inline-flex">
                <Link href="/assess">
                  <CirclePlus aria-hidden /> New assessment
                </Link>
              </Button>
            )}
          </>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-col gap-3 border-b p-3 md:flex-row md:items-center md:justify-between">
          <Tabs value={status || "all"} onValueChange={(v) => setStatus(v === "all" ? "" : v)} className="min-w-0">
            <div className="-mx-1 overflow-x-auto px-1">
              <TabsList aria-label="Filter by status">
                {FILTERS.map((f) => (
                  <TabsTrigger key={f || "all"} value={f || "all"} className="px-2.5 text-xs">
                    {f ? STATUS_META[f].label : "All"}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <div className="relative md:w-72">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <label htmlFor="app-search" className="sr-only">
              Search applications
            </label>
            <Input
              id="app-search"
              type="search"
              placeholder="Search merchant or reference"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="h-8 pl-8"
            />
          </div>
        </div>
        <ApplicationsTable
          rows={list.data ?? []}
          loading={list.loading && !list.data}
          error={list.error}
          onRetry={() => void list.reload()}
          empty={
            filtered ? (
              <EmptyState
                icon={<Search />}
                title="No applications match"
                action={
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQ("");
                      setStatus("");
                    }}
                  >
                    <X aria-hidden /> Clear filters
                  </Button>
                }
              >
                Try another status or search term.
              </EmptyState>
            ) : (
              <EmptyState
                title="No applications yet"
                action={
                  canWork && (
                    <Button asChild size="sm">
                      <Link href="/assess">Run the first assessment</Link>
                    </Button>
                  )
                }
              >
                Applications appear here when an officer runs an assessment or a merchant applies on WhatsApp.
              </EmptyState>
            )
          }
        />
        {list.data && list.data.length > 0 && (
          <p className="border-t px-5 py-3 text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {list.data.length} application{list.data.length === 1 ? "" : "s"}
          </p>
        )}
      </Card>
    </>
  );
}
