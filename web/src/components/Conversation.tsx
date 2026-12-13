import { FileText } from "lucide-react";

import { dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WaMessage } from "@/lib/types";

/** Renders WhatsApp's own light formatting: *bold* and _italic_. */
function formatWa(text: string) {
  return text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <strong key={i}>{part.slice(1, -1)}</strong>;
    if (part.length > 2 && part.startsWith("_") && part.endsWith("_")) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

/** A WhatsApp-style transcript. `in` is the merchant, `out` is the bot or officer. */
export function Conversation({ messages, className }: { messages: WaMessage[]; className?: string }) {
  return (
    <ol className={cn("space-y-2", className)} aria-label="Conversation">
      {messages.map((m) => {
        const mine = m.direction === "in";
        return (
          <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm",
                mine ? "rounded-br-md bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]" : "rounded-bl-md bg-card text-card-foreground ring-1 ring-border",
              )}
            >
              <span className="sr-only">{mine ? "Merchant: " : "Assistant: "}</span>
              {m.media_name && (
                <span className="mb-1 flex items-center gap-1.5 text-xs opacity-80">
                  <FileText aria-hidden className="h-3.5 w-3.5" /> {m.media_name}
                </span>
              )}
              <span className="whitespace-pre-wrap break-words">{formatWa(m.body)}</span>
              <span className="mt-1 block text-right text-[10px] opacity-60">{dateTime(m.created_at)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
