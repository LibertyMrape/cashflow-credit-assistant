"use client";

import { Info, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import { money } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Application, DecisionAction } from "@/lib/types";

import { ErrorAlert, Field, Spinner } from "./shared";

export const ACTION_META: Record<DecisionAction, { label: string; verb: string; variant: "default" | "outline" | "destructive" }> = {
  approve: { label: "Approve", verb: "Approve loan", variant: "default" },
  disburse: { label: "Mark disbursed", verb: "Confirm disbursement", variant: "default" },
  refer: { label: "Refer", verb: "Refer for review", variant: "outline" },
  decline: { label: "Decline", verb: "Decline application", variant: "destructive" },
  withdraw: { label: "Withdraw", verb: "Withdraw application", variant: "outline" },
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
  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {action && <DecisionForm key={action} app={app} action={action} onClose={onClose} onDone={onDone} />}
      </DialogContent>
    </Dialog>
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
  const { user } = useSession();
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
  const limit = user?.role === "officer" ? user.approval_limit : null;
  const overLimit = action === "approve" && limit !== null && amt > limit;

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
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      if (err instanceof ApiError && err.status === 403) toast.error("Not allowed", { description: message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{meta.verb}</DialogTitle>
        <DialogDescription>
          {app.merchant_name} · <span className="font-mono">{app.reference}</span>. The model recommends{" "}
          <strong className="font-medium text-foreground">{app.model_decision}</strong>
          {loan.amount > 0 && (
            <>
              {" "}
              up to <span className="tabular-nums">{money(loan.amount, app.currency)}</span> over {loan.tenor_months} months
            </>
          )}
          .
        </DialogDescription>
      </DialogHeader>

      {action === "approve" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Amount (${app.currency})`} htmlFor="d-amount" hint={limit !== null ? `Your limit is ${money(limit, "USD")}.` : undefined}>
            <Input
              id="d-amount"
              type="number"
              inputMode="decimal"
              min={1}
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              aria-invalid={overLimit || undefined}
              className="tabular-nums"
            />
          </Field>
          <Field label="Tenor (months)" htmlFor="d-tenor">
            <Input id="d-tenor" type="number" min={1} max={36} value={tenor} onChange={(e) => setTenor(e.target.value)} required className="tabular-nums" />
          </Field>
        </div>
      )}

      {overLimit && (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertTitle>Above your approval limit</AlertTitle>
          <AlertDescription>
            This amount is above your limit of {money(limit ?? 0, "USD")}. The service will refuse it; refer the application so an admin can approve it.
          </AlertDescription>
        </Alert>
      )}

      {isOverride && (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertTitle>This is an override</AlertTitle>
          <AlertDescription>
            The decision goes beyond the model&apos;s recommendation, so a written reason is required and it is flagged in the audit trail.
          </AlertDescription>
        </Alert>
      )}

      {action === "disburse" && (
        <Alert variant="info">
          <Info />
          <AlertDescription>Only confirm once the funds have actually been sent. If the merchant opted in on WhatsApp, they are told.</AlertDescription>
        </Alert>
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
          aria-describedby="d-reason-hint"
        />
      </Field>

      {error && <ErrorAlert title="The decision was not recorded">{error}</ErrorAlert>}

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant={meta.variant === "outline" ? "default" : meta.variant} disabled={busy} aria-busy={busy || undefined}>
          {busy && <Spinner />}
          {meta.verb}
        </Button>
      </DialogFooter>
    </form>
  );
}
