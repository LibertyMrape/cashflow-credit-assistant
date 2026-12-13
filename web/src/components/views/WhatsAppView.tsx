"use client";

import { ChevronLeft, Circle, CircleCheck, Eye, FileText, Info, Paperclip, RotateCcw, Send, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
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

function SetupChecklist({ className }: { className?: string }) {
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
      className={className}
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
  const boxRef = useRef<HTMLDivElement>(null);
  const [listOpen, setListOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const messages = [...(thread.data?.messages ?? []), ...(pending ? [pending] : [])];
  const channel = thread.data?.session?.channel;
  const realChannel = Boolean(channel && channel !== "simulator");
  const readOnly = realChannel || !canWork;

  useEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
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
  const open = (p: string) => {
    setPhone(p);
    setDraftPhone(p);
    setListOpen(false);
  };

  const list = (
    <>
      <form
        className="flex gap-2 border-b p-3"
        onSubmit={(e) => {
          e.preventDefault();
          open(draftPhone.trim() || TEST_PHONE);
        }}
      >
        <label htmlFor="wa-phone" className="sr-only">
          Phone number
        </label>
        <Input id="wa-phone" value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} inputMode="tel" className="h-9 font-mono text-xs md:h-8" />
        <Button size="sm" type="submit" variant="outline" className="h-9 md:h-8">
          Open
        </Button>
      </form>
      <div className="min-h-0 flex-1 overflow-auto xl:max-h-[620px]">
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
                    onClick={() => open(s.phone)}
                    aria-current={s.phone === phone ? "true" : undefined}
                    className={cn(
                      "block w-full px-4 py-3.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50 active:bg-muted/70 md:py-3",
                      s.phone === phone && "bg-brand-soft hover:bg-brand-soft",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[13px] md:text-xs">{s.phone}</span>
                      <span className="text-[11px] text-muted-foreground md:text-[10px]">{relative(s.updated_at)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[13px] text-muted-foreground md:text-xs">{s.last_message ?? "—"}</span>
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
    </>
  );

  const headerButton = "inline-flex items-center justify-center gap-1 rounded-full bg-white/15 text-xs font-medium whitespace-nowrap outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/60 active:bg-white/30";

  return (
    <>
      <div className="hidden md:block">
        <PageHeader
          title="WhatsApp assistant"
          description="Merchants check their score, offer, status and repayments, send a statement or ask for a call-back. Try it here exactly as a merchant would."
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[260px_minmax(0,1fr)_320px]">
        <div className="hidden md:block">
          <Panel id="chats" title="Conversations" bodyClassName="flex flex-col p-0" className="xl:max-h-[720px]">
            {list}
          </Panel>
        </div>

        {/* On a phone the chat is the whole screen, between the top bar and the tab bar, like WhatsApp itself. */}
        <Card
          className={cn(
            "flex min-w-0 flex-col gap-0 overflow-hidden py-0",
            "-mx-4 -mt-5 -mb-[1.875rem] h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-7.125rem)] rounded-none border-0 shadow-none",
            "md:mx-0 md:mt-0 md:mb-0 md:h-auto md:rounded-xl md:border md:shadow-sm",
          )}
          role="region"
          aria-labelledby="chat-h"
        >
          <div className="flex items-center gap-2 bg-[#075e54] px-2 py-2.5 text-white md:gap-3 md:px-4 md:py-3 dark:bg-[#1f2c34]">
            <button type="button" onClick={() => setListOpen(true)} className={cn(headerButton, "size-9 shrink-0 bg-transparent md:hidden")} aria-label="All conversations">
              <ChevronLeft aria-hidden className="size-6" />
            </button>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-semibold md:hidden">
              CC
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="chat-h" className="truncate text-[15px] font-semibold md:text-sm">
                Cashflow Credit assistant
              </h2>
              <p className="truncate text-xs opacity-80">
                {phone} · {realChannel ? channel : "simulator"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
              {linked && (
                <Link href={`/applications/${linked}`} className={cn(headerButton, "h-8 px-3 md:h-auto md:rounded-md md:px-2 md:py-1")} aria-label="View application">
                  <FileText aria-hidden className="size-3.5 md:hidden" />
                  <span className="hidden md:inline">View application</span>
                </Link>
              )}
              {!readOnly && (
                <button type="button" onClick={reset} className={cn(headerButton, "size-8 md:size-auto md:rounded-md md:px-2 md:py-1")} aria-label="Reset conversation">
                  <RotateCcw aria-hidden className="size-3.5 md:size-3" />
                  <span className="hidden md:inline">Reset</span>
                </button>
              )}
              <button type="button" onClick={() => setInfoOpen(true)} className={cn(headerButton, "size-8 md:hidden")} aria-label="Connection status">
                <Info aria-hidden className="size-4" />
              </button>
            </div>
          </div>

          <div
            ref={boxRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#efeae2] px-3 py-4 md:h-[460px] md:flex-none md:p-4 dark:bg-[#0b141a]"
            aria-live="polite"
          >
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
            <div className="space-y-2 border-t bg-background pt-2 pb-2 md:p-3">
              <div
                className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 md:flex-wrap md:overflow-visible md:px-0"
                role="group"
                aria-label="Quick replies"
              >
                {QUICK.map((q) => (
                  <Button
                    key={q}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => send(q)}
                    className="h-8 shrink-0 rounded-full px-3 text-[13px] md:h-7 md:px-2.5 md:text-xs"
                  >
                    {q}
                  </Button>
                ))}
              </div>
              {error && (
                <div className="px-3 md:px-0">
                  <ErrorAlert title="Message not sent">{error}</ErrorAlert>
                </div>
              )}
              {file && (
                <div className="mx-3 flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-xs md:mx-0">
                  <FileText aria-hidden className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      if (fileRef.current) fileRef.current.value = "";
                    }}
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Remove attachment"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </div>
              )}
              <form
                className="flex items-center gap-1.5 px-2 md:gap-2 md:px-0"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(text, file);
                }}
              >
                <input ref={fileRef} id="wa-file" type="file" accept={STATEMENT_ACCEPT} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <label
                  htmlFor="wa-file"
                  className={cn(
                    "inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-accent md:size-9 md:rounded-md",
                    file ? "text-primary" : "text-muted-foreground",
                  )}
                  title={file ? file.name : "Attach a statement (PDF, Excel, Word or CSV)"}
                >
                  <Paperclip aria-hidden className="size-5 md:size-4" />
                  <span className="sr-only">{file ? `Attached ${file.name}` : "Attach a statement"}</span>
                </label>
                <label htmlFor="wa-text" className="sr-only">
                  Message
                </label>
                <Input
                  id="wa-text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={file ? "Add a note, or just send" : "Message"}
                  maxLength={1000}
                  autoComplete="off"
                  enterKeyHint="send"
                  className="h-10 rounded-full bg-muted/60 px-4 md:h-9 md:rounded-md md:bg-transparent md:px-3"
                />
                <Button type="submit" size="icon" aria-label="Send" disabled={busy || (!text.trim() && !file)} className="size-10 shrink-0 rounded-full md:size-9 md:rounded-md">
                  {busy ? <Spinner /> : <Send aria-hidden />}
                </Button>
              </form>
            </div>
          )}
        </Card>

        <div className="hidden md:block">
          <SetupChecklist />
        </div>
      </div>

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent side="left" className="flex w-[88%] flex-col gap-0 p-0 pt-[env(safe-area-inset-top)] sm:max-w-sm">
          <SheetHeader className="border-b">
            <SheetTitle>Conversations</SheetTitle>
            <SheetDescription>Open a merchant chat, or type any test number.</SheetDescription>
          </SheetHeader>
          {list}
        </SheetContent>
      </Sheet>

      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)]">
          <SheetHeader className="sr-only">
            <SheetTitle>Connection status</SheetTitle>
            <SheetDescription>How this assistant connects to WhatsApp.</SheetDescription>
          </SheetHeader>
          <SetupChecklist className="rounded-none border-0 shadow-none" />
        </SheetContent>
      </Sheet>
    </>
  );
}
