"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { dateTime, type Tone } from "@/lib/format";
import type { Application, RepaymentStatus } from "@/lib/types";
import { DescriptionList, Field, Panel, Spinner, ToneBadge } from "./shared";

export const REPAYMENT_META: Record<RepaymentStatus, { label: string; tone: Tone; hint: string }> = {
  current: { label: "Paying on time", tone: "positive", hint: "Instalments are up to date." },
  late: { label: "Late", tone: "warning", hint: "One or more instalments are overdue. Counts toward portfolio at risk." },
  defaulted: { label: "Defaulted", tone: "danger", hint: "Written off or in recovery. Say what happened." },
  repaid: { label: "Repaid in full", tone: "neutral", hint: "Closed. Leaves the book at risk." },
};

const MIN_NOTE = 10;

/** Record how a disbursed loan is doing. These outcomes are what later re-fit the scorecard. */
export function RepaymentPanel({ app, canWork, onSaved }: { app: Application; canWork: boolean; onSaved: (next: Application) => void }) {
  const [status, setStatus] = useState<RepaymentStatus>(app.repayment_status ?? "current");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const needsNote = status === "defaulted";
  const noteShort = needsNote && note.trim().length < MIN_NOTE;
  const current = app.repayment_status ? REPAYMENT_META[app.repayment_status] : null;

  const save = async () => {
    setBusy(true);
    try {
      const next = await api.recordRepayment(app.id, status, note.trim());
      setNote("");
      onSaved(next);
      toast.success("Repayment recorded", { description: REPAYMENT_META[status].label });
    } catch (e) {
      toast.error("Could not record the repayment", { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel id="repayment" title="Repayment" description="How this loan is doing. Feeds portfolio at risk and model re-fitting.">
      <DescriptionList
        items={[
          ["Status", current ? <ToneBadge key="r" tone={current.tone} dot>{current.label}</ToneBadge> : "Not recorded yet"],
          ["Updated", app.repayment_updated_at ? `${dateTime(app.repayment_updated_at)} · ${app.repayment_updated_by ?? ""}` : "—"],
        ]}
      />
      {app.repayment_note && (
        <blockquote className="mt-3 rounded-md border-l-2 border-primary bg-muted/50 px-3 py-2 text-sm text-muted-foreground">{app.repayment_note}</blockquote>
      )}
      {canWork && (
        <div className="mt-4 space-y-3 print:hidden">
          <Field label="Update status" htmlFor="repay-status" hint={REPAYMENT_META[status].hint}>
            <Select value={status} onValueChange={(v) => setStatus(v as RepaymentStatus)}>
              <SelectTrigger id="repay-status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(REPAYMENT_META) as RepaymentStatus[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {REPAYMENT_META[s].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label={needsNote ? "What happened" : "Note (optional)"}
            htmlFor="repay-note"
            required={needsNote}
            error={noteShort && note.length > 0 ? `At least ${MIN_NOTE} characters.` : undefined}
          >
            <Textarea id="repay-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} />
          </Field>
          <Button size="sm" onClick={save} disabled={busy || noteShort}>
            {busy && <Spinner />} Save
          </Button>
        </div>
      )}
    </Panel>
  );
}
