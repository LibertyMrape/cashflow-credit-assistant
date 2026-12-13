"use client";

import { useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { Application, DecisionAction } from "@/lib/types";

import { Alert, Button, Field, Input, Textarea } from "./ui";

export const ACTION_META: Record<DecisionAction, { label: string; verb: string; variant: "primary" | "secondary" | "danger" }> = {
  approve: { label: "Approve", verb: "Approve loan", variant: "primary" },
  disburse: { label: "Mark disbursed", verb: "Confirm disbursement", variant: "primary" },
  refer: { label: "Refer", verb: "Refer for review", variant: "secondary" },
  decline: { label: "Decline", verb: "Decline application", variant: "danger" },
  withdraw: { label: "Withdraw", verb: "Withdraw application", variant: "secondary" },
};

const MIN_REASON = 15;

export function DecisionDialog({
  app,
  action,
  onClose,
  onDone,
}: {
  app: Application;
  action: DecisionAction | null;
  onClose: () => void;
  onDone: (app: Application, whatsapp: Record<string, unknown>) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (action && !d.open) d.showModal();
    else if (!action && d.open) d.close();
  }, [action]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="decision-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/50"
    >
      {action && <DecisionForm key={action} app={app} action={action} onClose={onClose} onDone={onDone} />}
    </dialog>
  );
}

function DecisionForm({
  app,
  action,
  onClose,
  onDone,
}: {
  app: Application;
  action: DecisionAction;
  onClose: () => void;
  onDone: (app: Application, whatsapp: Record<string, unknown>) => void;
}) {
  const loan = app.assessment.loan;
  const [amount, setAmount] = useState(String(Math.round(loan.amount || 0) || ""));
  const [tenor, setTenor] = useState(String(loan.tenor_months || 6));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = ACTION_META[action];

  const amt = Number(amount);
  const ten = Number(tenor);
  const isOverride =
    action === "approve" && (app.model_decision !== "approve" || amt > loan.amount + 0.5 || (loan.tenor_months > 0 && ten > loan.tenor_months));
  const reasonRequired = action === "decline" || action === "refer" || action === "withdraw" || isOverride;
  const reasonShort = reasonRequired && reason.trim().length < MIN_REASON;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reasonShort) {
      setError(`Please give a reason of at least ${MIN_REASON} characters. It goes into the audit trail.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.decide(app.id, {
        action,
        amount: action === "approve" && amt > 0 ? amt : undefined,
        tenor_months: action === "approve" && ten > 0 ? ten : undefined,
        reason: reason.trim() || undefined,
      });
      onDone(res.application, res.whatsapp);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
      <form onSubmit={submit} className="space-y-4 p-6">
        <div>
          <h2 id="decision-title" className="text-lg font-semibold">
            {meta.verb}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {app.merchant_name} · {app.reference}. The model recommends <strong className="text-fg">{app.model_decision}</strong>
            {loan.amount > 0 && (
              <>
                {" "}
                up to {money(loan.amount, app.currency)} over {loan.tenor_months} months
              </>
            )}
            .
          </p>
        </div>

        {action === "approve" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Amount (${app.currency})`} htmlFor="d-amount">
              <Input id="d-amount" type="number" inputMode="decimal" min={1} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </Field>
            <Field label="Tenor (months)" htmlFor="d-tenor">
              <Input id="d-tenor" type="number" min={1} max={36} value={tenor} onChange={(e) => setTenor(e.target.value)} required />
            </Field>
          </div>
        )}

        {isOverride && (
          <Alert tone="warning" title="This is an override">
            The decision goes beyond the model&apos;s recommendation, so a written reason is required and it is flagged in the audit trail.
          </Alert>
        )}

        {action === "disburse" && (
          <Alert tone="info">Only confirm once the funds have actually been sent. If the merchant opted in on WhatsApp, they are told.</Alert>
        )}

        <Field
          label={reasonRequired ? "Reason" : "Note (optional)"}
          htmlFor="d-reason"
          required={reasonRequired}
          hint={reasonRequired ? `At least ${MIN_REASON} characters. Stored in the audit trail.` : "Stored in the audit trail."}
        >
          <Textarea
            id="d-reason"
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={reasonShort && error ? true : undefined}
          />
        </Field>

        {error && <Alert tone="danger">{error}</Alert>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant={meta.variant} loading={busy}>
            {meta.verb}
          </Button>
        </div>
      </form>
  );
}
