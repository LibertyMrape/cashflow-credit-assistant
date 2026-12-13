import { Banknote, CircleCheck, CircleX, FilePlus2, Flag, MessageCircle, Phone, PhoneOff, ShieldCheck, Undo2, type LucideIcon } from "lucide-react";

/** Icon and colour for each kind of audit event, shared by the activity log, the overview feed and notifications. */
export const ACTION_STYLE: Record<string, { icon: LucideIcon; className: string }> = {
  created: { icon: FilePlus2, className: "bg-info/10 text-info" },
  approve: { icon: CircleCheck, className: "bg-positive/10 text-positive" },
  disburse: { icon: Banknote, className: "bg-primary/10 text-primary" },
  decline: { icon: CircleX, className: "bg-danger/10 text-danger" },
  refer: { icon: Flag, className: "bg-warning/10 text-warning" },
  withdraw: { icon: Undo2, className: "bg-muted text-muted-foreground" },
  callback_requested: { icon: Phone, className: "bg-warning/10 text-warning" },
  callback_done: { icon: PhoneOff, className: "bg-muted text-muted-foreground" },
  consent_recorded: { icon: ShieldCheck, className: "bg-positive/10 text-positive" },
};

export function actionStyle(action: string) {
  return ACTION_STYLE[action] ?? { icon: MessageCircle, className: action.startsWith("whatsapp") ? "bg-info/10 text-info" : "bg-muted text-muted-foreground" };
}

/** Events that need someone's attention show in the notifications bell. */
export const NOTIFY_ACTIONS = new Set(["created", "approve", "decline", "refer", "disburse", "withdraw", "callback_requested", "whatsapp_notify_skipped"]);
