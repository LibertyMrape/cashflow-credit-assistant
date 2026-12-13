"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateOnly, MODEL_META, money, RISK_META } from "@/lib/format";
import type { ApplicationSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

import { BandBadge, EmptyState, ErrorAlert, StatusBadge, ToneBadge } from "./shared";

export type SortKey = "merchant_name" | "score" | "amount" | "created_at";
export type SortDir = "asc" | "desc";
export type ColumnKey = "score" | "model" | "fraud" | "amount" | "status" | "source" | "created";

export const COLUMN_LABEL: Record<ColumnKey, string> = {
  score: "Score",
  model: "Model",
  fraud: "Fraud",
  amount: "Amount",
  status: "Status",
  source: "Source",
  created: "Created",
};

const SOURCE_LABEL: Record<string, string> = { web: "Web console", whatsapp: "WhatsApp", demo: "Demo", api: "API" };
export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s;

const head = "text-xs text-muted-foreground";

function SortHead({
  label,
  col,
  sort,
  onSort,
  className,
}: {
  label: string;
  col: SortKey;
  sort?: { key: SortKey; dir: SortDir };
  onSort?: (key: SortKey) => void;
  className?: string;
}) {
  if (!onSort) return <TableHead className={cn(head, className)}>{label}</TableHead>;
  const active = sort?.key === col;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead className={cn(head, className)} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(col)}
        className={cn(
          "-mx-1.5 inline-flex items-center gap-1 rounded px-1.5 py-1 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
          active && "text-foreground",
          className?.includes("text-right") && "flex-row-reverse",
        )}
      >
        {label}
        <Icon aria-hidden className={cn("size-3.5", !active && "opacity-50")} />
      </button>
    </TableHead>
  );
}

export function ApplicationsTable({
  rows,
  loading,
  error,
  compact,
  empty,
  onRetry,
  sort,
  onSort,
  hidden,
  selected,
  onSelect,
}: {
  rows: ApplicationSummary[];
  loading?: boolean;
  error?: Error | null;
  compact?: boolean;
  empty?: ReactNode;
  onRetry?: () => void;
  sort?: { key: SortKey; dir: SortDir };
  onSort?: (key: SortKey) => void;
  hidden?: Set<ColumnKey>;
  selected?: Set<string>;
  onSelect?: (ids: string[], on: boolean) => void;
}) {
  if (error)
    return (
      <div className="p-5">
        <ErrorAlert
          title="Could not load applications"
          action={
            onRetry && (
              <button type="button" onClick={onRetry} className="text-sm font-medium underline underline-offset-4">
                Try again
              </button>
            )
          }
        >
          {error.message}
        </ErrorAlert>
      </div>
    );
  if (loading)
    return (
      <div className="space-y-2 p-5" aria-busy="true" aria-label="Loading applications">
        {Array.from({ length: compact ? 4 : 8 }, (_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    );
  if (rows.length === 0) return <>{empty ?? <EmptyState title="No applications yet">Run an assessment to create the first one.</EmptyState>}</>;

  const show = (c: ColumnKey) => !hidden?.has(c) && (c !== "created" || !compact) && (c !== "source" || Boolean(hidden));
  const ids = rows.map((r) => r.id);
  const picked = selected ? ids.filter((id) => selected.has(id)).length : 0;
  const allState: boolean | "indeterminate" = picked === 0 ? false : picked === ids.length ? true : "indeterminate";

  return (
    <>
      <ApplicationCards rows={rows} />
      <div className="hidden md:block">
        <Table className="min-w-[760px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {onSelect && (
                <TableHead className="w-10 pr-0 pl-5">
                  <Checkbox
                    checked={allState}
                    onCheckedChange={(v) => onSelect(ids, v === true)}
                    aria-label={allState === true ? "Clear selection on this page" : "Select every application on this page"}
                  />
                </TableHead>
              )}
              <SortHead label="Merchant" col="merchant_name" sort={sort} onSort={onSort} className={onSelect ? undefined : "pl-5"} />
              {show("score") && <SortHead label="Score" col="score" sort={sort} onSort={onSort} />}
              {show("model") && <TableHead className={head}>Model</TableHead>}
              {show("fraud") && <TableHead className={head}>Fraud</TableHead>}
              {show("source") && <TableHead className={head}>Source</TableHead>}
              {show("amount") && <SortHead label="Amount" col="amount" sort={sort} onSort={onSort} className="text-right" />}
              {show("status") && <TableHead className={head}>Status</TableHead>}
              {show("created") && <SortHead label="Created" col="created_at" sort={sort} onSort={onSort} className="pr-5" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => {
              const amount = a.approved_amount ?? a.offered_amount;
              const isOn = selected?.has(a.id) ?? false;
              return (
                <TableRow key={a.id} className="group relative" data-state={isOn ? "selected" : undefined}>
                  {onSelect && (
                    <TableCell className="relative z-10 w-10 pr-0 pl-5">
                      <Checkbox checked={isOn} onCheckedChange={(v) => onSelect([a.id], v === true)} aria-label={`Select ${a.merchant_name}`} />
                    </TableCell>
                  )}
                  <TableCell className={cn("py-3", !onSelect && "pl-5")}>
                    <Link
                      href={`/applications/${a.id}`}
                      className="font-medium outline-none after:absolute after:inset-0 group-hover:underline focus-visible:underline focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
                    >
                      {a.merchant_name}
                    </Link>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono">{a.reference}</span>
                      {a.source === "whatsapp" && !show("source") && (
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle aria-hidden className="size-3" />
                          WhatsApp
                        </span>
                      )}
                      {a.needs_callback && (
                        <span className="inline-flex items-center gap-1 text-warning">
                          <Phone aria-hidden className="size-3" />
                          Call-back
                        </span>
                      )}
                    </div>
                  </TableCell>
                  {show("score") && (
                    <TableCell>
                      <span className="inline-flex items-center gap-2">
                        <BandBadge band={a.band} />
                        <span className="tabular-nums">{a.score}</span>
                      </span>
                    </TableCell>
                  )}
                  {show("model") && (
                    <TableCell>
                      <ToneBadge tone={MODEL_META[a.model_decision]?.tone}>{MODEL_META[a.model_decision]?.label ?? a.model_decision}</ToneBadge>
                    </TableCell>
                  )}
                  {show("fraud") && (
                    <TableCell>
                      <ToneBadge tone={RISK_META[a.fraud_risk]?.tone}>{RISK_META[a.fraud_risk]?.label ?? a.fraud_risk}</ToneBadge>
                    </TableCell>
                  )}
                  {show("source") && (
                    <TableCell className="text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        {a.source === "whatsapp" && <MessageCircle aria-hidden className="size-3.5" />}
                        {sourceLabel(a.source)}
                      </span>
                    </TableCell>
                  )}
                  {show("amount") && (
                    <TableCell className="text-right tabular-nums">
                      {amount > 0 ? money(amount, a.currency) : <span className="text-muted-foreground">None</span>}
                      {a.approved_amount !== null && a.approved_amount !== a.offered_amount && (
                        <div className="text-xs text-muted-foreground">offer {money(a.offered_amount, a.currency)}</div>
                      )}
                    </TableCell>
                  )}
                  {show("status") && (
                    <TableCell>
                      <StatusBadge status={a.status} />
                    </TableCell>
                  )}
                  {show("created") && <TableCell className="pr-5 text-muted-foreground tabular-nums">{dateOnly(a.created_at)}</TableCell>}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/** Phone layout: one tappable row per application, no sideways scrolling. */
function ApplicationCards({ rows }: { rows: ApplicationSummary[] }) {
  return (
    <ul className="divide-y md:hidden">
      {rows.map((a) => {
        const amount = a.approved_amount ?? a.offered_amount;
        return (
          <li key={a.id}>
            <Link
              href={`/applications/${a.id}`}
              className="flex items-center gap-3 px-4 py-3.5 outline-none active:bg-muted/70 focus-visible:bg-muted/50"
            >
              <BandBadge band={a.band} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[15px] font-medium">{a.merchant_name}</span>
                  <span className="shrink-0 text-sm font-medium tabular-nums">
                    {amount > 0 ? money(amount, a.currency) : <span className="text-muted-foreground">None</span>}
                  </span>
                </span>
                <span className="mt-1 flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="tabular-nums">Score {a.score}</span>
                    {a.source === "whatsapp" && <MessageCircle aria-label="From WhatsApp" className="size-3 shrink-0" />}
                    {a.needs_callback && <Phone aria-label="Call-back asked" className="size-3 shrink-0 text-warning" />}
                    <span aria-hidden>·</span>
                    <span className="truncate">{dateOnly(a.created_at)}</span>
                  </span>
                  <StatusBadge status={a.status} />
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/60" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
