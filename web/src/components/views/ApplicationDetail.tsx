"use client";

import { ArrowLeft, MessageCircle, Phone, Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api";
import { cn, dateOnly, dateTime, MODEL_META, money, pct, RISK_META } from "@/lib/format";
import type { Application, DecisionAction } from "@/lib/types";
import { useApi } from "@/lib/useApi";

import { CashFlowChart } from "../CashFlowChart";
import { ContributionChart } from "../ContributionChart";
import { Conversation } from "../Conversation";
import { ACTION_META, DecisionDialog } from "../DecisionDialog";
import { FeatureGrid } from "../FeatureGrid";
import { FraudPanel } from "../FraudPanel";
import { LoanCard } from "../LoanCard";
import { ReasonList } from "../ReasonList";
import { ScoreGauge } from "../ScoreGauge";
import { Simulator } from "../Simulator";
import { Alert, Badge, BandBadge, Button, Card, CardBody, CardHeader, DescriptionList, EmptyState, PageHeader, Skeleton, StatusBadge } from "../ui";

const AUDIT_LABEL: Record<string, string> = {
  created: "Application created",
  approve: "Approved",
  decline: "Declined",
  refer: "Referred",
  disburse: "Marked disbursed",
  withdraw: "Withdrawn",
  callback_requested: "Merchant asked for a call-back",
  callback_done: "Call-back completed",
  whatsapp_notified: "Merchant notified on WhatsApp",
  whatsapp_notify_skipped: "WhatsApp notice not sent",
  whatsapp_consent_given: "Merchant opted in on WhatsApp",
  whatsapp_opt_out: "Merchant opted out of WhatsApp",
  consent_recorded: "Merchant consent recorded",
};

function describeDetail(detail: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof detail.reason === "string" && detail.reason) parts.push(`“${detail.reason}”`);
  if (typeof detail.amount === "number") parts.push(`amount ${detail.amount.toLocaleString()}`);
  if (typeof detail.tenor_months === "number") parts.push(`${detail.tenor_months} months`);
  if (Array.isArray(detail.override) && detail.override.length) parts.push(`override: ${detail.override.join(", ")}`);
  if (typeof detail.reason_code === "string") parts.push(String(detail.reason_code).replace(/_/g, " "));
  if (typeof detail.source === "string") parts.push(`via ${detail.source}`);
  if (typeof detail.score === "number") parts.push(`score ${detail.score}`);
  return parts.length ? parts.join(" · ") : null;
}

const NOTIFY_REASON: Record<string, string> = {
  no_phone: "There is no WhatsApp number on this application.",
  no_whatsapp_consent: "The merchant has not opted in to WhatsApp messages.",
  outside_24h_window: "WhatsApp only allows free-form messages within 24 hours of the merchant's last message, and no approved template is set.",
  nothing_to_send: "Nothing to tell the merchant for this action.",
};

export function ApplicationDetail() {
  const { id } = useParams<{ id: string }>();
  const appQ = useApi(`app:${id}`, () => api.application(id));
  const audit = useApi(`audit:${id}`, () => api.audit(id));
  const convo = useApi(`convo:${id}`, () => api.conversation(id));
  const schedule = useApi(`sched:${id}`, () => api.schedule(id));
  const [action, setAction] = useState<DecisionAction | null>(null);
  const [notice, setNotice] = useState<{ tone: "positive" | "info" | "warning"; text: string } | null>(null);
  const [callbackBusy, setCallbackBusy] = useState(false);

  if (appQ.error)
    return (
      <Card>
        <EmptyState
          title={appQ.error.message.includes("not found") || appQ.error.message.startsWith("404") ? "Application not found" : "Could not load this application"}
          action={
            <Link href="/applications" className="text-sm font-medium text-accent hover:underline">
              Back to applications
            </Link>
          }
        >
          {appQ.error.message}
        </EmptyState>
      </Card>
    );

  const app = appQ.data?.id === id ? appQ.data : undefined;
  if (!app)
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );

  const a = app.assessment;
  const refreshAll = (next: Application) => {
    appQ.setData(next);
    void audit.reload();
    void schedule.reload();
    void convo.reload();
  };

  const onDecided = (next: Application, wa: Record<string, unknown>) => {
    setAction(null);
    refreshAll(next);
    const label = ACTION_META[(next.status === "disbursed" ? "disburse" : next.status === "approved" ? "approve" : next.status === "declined" ? "decline" : next.status === "referred" ? "refer" : "withdraw") as DecisionAction].label;
    if (wa.sent) setNotice({ tone: "positive", text: `${label} recorded. The merchant was told on WhatsApp${wa.channel === "simulator" ? " (simulator, no real message sent)" : ""}.` });
    else setNotice({ tone: "info", text: `${label} recorded. ${NOTIFY_REASON[String(wa.reason)] ?? "No WhatsApp message was sent."}` });
  };

  const callbackDone = async () => {
    setCallbackBusy(true);
    try {
      refreshAll(await api.callbackDone(app.id));
      setNotice({ tone: "positive", text: "Call-back marked as done." });
    } catch (e) {
      setNotice({ tone: "warning", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setCallbackBusy(false);
    }
  };

  return (
    <>
      <Link href="/applications" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg print:hidden">
        <ArrowLeft aria-hidden className="h-4 w-4" /> Applications
      </Link>

      <PageHeader
        eyebrow={
          <span className="font-mono">
            {app.reference} · created {dateOnly(app.created_at)} · via {app.source}
          </span>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            {app.merchant_name} <StatusBadge status={app.status} />
            {app.is_override && <Badge tone="warning">Officer override</Badge>}
          </span>
        }
        description={[a.merchant.business_type, a.merchant.location].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            <Button variant="ghost" onClick={() => window.print()}>
              <Printer aria-hidden className="h-4 w-4" /> Print report
            </Button>
            {app.allowed_actions.map((act) => (
              <Button key={act} variant={ACTION_META[act].variant} onClick={() => setAction(act)}>
                {ACTION_META[act].label}
              </Button>
            ))}
          </>
        }
      />

      <div className="space-y-4">
        {notice && (
          <Alert tone={notice.tone}>
            <span className="text-fg">{notice.text}</span>
          </Alert>
        )}
        {app.needs_callback && (
          <Alert tone="warning" title="The merchant asked for a call-back on WhatsApp">
            <span className="flex flex-wrap items-center justify-between gap-3">
              <span>Call {app.phone ?? "the merchant"} and then mark it done.</span>
              <Button size="sm" onClick={callbackDone} loading={callbackBusy}>
                <Phone aria-hidden className="h-3.5 w-3.5" /> Mark call-back done
              </Button>
            </span>
          </Alert>
        )}
        {a.fraud.risk_level === "high" && app.status === "in_review" && (
          <Alert tone="danger" title="High fraud risk">
            Verify the statement with the provider before any approval. Approving needs a written override reason.
          </Alert>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card aria-labelledby="score-h">
            <CardHeader id="score-h" title="Credit score" description="Scorecard points from 13 cash-flow factors" />
            <CardBody className="grid gap-6 md:grid-cols-[260px_1fr]">
              <ScoreGauge score={a.score} />
              <div className="grid gap-5 2xl:grid-cols-2">
                <ReasonList title="Helping the score" reasons={a.score.positive_reasons} tone="positive" />
                <ReasonList title="Hurting the score" reasons={a.score.negative_reasons} tone="negative" />
              </div>
            </CardBody>
          </Card>

          <Card aria-labelledby="flow-h">
            <CardHeader
              id="flow-h"
              title="Cash flow"
              description={`${a.features.months_observed} months, ${a.features.transaction_count.toLocaleString()} transactions, ${dateOnly(a.features.period_start)} to ${dateOnly(a.features.period_end)}`}
            />
            <CardBody>
              <CashFlowChart data={a.monthly} currency={app.currency} instalment={a.loan.instalment} />
              <div className="mt-5">
                <FeatureGrid f={a.features} currency={app.currency} />
              </div>
            </CardBody>
          </Card>

          <Card aria-labelledby="drivers-h">
            <CardHeader id="drivers-h" title="Score drivers" description="Points each factor added or removed" />
            <CardBody>
              <ContributionChart contributions={a.score.contributions} />
            </CardBody>
          </Card>

          <Card aria-labelledby="fraud-h">
            <CardHeader
              id="fraud-h"
              title="Fraud checks"
              actions={<Badge tone={RISK_META[a.fraud.risk_level].tone}>Risk: {RISK_META[a.fraud.risk_level].label}</Badge>}
            />
            <CardBody>
              <FraudPanel fraud={a.fraud} />
            </CardBody>
          </Card>

          <Card aria-labelledby="narr-h">
            <CardHeader id="narr-h" title="Plain-language summary" description={a.narrative.source === "llm" ? "Written by the language model from the figures above" : "Written from the figures above"} />
            <CardBody>
              <div className="space-y-3 text-sm leading-relaxed text-fg-2">
                {a.narrative.text.split(/\n{2,}/).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card aria-labelledby="decision-h">
            <CardHeader id="decision-h" title="Decision" />
            <CardBody>
              <DescriptionList
                items={[
                  ["Model recommends", <Badge key="m" tone={MODEL_META[app.model_decision].tone}>{MODEL_META[app.model_decision].label}</Badge>],
                  ["Score", <span key="s" className="inline-flex items-center gap-2"><BandBadge band={app.band} /> {app.score}</span>],
                  ["Status", <StatusBadge key="st" status={app.status} />],
                  ["Approved", app.approved_amount ? `${money(app.approved_amount, app.currency)} · ${app.approved_tenor} mo` : "—"],
                  ["Decided by", app.decided_by ?? "—"],
                  ["Decided", dateTime(app.decided_at)],
                ]}
              />
              {app.decision_reason && (
                <blockquote className="mt-3 rounded-lg border-l-2 border-accent bg-surface-2 px-3 py-2 text-sm text-fg-2">{app.decision_reason}</blockquote>
              )}
            </CardBody>
          </Card>

          <Card aria-labelledby="offer-h">
            <CardHeader id="offer-h" title="Model offer" />
            <CardBody>
              <LoanCard loan={a.loan} />
            </CardBody>
          </Card>

          <Card aria-labelledby="sim-h" className="print:hidden">
            <CardHeader id="sim-h" title="What-if" description="Test another amount or tenor against the same rules" />
            <CardBody>
              <Simulator app={app} />
            </CardBody>
          </Card>

          <Card aria-labelledby="sched-h">
            <CardHeader
              id="sched-h"
              title="Repayment schedule"
              description={schedule.data ? `${money(schedule.data.instalment, schedule.data.currency)} a month at ${pct(schedule.data.monthly_interest_rate, 1)}, ${money(schedule.data.total_interest, schedule.data.currency)} interest` : undefined}
            />
            {schedule.error ? (
              <CardBody>
                <p className="text-sm text-muted">{schedule.error.message}</p>
              </CardBody>
            ) : !schedule.data ? (
              <CardBody>
                <Skeleton className="h-32" />
              </CardBody>
            ) : (
              <div className="max-h-80 overflow-auto print:max-h-none">
                <table className="w-full text-right text-xs tabular-nums">
                  <thead className="sticky top-0 bg-surface text-muted">
                    <tr className="border-b border-line">
                      <th scope="col" className="px-4 py-2 text-left font-medium">Due</th>
                      <th scope="col" className="px-2 py-2 font-medium">Instalment</th>
                      <th scope="col" className="px-2 py-2 font-medium">Interest</th>
                      <th scope="col" className="px-4 py-2 font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-fg-2">
                    {schedule.data.rows.map((r) => (
                      <tr key={r.n}>
                        <td className="px-4 py-1.5 text-left">{dateOnly(r.due_date)}</td>
                        <td className="px-2 py-1.5 text-fg">{money(r.instalment, schedule.data!.currency, 2)}</td>
                        <td className="px-2 py-1.5">{money(r.interest, schedule.data!.currency, 2)}</td>
                        <td className="px-4 py-1.5">{money(r.closing_balance, schedule.data!.currency, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card aria-labelledby="wa-h">
            <CardHeader
              id="wa-h"
              title="WhatsApp"
              description={app.phone ? `Merchant number ${app.phone}` : "No WhatsApp number on file"}
              actions={
                <Link href={app.phone ? `/whatsapp?phone=${encodeURIComponent(app.phone)}` : "/whatsapp"} className="text-xs font-medium text-accent hover:underline">
                  Open
                </Link>
              }
            />
            <CardBody className="max-h-80 overflow-auto bg-surface-2/50">
              {convo.data && convo.data.length > 0 ? (
                <Conversation messages={convo.data.slice(-12)} />
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <MessageCircle aria-hidden className="h-4 w-4" />
                  No messages yet.
                </p>
              )}
            </CardBody>
          </Card>

          <Card aria-labelledby="audit-h">
            <CardHeader id="audit-h" title="Audit trail" description="Every change, who made it and when" />
            <CardBody>
              {audit.data ? (
                <ol className="relative space-y-4 border-l border-line pl-5">
                  {audit.data.map((e) => {
                    const extra = describeDetail(e.detail);
                    return (
                      <li key={e.id} className="relative">
                        <span aria-hidden className={cn("absolute -left-[25px] top-1.5 h-2 w-2 rounded-full ring-4 ring-surface", e.action.startsWith("whatsapp") ? "bg-info" : "bg-accent")} />
                        <div className="text-sm font-medium text-fg">{AUDIT_LABEL[e.action] ?? e.action}</div>
                        <div className="text-xs text-muted">
                          {e.actor} · {dateTime(e.at)}
                        </div>
                        {extra && <div className="mt-0.5 text-xs text-fg-2">{extra}</div>}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <Skeleton className="h-32" />
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <DecisionDialog app={app} action={action} onClose={() => setAction(null)} onDone={onDecided} />
    </>
  );
}
