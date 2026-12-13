"use client";

import { MessageCircle, Phone } from "lucide-react";
import Link from "next/link";

import { dateOnly, MODEL_META, money, RISK_META } from "@/lib/format";
import type { ApplicationSummary } from "@/lib/types";

import { Alert, Badge, BandBadge, EmptyState, Skeleton, StatusBadge } from "./ui";

export function ApplicationsTable({
  rows,
  loading,
  error,
  compact,
  empty,
}: {
  rows: ApplicationSummary[];
  loading?: boolean;
  error?: Error | null;
  compact?: boolean;
  empty?: React.ReactNode;
}) {
  if (error)
    return (
      <div className="p-5">
        <Alert tone="danger" title="Could not load applications">
          {error.message}
        </Alert>
      </div>
    );
  if (loading)
    return (
      <div className="space-y-2 p-5">
        {Array.from({ length: compact ? 4 : 8 }, (_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    );
  if (rows.length === 0) return <>{empty ?? <EmptyState title="No applications yet" />}</>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            <th scope="col" className="px-5 py-2.5 font-medium">
              Merchant
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Score
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Model
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Fraud
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Amount
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Status
            </th>
            {!compact && (
              <th scope="col" className="px-5 py-2.5 font-medium">
                Created
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((a) => {
            const amount = a.approved_amount ?? a.offered_amount;
            return (
              <tr key={a.id} className="group relative hover:bg-surface-2/70">
                <td className="px-5 py-3">
                  <Link href={`/applications/${a.id}`} className="font-medium text-fg after:absolute after:inset-0 group-hover:underline">
                    {a.merchant_name}
                  </Link>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                    <span className="font-mono">{a.reference}</span>
                    {a.source === "whatsapp" && (
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle aria-hidden className="h-3 w-3" />
                        WhatsApp
                      </span>
                    )}
                    {a.needs_callback && (
                      <span className="inline-flex items-center gap-1 text-warning">
                        <Phone aria-hidden className="h-3 w-3" />
                        Call-back
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-3">
                  <span className="inline-flex items-center gap-2">
                    <BandBadge band={a.band} />
                    <span className="tabular-nums text-fg">{a.score}</span>
                  </span>
                </td>
                <td className="px-3 py-3">
                  <Badge tone={MODEL_META[a.model_decision]?.tone}>{MODEL_META[a.model_decision]?.label ?? a.model_decision}</Badge>
                </td>
                <td className="px-3 py-3">
                  <Badge tone={RISK_META[a.fraud_risk]?.tone}>{RISK_META[a.fraud_risk]?.label ?? a.fraud_risk}</Badge>
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-fg">
                  {amount > 0 ? money(amount, a.currency) : <span className="text-muted">None</span>}
                  {a.approved_amount !== null && a.approved_amount !== a.offered_amount && (
                    <div className="text-xs text-muted">offer {money(a.offered_amount, a.currency)}</div>
                  )}
                </td>
                <td className="px-3 py-3">
                  <StatusBadge status={a.status} />
                </td>
                {!compact && <td className="px-5 py-3 text-muted">{dateOnly(a.created_at)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
