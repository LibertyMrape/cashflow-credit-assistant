"use client";

import { MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateOnly, MODEL_META, money, RISK_META } from "@/lib/format";
import type { ApplicationSummary } from "@/lib/types";

import { BandBadge, EmptyState, ErrorAlert, StatusBadge, ToneBadge } from "./shared";

export function ApplicationsTable({
  rows,
  loading,
  error,
  compact,
  empty,
  onRetry,
}: {
  rows: ApplicationSummary[];
  loading?: boolean;
  error?: Error | null;
  compact?: boolean;
  empty?: ReactNode;
  onRetry?: () => void;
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

  return (
    <Table className="min-w-[760px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-5 text-xs text-muted-foreground">Merchant</TableHead>
          <TableHead className="text-xs text-muted-foreground">Score</TableHead>
          <TableHead className="text-xs text-muted-foreground">Model</TableHead>
          <TableHead className="text-xs text-muted-foreground">Fraud</TableHead>
          <TableHead className="text-right text-xs text-muted-foreground">Amount</TableHead>
          <TableHead className="text-xs text-muted-foreground">Status</TableHead>
          {!compact && <TableHead className="pr-5 text-xs text-muted-foreground">Created</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((a) => {
          const amount = a.approved_amount ?? a.offered_amount;
          return (
            <TableRow key={a.id} className="group relative">
              <TableCell className="py-3 pl-5">
                <Link
                  href={`/applications/${a.id}`}
                  className="font-medium outline-none after:absolute after:inset-0 group-hover:underline focus-visible:underline focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
                >
                  {a.merchant_name}
                </Link>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono">{a.reference}</span>
                  {a.source === "whatsapp" && (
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
              <TableCell>
                <span className="inline-flex items-center gap-2">
                  <BandBadge band={a.band} />
                  <span className="tabular-nums">{a.score}</span>
                </span>
              </TableCell>
              <TableCell>
                <ToneBadge tone={MODEL_META[a.model_decision]?.tone}>{MODEL_META[a.model_decision]?.label ?? a.model_decision}</ToneBadge>
              </TableCell>
              <TableCell>
                <ToneBadge tone={RISK_META[a.fraud_risk]?.tone}>{RISK_META[a.fraud_risk]?.label ?? a.fraud_risk}</ToneBadge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {amount > 0 ? money(amount, a.currency) : <span className="text-muted-foreground">None</span>}
                {a.approved_amount !== null && a.approved_amount !== a.offered_amount && (
                  <div className="text-xs text-muted-foreground">offer {money(a.offered_amount, a.currency)}</div>
                )}
              </TableCell>
              <TableCell>
                <StatusBadge status={a.status} />
              </TableCell>
              {!compact && <TableCell className="pr-5 text-muted-foreground tabular-nums">{dateOnly(a.created_at)}</TableCell>}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
