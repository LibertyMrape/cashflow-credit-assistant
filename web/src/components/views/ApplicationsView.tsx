"use client";

import { ChevronLeft, ChevronRight, CirclePlus, Copy, Columns3, Download, ListFilter, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { RISK_META, STATUS_META } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ApplicationSummary } from "@/lib/types";
import { useApi } from "@/lib/useApi";

import { ApplicationsTable, COLUMN_LABEL, type ColumnKey, sourceLabel, type SortDir, type SortKey } from "../ApplicationsTable";
import { EmptyState, PageHeader } from "../shared";

const ANY = "any";
const BANDS = ["A", "B", "C", "D", "E"];
const RISKS = ["low", "medium", "high"];
const AGES: [string, string][] = [
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
  ["90", "Last 90 days"],
];
const PAGE_SIZES = [10, 25, 50];
const COLUMNS = Object.keys(COLUMN_LABEL) as ColumnKey[];

function sortValue(a: ApplicationSummary, key: SortKey): string | number {
  if (key === "amount") return a.approved_amount ?? a.offered_amount;
  if (key === "merchant_name") return a.merchant_name.toLowerCase();
  return a[key];
}

function download(name: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  const active = value !== ANY;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} className={active ? "border-primary/40 bg-primary/5 text-foreground" : "text-muted-foreground"}>
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>Any</SelectItem>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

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

  const [band, setBand] = useState(ANY);
  const [risk, setRisk] = useState(ANY);
  const [source, setSource] = useState(ANY);
  // The cutoff is fixed when the filter is picked, so rendering stays pure.
  const [ageFilter, setAgeFilter] = useState<{ value: string; cutoff: number | null }>({ value: ANY, cutoff: null });
  const age = ageFilter.value;
  const setAge = (value: string) => setAgeFilter({ value, cutoff: value === ANY ? null : Date.now() - Number(value) * 86_400_000 });
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "created_at", dir: "desc" });
  const [hidden, setHidden] = useState<Set<ColumnKey>>(() => new Set());
  const [pageSize, setPageSize] = useState(10);
  const filterKey = [status, debounced, band, risk, source, age, pageSize].join("|");
  const [paging, setPaging] = useState({ key: filterKey, page: 0 });
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (n: number) => setPaging({ key: filterKey, page: n });
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const all = list.data;
  const sources = useMemo(() => [...new Set((all ?? []).map((a) => a.source))].sort(), [all]);
  const rows = useMemo(() => {
    const cutoff = ageFilter.cutoff;
    const out = (all ?? []).filter(
      (a) =>
        (band === ANY || a.band === band) &&
        (risk === ANY || a.fraud_risk === risk) &&
        (source === ANY || a.source === source) &&
        (cutoff === null || new Date(a.created_at).getTime() >= cutoff),
    );
    const dir = sort.dir === "asc" ? 1 : -1;
    return out.sort((x, y) => {
      const a = sortValue(x, sort.key);
      const b = sortValue(y, sort.key);
      return a < b ? -dir : a > b ? dir : 0;
    });
  }, [all, band, risk, source, ageFilter, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = rows.slice(current * pageSize, current * pageSize + pageSize);
  const extraFilters = [band, risk, source, age].filter((v) => v !== ANY).length;
  const chosen = rows.filter((r) => selected.has(r.id));

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "merchant_name" ? "asc" : "desc" }));
  const onSelect = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const clearExtra = () => {
    setBand(ANY);
    setRisk(ANY);
    setSource(ANY);
    setAge(ANY);
  };

  const setStatus = (s: string) => {
    const next = new URLSearchParams(params.toString());
    if (s) next.set("status", s);
    else next.delete("status");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const exportCsv = (subset: ApplicationSummary[] = rows, name = `applications${status ? `-${status}` : ""}.csv`) => {
    download(name, toCsv(subset));
    toast.success("Export ready", { description: `${subset.length} application${subset.length === 1 ? "" : "s"} saved as CSV.` });
  };

  const copyRefs = async () => {
    try {
      await navigator.clipboard.writeText(chosen.map((r) => r.reference).join("\n"));
      toast.success(`${chosen.length} reference${chosen.length === 1 ? "" : "s"} copied`);
    } catch {
      toast.error("Could not copy to the clipboard");
    }
  };

  const filtered = Boolean(debounced || status || extraFilters);

  return (
    <>
      <PageHeader
        title="Applications"
        description="Every loan application from the web console and WhatsApp, with the model's view and the officer's decision."
        actions={
          <>
            <Button variant="outline" onClick={() => exportCsv()} disabled={!rows.length}>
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
        {chosen.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b bg-primary/5 px-3 py-2" role="toolbar" aria-label="Bulk actions">
            <span className="px-2 text-sm font-medium tabular-nums">{chosen.length} selected</span>
            <Button size="sm" variant="outline" onClick={() => exportCsv(chosen, "applications-selected.csv")}>
              <Download aria-hidden /> Export selected
            </Button>
            <Button size="sm" variant="outline" onClick={() => void copyRefs()}>
              <Copy aria-hidden /> Copy references
            </Button>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
              <X aria-hidden /> Clear selection
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
            <ListFilter aria-hidden className="size-4 text-muted-foreground" />
            <FilterSelect label="Band" value={band} onChange={setBand} options={BANDS.map((b) => [b, `Band ${b}`])} />
            <FilterSelect label="Fraud" value={risk} onChange={setRisk} options={RISKS.map((r) => [r, RISK_META[r]?.label ?? r])} />
            <FilterSelect label="Source" value={source} onChange={setSource} options={sources.map((x) => [x, sourceLabel(x)])} />
            <FilterSelect label="Created" value={age} onChange={setAge} options={AGES} />
            {extraFilters > 0 && (
              <Button size="sm" variant="ghost" onClick={clearExtra}>
                <X aria-hidden /> Reset
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="ml-auto hidden md:inline-flex">
                  <Columns3 aria-hidden /> Columns
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {COLUMNS.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c}
                    checked={!hidden.has(c)}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(on) =>
                      setHidden((prev) => {
                        const next = new Set(prev);
                        if (on) next.delete(c);
                        else next.add(c);
                        return next;
                      })
                    }
                  >
                    {COLUMN_LABEL[c]}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        <ApplicationsTable
          rows={pageRows}
          loading={list.loading && !list.data}
          error={list.error}
          onRetry={() => void list.reload()}
          sort={sort}
          onSort={onSort}
          hidden={hidden}
          selected={selected}
          onSelect={onSelect}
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
                      clearExtra();
                    }}
                  >
                    <X aria-hidden /> Clear filters
                  </Button>
                }
              >
                Try another status, filter or search term.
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
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
            <p className="tabular-nums" aria-live="polite">
              Showing {current * pageSize + 1} to {Math.min(rows.length, (current + 1) * pageSize)} of {rows.length}
              {all && rows.length !== all.length ? ` (filtered from ${all.length})` : ""}
            </p>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline">Rows per page</span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger size="sm" className="w-[70px]" aria-label="Rows per page">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="px-1 tabular-nums">
                Page {current + 1} of {pages}
              </span>
              <Button size="icon" variant="outline" className="size-8" onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="Previous page">
                <ChevronLeft aria-hidden />
              </Button>
              <Button size="icon" variant="outline" className="size-8" onClick={() => setPage(current + 1)} disabled={current >= pages - 1} aria-label="Next page">
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
