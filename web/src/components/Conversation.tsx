import { CheckCheck, Clock3, FileText } from "lucide-react";
import { Fragment } from "react";

import { dateTime } from "@/lib/format";
import type { WaMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Renders WhatsApp's own light formatting: *bold* and _italic_. */
function formatWa(text: string) {
  return text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <strong key={i}>{part.slice(1, -1)}</strong>;
    if (part.length > 2 && part.startsWith("_") && part.endsWith("_")) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

function clock(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/**
 * A WhatsApp-style transcript. `in` is the merchant, `out` is the bot or officer.
 * The `phone` variant looks like WhatsApp on an iPhone: day chips, bubble tails, time and read ticks inside the bubble.
 */
export function Conversation({ messages, className, variant = "panel" }: { messages: WaMessage[]; className?: string; variant?: "panel" | "phone" }) {
  const phone = variant === "phone";
  return (
    <ol className={cn(phone ? "space-y-1" : "space-y-2", className)} aria-label="Conversation">
      {messages.map((m, i) => {
        const mine = m.direction === "in";
        const day = dayLabel(m.created_at);
        const newDay = phone && (i === 0 || dayLabel(messages[i - 1].created_at) !== day);
        const grouped = phone && i > 0 && !newDay && messages[i - 1].direction === m.direction;
        return (
          <Fragment key={m.id}>
            {newDay && (
              <li aria-hidden className="flex justify-center py-2">
                <span className="rounded-lg bg-white/90 px-2.5 py-1 text-[11.5px] font-medium text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#8696a0]">
                  {day}
                </span>
              </li>
            )}
            <li className={cn("flex", mine ? "justify-end" : "justify-start", phone && !grouped && i > 0 && !newDay && "pt-1.5")}>
              <div
                className={cn(
                  "relative max-w-[85%] text-sm",
                  phone
                    ? "rounded-[18px] px-2.5 pt-1.5 pb-1 text-[14.5px] leading-[1.35] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]"
                    : "rounded-2xl px-3 py-2 shadow-sm",
                  mine
                    ? "bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]"
                    : phone
                      ? "bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]"
                      : "bg-card text-card-foreground ring-1 ring-border",
                  !phone && (mine ? "rounded-br-md" : "rounded-bl-md"),
                  phone && !grouped && (mine ? "rounded-tr-[5px]" : "rounded-tl-[5px]"),
                )}
              >
                <span className="sr-only">{mine ? "Merchant: " : "Assistant: "}</span>
                {m.media_name && (
                  <span
                    className={cn(
                      "mb-1 flex items-center gap-2",
                      phone ? "-mx-1 rounded-xl bg-black/5 px-2.5 py-2 text-[13px] dark:bg-white/10" : "text-xs opacity-80",
                    )}
                  >
                    <FileText aria-hidden className={cn("shrink-0", phone ? "size-6 text-[#e5484d]" : "h-3.5 w-3.5")} />
                    <span className="min-w-0 truncate font-medium">{m.media_name}</span>
                  </span>
                )}
                <span className="whitespace-pre-wrap break-words">{formatWa(m.body)}</span>
                {phone ? (
                  <span className="float-right mt-1.5 ml-2 inline-flex translate-y-0.5 items-center gap-0.5 text-[10.5px] text-[#667781] dark:text-[#8696a0]">
                    {clock(m.created_at)}
                    {mine &&
                      (m.status === "sending" ? (
                        <Clock3 aria-label="Sending" className="size-3" />
                      ) : (
                        <CheckCheck aria-label="Read" className="size-3.5 text-[#53bdeb]" />
                      ))}
                  </span>
                ) : (
                  <span className="mt-1 block text-right text-[10px] opacity-60">{dateTime(m.created_at)}</span>
                )}
              </div>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
