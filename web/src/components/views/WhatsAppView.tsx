"use client";

import { Circle, CircleCheck, Eye, Paperclip, RotateCcw, Send } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { WaMessage } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";
import { STATEMENT_ACCEPT } from "@/lib/statement";

import { Conversation } from "../Conversation";
import { EmptyState, ErrorAlert, PageHeader, Panel, Spinner, ToneBadge } from "../shared";

// A made-up number reserved for the simulator. It is never sent to WhatsApp.
const TEST_PHONE = "+263710000999";
const QUICK = ["Hi", "YES", "1", "2", "3", "4", "5", "6", "DEMO", "HELP", "STOP"];

function SetupChecklist() {
  const status = useApi("wa-status", api.waStatus);
  const s = status.data;
  const meta = s?.providers.meta;
  const steps: [string, boolean, string][] = [
    ["Simulator", true, "Built in. Talks to the real bot logic and database, never sends a message."],
    [
      "Meta developer app with the free test number",
      Boolean(meta?.configured),
      "Create a Meta developer account and a WhatsApp app, then set WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_APP_SECRET on the API.",
    ],
    ["Webhook", Boolean(meta?.configured), `Point the app's webhook at ${meta?.webhook_url ?? "/webhooks/whatsapp/meta"} with your WHATSAPP_VERIFY_TOKEN.`],
    ["Decision template", Boolean(s?.decision_template), "Optional. An approved template lets decisions reach merchants who last wrote more than 24 hours ago."],
    ["Dedicated business number", s?.active_provider === "meta" && Boolean(meta?.configured), "Later, a spare SIM that is not used on WhatsApp today."],
  ];
  return (
    <Panel
      id="setup"
      title="Connection"
      actions={s && <ToneBadge tone={s.active_provider === "simulator" ? "info" : "positive"}>Active: {s.active_provider}</ToneBadge>}
    >
      {status.error ? (
        <ErrorAlert title="Could not load the connection status">{status.error.message}</ErrorAlert>
      ) : !s ? (
        <Skeleton className="h-48" />
      ) : (
        <ol className="space-y-4">
          {steps.map(([title, done, hint]) => (
            <li key={title} className="flex gap-3">
              {done ? (
                <CircleCheck aria-label="Done" className="mt-0.5 size-4 shrink-0 text-positive" />
              ) : (
                <Circle aria-label="Not set up" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              )}
              <span>
                <span className="block text-sm font-medium">{title}</span>
                <span className="block text-xs leading-snug text-muted-foreground">{hint}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-5 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
        Messages from merchants are verified with the provider&apos;s signature before the bot reads them. Merchants must reply YES before any data is
        used, and STOP opts them out at any time.
      </p>
    </Panel>
  );
}

export function WhatsAppView() {
  const params = useSearchParams();
  const { canWork, status: sessionStatus } = useSession();
  const sessions = useApi("wa-sessions", api.waConversations);
  const [phone, setPhone] = useState(params.get("phone") ?? TEST_PHONE);
  const [draftPhone, setDraftPhone] = useState(phone);
  const thread = useApi(`wa:${phone}`, () => api.waConversation(phone));
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<WaMessage | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const messages = [...(thread.data?.messages ?? []), ...(pending ? [pending] : [])];
  const channel = thread.data?.session?.channel;
  const realChannel = Boolean(channel && channel !== "simulator");
  const readOnly = realChannel || !canWork;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const send = async (body: string, attachment: File | null = null) => {
    if (!body.trim() && !attachment) return;
    setBusy(true);
    setError(null);
    setPending({
      id: -1,
      phone,
      direction: "in",
      body: body || "",
      media_name: attachment?.name ?? null,
      channel: "simulator",
      status: "sending",
      created_at: new Date().toISOString(),
    });
    const form = new FormData();
    form.append("phone", phone);
    form.append("text", body);
    if (attachment) form.append("file", attachment);
    try {
      await api.waSend(form);
      setText("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await thread.reload();
      void sessions.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  const reset = async () => {
    try {
      await api.waReset(phone);
      toast.success("Conversation reset", { description: `${phone} starts again from the welcome message.` });
    } catch (e) {
      toast.error("Could not reset the conversation", { description: e instanceof Error ? e.message : String(e) });
    }
    await thread.reload();
    void sessions.reload();
  };

  const linked = thread.data?.session?.application_id;

  return (
    <>
      <PageHeader
        title="WhatsApp assistant"
        description="Merchants check their score, offer, status and repayments, send a statement or ask for a call-back. Try it here exactly as a merchant would."
      />

      <div className="grid gap-6 xl:grid-cols-[260px_minmax(0,1fr)_320px]">
        <Panel id="chats" title="Conversations" bodyClassName="p-0" className="xl:max-h-[720px]">
          <form
            className="flex gap-2 border-b p-3"
            onSubmit={(e) => {
              e.preventDefault();
              setPhone(draftPhone.trim() || TEST_PHONE);
            }}
          >
            <label htmlFor="wa-phone" className="sr-only">
              Phone number
            </label>
            <Input id="wa-phone" value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} className="h-8 font-mono text-xs" />
            <Button size="sm" type="submit" variant="outline">
              Open
            </Button>
          </form>
          <div className="xl:max-h-[620px] xl:overflow-auto">
            {sessions.error ? (
              <p className="p-4 text-sm text-muted-foreground">{sessions.error.message}</p>
            ) : sessions.data ? (
              sessions.data.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">No conversations yet.</p>
              ) : (
                <ul className="divide-y">
                  {sessions.data.map((s) => (
                    <li key={s.phone}>
                      <button
                        type="button"
                        onClick={() => {
                          setPhone(s.phone);
                          setDraftPhone(s.phone);
                        }}
                        aria-current={s.phone === phone ? "true" : undefined}
                        className={cn(
                          "block w-full px-4 py-3 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50",
                          s.phone === phone && "bg-brand-soft hover:bg-brand-soft",
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs">{s.phone}</span>
                          <span className="text-[10px] text-muted-foreground">{relative(s.updated_at)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{s.last_message ?? "—"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <div className="p-4">
                <Skeleton className="h-24" />
              </div>
            )}
          </div>
        </Panel>

        <Card className="flex min-w-0 flex-col gap-0 overflow-hidden py-0" role="region" aria-labelledby="chat-h">
          <div className="flex items-center justify-between gap-3 bg-[#075e54] px-4 py-3 text-white dark:bg-[#1f2c34]">
            <div className="min-w-0">
              <h2 id="chat-h" className="text-sm font-semibold">
                Cashflow Credit assistant
              </h2>
              <p className="truncate text-xs opacity-80">
                {phone} · {realChannel ? channel : "simulator"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {linked && (
                <Link href={`/applications/${linked}`} className="rounded-md bg-white/15 px-2 py-1 text-xs font-medium whitespace-nowrap hover:bg-white/25">
                  View application
                </Link>
              )}
              {!readOnly && (
                <button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-1 text-xs hover:bg-white/25">
                  <RotateCcw aria-hidden className="size-3" /> Reset
                </button>
              )}
            </div>
          </div>

          <div className="h-[460px] overflow-y-auto bg-[#efeae2] p-4 dark:bg-[#0b141a]" aria-live="polite">
            {thread.loading && !thread.data ? (
              <Skeleton className="h-full bg-black/5" />
            ) : thread.error ? (
              <ErrorAlert title="Could not load the conversation">{thread.error.message}</ErrorAlert>
            ) : messages.length === 0 ? (
              <EmptyState title="Start the conversation" className="rounded-lg bg-background/80">
                {canWork ? "Send “Hi” to see the welcome and consent message, then “DEMO” to link a sample merchant." : "No messages on this number yet."}
              </EmptyState>
            ) : (
              <Conversation messages={messages} />
            )}
            <div ref={endRef} />
          </div>

          {readOnly ? (
            <p className="flex items-center gap-2 border-t p-4 text-sm text-muted-foreground">
              <Eye aria-hidden className="size-4 shrink-0" />
              {realChannel
                ? "This is a real WhatsApp conversation. It is read-only here; officers reply from the application."
                : sessionStatus === "loading"
                  ? "Loading your permissions…"
                  : "Your role is read-only, so you can follow conversations but not send test messages."}
            </p>
          ) : (
            <div className="space-y-2 border-t p-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick replies">
                {QUICK.map((q) => (
                  <Button key={q} type="button" variant="outline" size="sm" disabled={busy} onClick={() => send(q)} className="h-7 rounded-full px-2.5 text-xs">
                    {q}
                  </Button>
                ))}
              </div>
              {error && <ErrorAlert title="Message not sent">{error}</ErrorAlert>}
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(text, file);
                }}
              >
                <input ref={fileRef} id="wa-file" type="file" accept={STATEMENT_ACCEPT} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <label
                  htmlFor="wa-file"
                  className={cn(
                    "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-accent",
                    file ? "text-primary" : "text-muted-foreground",
                  )}
                  title={file ? file.name : "Attach a statement (PDF, Excel, Word or CSV)"}
                >
                  <Paperclip aria-hidden className="size-4" />
                  <span className="sr-only">{file ? `Attached ${file.name}` : "Attach a statement"}</span>
                </label>
                <label htmlFor="wa-text" className="sr-only">
                  Message
                </label>
                <Input
                  id="wa-text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={file ? `Send ${file.name}` : "Type a message"}
                  maxLength={1000}
                  autoComplete="off"
                />
                <Button type="submit" size="icon" aria-label="Send" disabled={busy || (!text.trim() && !file)}>
                  {busy ? <Spinner /> : <Send aria-hidden />}
                </Button>
              </form>
            </div>
          )}
        </Card>

        <SetupChecklist />
      </div>
    </>
  );
}
