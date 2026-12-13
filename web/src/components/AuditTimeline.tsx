import { dateTime } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/session";
import type { AuditEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

export const AUDIT_LABEL: Record<string, string> = {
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

export function describeDetail(detail: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof detail.reason === "string" && detail.reason) parts.push(`“${detail.reason}”`);
  if (typeof detail.amount === "number") parts.push(`amount ${detail.amount.toLocaleString()}`);
  if (typeof detail.tenor_months === "number") parts.push(`${detail.tenor_months} months`);
  if (Array.isArray(detail.override) && detail.override.length) parts.push(`override: ${detail.override.join(", ")}`);
  if (typeof detail.reason_code === "string") parts.push(String(detail.reason_code).replace(/_/g, " "));
  if (typeof detail.source === "string") parts.push(`via ${detail.source}`);
  if (typeof detail.score === "number") parts.push(`score ${detail.score}`);
  if (typeof detail.reference === "string") parts.push(detail.reference);
  return parts.length ? parts.join(" · ") : null;
}

const DOT: Record<string, string> = {
  approve: "bg-positive",
  disburse: "bg-primary",
  decline: "bg-danger",
  refer: "bg-warning",
  withdraw: "bg-muted-foreground",
};

/** Vertical timeline of audit events: what happened, who did it in which role, and when. */
export function AuditTimeline({ events, empty = "No activity recorded yet." }: { events: AuditEvent[]; empty?: string }) {
  if (events.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="relative space-y-4 border-l pl-5">
      {events.map((e) => {
        const extra = describeDetail(e.detail ?? {});
        return (
          <li key={e.id} className="relative">
            <span
              aria-hidden
              className={cn(
                "absolute top-1.5 -left-[24.5px] size-2 rounded-full ring-4 ring-card",
                DOT[e.action] ?? (e.action.startsWith("whatsapp") ? "bg-info" : "bg-muted-foreground/60"),
              )}
            />
            <div className="text-sm font-medium">{AUDIT_LABEL[e.action] ?? e.action.replace(/_/g, " ")}</div>
            <div className="text-xs text-muted-foreground">
              <span className="text-foreground/80">{e.actor}</span>
              {e.actor_role && <> · {ROLE_LABEL[e.actor_role] ?? e.actor_role}</>} · <time dateTime={e.at}>{dateTime(e.at)}</time>
            </div>
            {extra && <div className="mt-0.5 text-xs text-muted-foreground">{extra}</div>}
          </li>
        );
      })}
    </ol>
  );
}
