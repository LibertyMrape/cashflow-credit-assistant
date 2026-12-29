"use client";

import { Building2, Ellipsis, MessageCircle, Phone, Printer, ShieldAlert, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, ApiError } from "@/lib/api";
import { dateOnly, dateTime, merchantSlug, MODEL_META, money, pct, RISK_META } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Application, DecisionAction } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";

import { AuditTimeline } from "../AuditTimeline";
import { CashFlowChart } from "../CashFlowChart";
import { ContributionChart } from "../ContributionChart";
import { Conversation } from "../Conversation";
import { ACTION_META, DecisionDialog } from "../DecisionDialog";
import { FeatureGrid } from "../FeatureGrid";
import { FraudPanel } from "../FraudPanel";
import { LoanCard } from "../LoanCard";
import { ReasonList } from "../ReasonList";
import { RepaymentPanel } from "../RepaymentPanel";
import { ScoreGauge } from "../ScoreGauge";
import { useCrumb } from "../shell/crumb";
import { Simulator } from "../Simulator";
import { BandBadge, DescriptionList, EmptyState, PageHeader, Panel, Spinner, StatusBadge, ToneBadge } from "../shared";

const NOTIFY_REASON: Record<string, string> = {
  no_phone: "There is no WhatsApp number on this application.",
  no_whatsapp_consent: "The merchant has not opted in to WhatsApp messages.",
  outside_24h_window: "WhatsApp only allows free-form messages within 24 hours of the merchant's last message, and no approved template is set.",
  nothing_to_send: "Nothing to tell the merchant for this action.",
};

const STATUS_ACTION: Record<string, DecisionAction> = {
  disbursed: "disburse",
  approved: "approve",
  declined: "decline",
  referred: "refer",
  withdrawn: "withdraw",
};

function DecisionButtons({ app, onPick }: { app: Application; onPick: (a: DecisionAction) => void }) {
  const { user } = useSession();
  if (!user || user.role === "viewer" || app.allowed_actions.length === 0) return null;
  const perms = app.permissions;
  return (
    <>
      {app.allowed_actions.map((act) => {
        const meta = ACTION_META[act];
        const allowed = perms ? perms.actions.includes(act) : true;
        if (allowed)
          return (
            <Button
              key={act}
              variant={meta.variant === "destructive" ? "outline" : meta.variant}
              className={cn(meta.variant === "destructive" && "text-destructive hover:bg-destructive/10 hover:text-destructive")}
              onClick={() => onPick(act)}
            >
              {meta.label}
            </Button>
          );
        const reason = perms?.reason ?? "You can't take this action on this application.";
        return (
          <Tooltip key={act}>
            <TooltipTrigger asChild>
              {/* A disabled button gets no pointer or focus events, so the wrapper carries the tooltip. */}
              <span tabIndex={0} className="inline-flex rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-label={`${meta.label} is not available: ${reason}`}>
                <Button variant={meta.variant === "destructive" ? "outline" : meta.variant} disabled tabIndex={-1} aria-hidden>
                  {meta.label}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{reason}</TooltipContent>
          </Tooltip>
        );
      })}
    </>
  );
}

/** Phone layout: the decision sits in a bar above the tab bar, within thumb reach. */
function MobileDecisionBar({ app, onPick }: { app: Application; onPick: (a: DecisionAction) => void }) {
  const { user } = useSession();
  if (!user || user.role === "viewer" || app.allowed_actions.length === 0) return null;
  const perms = app.permissions;
  const can = (act: DecisionAction) => (perms ? perms.actions.includes(act) : true);
  const reason = perms?.reason ?? "You can't take this action on this application.";
  const ordered = [...app.allowed_actions].sort((x, y) => Number(ACTION_META[y].variant === "default") - Number(ACTION_META[x].variant === "default"));
  const [main, ...rest] = ordered;
  const inline = rest.length === 1 ? rest : [];
  const menu = rest.length > 1 ? rest : [];
  const blocked = !can(main);

  const destructive = (act: DecisionAction) => ACTION_META[act].variant === "destructive";
  return (
    <>
      <div aria-hidden className="h-20 md:hidden" />
      <div className="fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] z-20 border-t bg-background/90 px-4 py-3 backdrop-blur-xl backdrop-saturate-150 md:hidden print:hidden">
        {blocked && <p className="mb-2 line-clamp-2 text-xs text-muted-foreground">{reason}</p>}
        <div className="flex items-center gap-2">
          <Button
            className={cn("h-11 flex-1 rounded-xl text-[15px]", destructive(main) && "bg-transparent text-destructive")}
            variant={destructive(main) ? "outline" : ACTION_META[main].variant}
            disabled={blocked}
            onClick={() => onPick(main)}
          >
            {ACTION_META[main].label}
          </Button>
          {inline.map((act) => (
            <Button
              key={act}
              variant="outline"
              className={cn("h-11 flex-1 rounded-xl text-[15px]", destructive(act) && "text-destructive hover:text-destructive")}
              disabled={!can(act)}
              onClick={() => onPick(act)}
            >
              {ACTION_META[act].label}
            </Button>
          ))}
          {menu.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="More decisions">
                  <Ellipsis aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="min-w-48">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Other decisions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {menu.map((act) => (
                  <DropdownMenuItem
                    key={act}
                    disabled={!can(act)}
                    variant={destructive(act) ? "destructive" : "default"}
                    className="py-2.5 text-[15px]"
                    onSelect={() => onPick(act)}
                  >
                    {ACTION_META[act].label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </>
  );
}

export function ApplicationDetail() {
  const { id } = useParams<{ id: string }>();
  const { canWork } = useSession();
  const appQ = useApi(`app:${id}`, () => api.application(id));
  const audit = useApi(`audit:${id}`, () => api.audit(id));
  const convo = useApi(`convo:${id}`, () => api.conversation(id));
  const schedule = useApi(`sched:${id}`, () => api.schedule(id));
  const [action, setAction] = useState<DecisionAction | null>(null);
  const [callbackBusy, setCallbackBusy] = useState(false);
  const app = appQ.data?.id === id ? appQ.data : undefined;
  useCrumb(app?.reference ?? (appQ.error ? "Not available" : null));

  if (appQ.error && !app) {
    const notFound = appQ.error instanceof ApiError && appQ.error.status === 404;
    return (
      <Card>
        <EmptyState
          icon={<ShieldAlert />}
          title={notFound ? "Application not found" : "Could not load this application"}
          action={
            <div className="flex gap-2">
              {!notFound && (
                <Button variant="outline" size="sm" onClick={() => void appQ.reload()}>
                  Try again
                </Button>
              )}
              <Button asChild size="sm" variant={notFound ? "default" : "ghost"}>
                <Link href="/applications">Back to applications</Link>
              </Button>
            </div>
          }
        >
          {appQ.error.message}
        </EmptyState>
      </Card>
    );
  }

  if (!app)
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading application">
        <div className="space-y-2">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-8 w-80" />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-96 rounded-xl lg:col-span-2" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    );

  const a = app.assessment;
  const refreshAll = (next: Application) => {
    appQ.setData(next);
    // Reload too, so the permissions for the new status come from the API.
    void appQ.reload();
    void audit.reload();
    void schedule.reload();
    void convo.reload();
  };

  const onDecided = (next: Application, wa: Record<string, unknown>) => {
    setAction(null);
    refreshAll(next);
    const label = ACTION_META[STATUS_ACTION[next.status] ?? "withdraw"].label;
    if (wa.sent)
      toast.success(`${label} recorded`, {
        description: `The merchant was told on WhatsApp${wa.channel === "simulator" ? " (simulator, no real message sent)" : ""}.`,
      });
    else toast.success(`${label} recorded`, { description: NOTIFY_REASON[String(wa.reason)] ?? "No WhatsApp message was sent." });
  };

  const callbackDone = async () => {
    setCallbackBusy(true);
    try {
      refreshAll(await api.callbackDone(app.id));
      toast.success("Call-back marked as done");
    } catch (e) {
      toast.error("Could not update the call-back", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setCallbackBusy(false);
    }
  };

  const merchantHref = `/merchants/${encodeURIComponent(merchantSlug(app.merchant_name))}`;

  return (
    <>
      <PageHeader
        eyebrow={
          <span className="font-mono">
            {app.reference} · created {dateOnly(app.created_at)} · via {app.source}
          </span>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            {app.merchant_name} <StatusBadge status={app.status} />
            {app.is_override && <ToneBadge tone="warning">Officer override</ToneBadge>}
          </span>
        }
        description={[a.merchant.business_type, a.merchant.location].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href={merchantHref}>
                <Building2 aria-hidden /> Merchant
              </Link>
            </Button>
            <Button variant="ghost" onClick={() => window.print()} className="hidden md:inline-flex">
              <Printer aria-hidden /> Print
            </Button>
            <div className="hidden md:contents">
              <DecisionButtons app={app} onPick={setAction} />
            </div>
          </>
        }
      />

      <div className="space-y-4">
        {app.needs_callback && (
          <Alert variant="warning">
            <Phone />
            <AlertTitle>The merchant asked for a call-back on WhatsApp</AlertTitle>
            <AlertDescription>
              <span className="flex w-full flex-wrap items-center justify-between gap-3">
                <span>Call {app.phone ?? "the merchant"}{canWork ? " and then mark it done." : "."}</span>
                {canWork && (
                  <Button size="sm" variant="outline" onClick={callbackDone} disabled={callbackBusy}>
                    {callbackBusy ? <Spinner /> : <Phone aria-hidden />} Mark call-back done
                  </Button>
                )}
              </span>
            </AlertDescription>
          </Alert>
        )}
        {a.fraud.risk_level === "high" && app.status === "in_review" && (
          <Alert variant="danger">
            <TriangleAlert />
            <AlertTitle>High fraud risk</AlertTitle>
            <AlertDescription>Verify the statement with the provider before any approval. Approving needs a written override reason.</AlertDescription>
          </Alert>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Panel id="score" title="Credit score" description="Scorecard points from 13 cash-flow factors" bodyClassName="grid gap-6 md:grid-cols-[240px_1fr]">
            <ScoreGauge score={a.score} />
            <div className="grid gap-5 2xl:grid-cols-2">
              <ReasonList title="Helping the score" reasons={a.score.positive_reasons} tone="positive" />
              <ReasonList title="Hurting the score" reasons={a.score.negative_reasons} tone="negative" />
            </div>
          </Panel>

          <Panel
            id="flow"
            title="Cash flow"
            description={`${a.features.months_observed} months, ${a.features.transaction_count.toLocaleString()} transactions, ${dateOnly(a.features.period_start)} to ${dateOnly(a.features.period_end)}`}
          >
            <CashFlowChart data={a.monthly} currency={app.currency} instalment={a.loan.instalment} />
            <div className="mt-5">
              <FeatureGrid f={a.features} currency={app.currency} />
            </div>
          </Panel>

          <Panel id="drivers" title="Score drivers" description="Points each factor added or removed">
            <ContributionChart contributions={a.score.contributions} />
          </Panel>

          <Panel
            id="fraud"
            title="Fraud checks"
            actions={<ToneBadge tone={RISK_META[a.fraud.risk_level].tone}>Risk: {RISK_META[a.fraud.risk_level].label}</ToneBadge>}
          >
            <FraudPanel fraud={a.fraud} />
          </Panel>

          <Panel
            id="narr"
            title="Plain-language summary"
            description={a.narrative.source === "llm" ? "Written by the language model from the figures above" : "Written from the figures above"}
          >
            <div className="max-w-prose space-y-3 text-sm leading-relaxed text-muted-foreground">
              {a.narrative.text.split(/\n{2,}/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </Panel>
        </div>

        <div className="min-w-0 space-y-6">
          <Panel id="decision" title="Decision">
            <DescriptionList
              items={[
                ["Model recommends", <ToneBadge key="m" tone={MODEL_META[app.model_decision].tone}>{MODEL_META[app.model_decision].label}</ToneBadge>],
                [
                  "Score",
                  <span key="s" className="inline-flex items-center gap-2 tabular-nums">
                    <BandBadge band={app.band} /> {app.score}
                  </span>,
                ],
                ["Status", <StatusBadge key="st" status={app.status} />],
                ["Approved", app.approved_amount ? <span className="tabular-nums">{money(app.approved_amount, app.currency)} · {app.approved_tenor} mo</span> : "—"],
                ["Decided by", app.decided_by ?? "—"],
                ["Decided", dateTime(app.decided_at)],
              ]}
            />
            {app.decision_reason && (
              <blockquote className="mt-3 rounded-md border-l-2 border-primary bg-muted/50 px-3 py-2 text-sm text-muted-foreground">{app.decision_reason}</blockquote>
            )}
            {app.permissions?.reason && app.allowed_actions.length > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">{app.permissions.reason}</p>
            )}
          </Panel>

          {app.status === "disbursed" && <RepaymentPanel app={app} canWork={canWork} onSaved={refreshAll} />}

          <Panel id="offer" title="Model offer">
            <LoanCard loan={a.loan} />
          </Panel>

          <Panel id="sim" title="What-if" description="Test another amount or tenor against the same rules" className="print:hidden">
            <Simulator app={app} />
          </Panel>

          <Panel
            id="sched"
            title="Repayment schedule"
            description={
              schedule.data
                ? `${money(schedule.data.instalment, schedule.data.currency)} a month at ${pct(schedule.data.monthly_interest_rate, 1)}, ${money(schedule.data.total_interest, schedule.data.currency)} interest`
                : undefined
            }
            bodyClassName="p-0"
          >
            {schedule.error ? (
              <p className="p-5 text-sm text-muted-foreground">{schedule.error.message}</p>
            ) : !schedule.data ? (
              <div className="p-5">
                <Skeleton className="h-32" />
              </div>
            ) : (
              <div className="max-h-80 overflow-auto print:max-h-none">
                <Table className="text-xs tabular-nums">
                  <TableHeader className="sticky top-0 bg-card">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-5 text-muted-foreground">Due</TableHead>
                      <TableHead className="text-right text-muted-foreground">Instalment</TableHead>
                      <TableHead className="text-right text-muted-foreground">Interest</TableHead>
                      <TableHead className="pr-5 text-right text-muted-foreground">Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {schedule.data.rows.map((r) => (
                      <TableRow key={r.n}>
                        <TableCell className="py-1.5 pl-5">{dateOnly(r.due_date)}</TableCell>
                        <TableCell className="py-1.5 text-right font-medium">{money(r.instalment, schedule.data!.currency, 2)}</TableCell>
                        <TableCell className="py-1.5 text-right text-muted-foreground">{money(r.interest, schedule.data!.currency, 2)}</TableCell>
                        <TableCell className="py-1.5 pr-5 text-right text-muted-foreground">{money(r.closing_balance, schedule.data!.currency, 2)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>

          <Panel
            id="wa"
            title="WhatsApp"
            description={app.phone ? `Merchant number ${app.phone}` : "No WhatsApp number on file"}
            actions={
              <Button asChild variant="ghost" size="sm">
                <Link href={app.phone ? `/whatsapp?phone=${encodeURIComponent(app.phone)}` : "/whatsapp"}>Open</Link>
              </Button>
            }
            bodyClassName="max-h-80 overflow-auto bg-muted/30"
          >
            {convo.data && convo.data.length > 0 ? (
              <Conversation messages={convo.data.slice(-12)} />
            ) : convo.loading ? (
              <Skeleton className="h-16" />
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <MessageCircle aria-hidden className="size-4" />
                {convo.error ? convo.error.message : "No messages yet."}
              </p>
            )}
          </Panel>

          <Panel id="audit" title="Audit trail" description="Every change, who made it, their role and when">
            {audit.error ? (
              <p className="text-sm text-muted-foreground">{audit.error.message}</p>
            ) : audit.data ? (
              <AuditTimeline events={audit.data} />
            ) : (
              <Skeleton className="h-32" />
            )}
          </Panel>
        </div>
      </div>

      <MobileDecisionBar app={app} onPick={setAction} />
      <DecisionDialog app={app} action={action} onClose={() => setAction(null)} onDone={onDecided} />
    </>
  );
}
