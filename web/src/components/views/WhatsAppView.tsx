"use client";

import { BadgeCheck, Camera, ChevronLeft, Circle, CircleCheck, Eye, FileText, Info, Lock, Mic, Phone as PhoneIcon, Plus, RotateCcw, SendHorizontal, Video, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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
import { PhoneFrame } from "../PhoneFrame";
import { ErrorAlert, PageHeader, Panel, Spinner, ToneBadge } from "../shared";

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

  const tint = "text-[#008069] dark:text-[#25d366]";
  const iconButton = cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#008069]/40 active:bg-black/5 dark:active:bg-white/10", tint);

  return (
    <>
      <div className="hidden md:block">
        <PageHeader
          title="WhatsApp assistant"
          description="Merchants check their score, offer, status and repayments, send a statement or ask for a call-back. Try it here exactly as a merchant would on their phone."
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[260px_minmax(0,1fr)_320px]">
        <div className="hidden md:block">
          <Panel id="chats" title="Conversations" bodyClassName="flex flex-col p-0" className="xl:max-h-[720px]">
            {list}
          </Panel>
        </div>

        <section aria-labelledby="chat-h" className="min-w-0">
          {/* Controls for the officer sit beside the phone, not inside it, so the phone shows only what a merchant sees. */}
          <div className="mb-4 hidden flex-wrap items-center justify-between gap-2 md:flex">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="text-muted-foreground">Merchant</span>
              <span className="truncate font-mono text-xs">{phone}</span>
              <ToneBadge tone={realChannel ? "positive" : "info"}>{realChannel ? channel : "simulator"}</ToneBadge>
            </div>
            <div className="flex items-center gap-2">
              {linked && (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/applications/${linked}`}>
                    <FileText aria-hidden /> View application
                  </Link>
                </Button>
              )}
              {!readOnly && (
                <Button size="sm" variant="outline" onClick={reset}>
                  <RotateCcw aria-hidden /> Reset
                </Button>
              )}
            </div>
          </div>

          <div className="-mx-4 -mt-5 -mb-[1.875rem] md:m-0 md:flex md:justify-center md:rounded-2xl md:border md:bg-[radial-gradient(circle_at_50%_0%,color-mix(in_oklch,var(--primary)_12%,transparent),transparent_60%)] md:px-4 md:py-8">
            <PhoneFrame statusClassName="bg-[#f6f6f6] text-black dark:bg-[#0b141a] dark:text-white">
              {/* WhatsApp on iOS: light bar, back chevron, avatar, name with the business tick, call buttons. */}
              <div className="flex shrink-0 items-center gap-1 border-b border-black/10 bg-[#f6f6f6]/95 px-1.5 py-1.5 backdrop-blur dark:border-white/10 dark:bg-[#0b141a]/95">
                <button type="button" onClick={() => setListOpen(true)} className={cn(iconButton, "w-8")} aria-label="All conversations">
                  <ChevronLeft aria-hidden className="size-7 stroke-[2.25]" />
                </button>
                <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#008069] text-[13px] font-semibold text-white">
                  CC
                </span>
                <div className="ml-1.5 min-w-0 flex-1 leading-tight">
                  <h2 id="chat-h" className="flex items-center gap-1 truncate text-[15.5px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                    <span className="truncate">Cashflow Credit</span>
                    <BadgeCheck aria-label="Verified business" className="size-4 shrink-0 fill-[#25d366] text-white dark:text-[#0b141a]" />
                  </h2>
                  <p className="truncate text-[12px] text-[#667781] dark:text-[#8696a0]">{busy ? "typing…" : "Business account"}</p>
                </div>
                <span aria-hidden className={cn("hidden md:contents")}>
                  <span className={iconButton}>
                    <Video className="size-[22px]" />
                  </span>
                  <span className={iconButton}>
                    <PhoneIcon className="size-[19px]" />
                  </span>
                </span>
                <span className="contents md:hidden">
                  {linked && (
                    <Link href={`/applications/${linked}`} className={iconButton} aria-label="View application">
                      <FileText aria-hidden className="size-5" />
                    </Link>
                  )}
                  {!readOnly && (
                    <button type="button" onClick={reset} className={iconButton} aria-label="Reset conversation">
                      <RotateCcw aria-hidden className="size-5" />
                    </button>
                  )}
                  <button type="button" onClick={() => setInfoOpen(true)} className={iconButton} aria-label="Connection status">
                    <Info aria-hidden className="size-5" />
                  </button>
                </span>
              </div>

              <div
                ref={boxRef}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#efeae2] bg-[radial-gradient(rgba(0,0,0,0.045)_1px,transparent_1.2px)] [background-size:16px_16px] px-3 py-2 dark:bg-[#0b141a] dark:bg-[radial-gradient(rgba(255,255,255,0.035)_1px,transparent_1.2px)]"
                aria-live="polite"
              >
                {thread.loading && !thread.data ? (
                  <Skeleton className="mt-2 h-24 bg-black/5" />
                ) : thread.error ? (
                  <ErrorAlert title="Could not load the conversation">{thread.error.message}</ErrorAlert>
                ) : messages.length === 0 ? (
                  <div className="mx-auto mt-6 max-w-[260px] rounded-xl bg-[#fff5c4] px-3 py-2.5 text-center text-[12.5px] leading-snug text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#8696a0]">
                    <Lock aria-hidden className="mr-1 inline size-3 -translate-y-px" />
                    {canWork ? "Send “Hi” to see the welcome and consent message, then “DEMO” to link a sample merchant." : "No messages on this number yet."}
                  </div>
                ) : (
                  <Conversation messages={messages} variant="phone" />
                )}
              </div>

              {readOnly ? (
                <p className="flex shrink-0 items-center gap-2 border-t border-black/10 bg-[#f6f6f6] px-4 py-3 text-[13px] text-[#667781] md:pb-7 dark:border-white/10 dark:bg-[#0b141a] dark:text-[#8696a0]">
                  <Eye aria-hidden className="size-4 shrink-0" />
                  {realChannel
                    ? "A real WhatsApp conversation. Read-only here; officers reply from the application."
                    : sessionStatus === "loading"
                      ? "Loading your permissions…"
                      : "Your role is read-only, so you can follow conversations but not send test messages."}
                </p>
              ) : (
                <div className="shrink-0 space-y-2 border-t border-black/10 bg-[#f6f6f6] pt-2 pb-2 md:pb-6 dark:border-white/10 dark:bg-[#0b141a]">
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-3" role="group" aria-label="Quick replies">
                    {QUICK.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={busy}
                        onClick={() => send(q)}
                        className="h-7 shrink-0 rounded-full border border-black/10 bg-white px-3 text-[13px] font-medium text-[#111b21] outline-none active:bg-black/5 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#008069]/40 dark:border-white/10 dark:bg-[#202c33] dark:text-[#e9edef]"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                  {error && (
                    <div className="px-3">
                      <ErrorAlert title="Message not sent">{error}</ErrorAlert>
                    </div>
                  )}
                  {file && (
                    <div className="mx-3 flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs text-[#111b21] shadow-sm dark:bg-[#202c33] dark:text-[#e9edef]">
                      <FileText aria-hidden className="size-5 shrink-0 text-[#e5484d]" />
                      <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setFile(null);
                          if (fileRef.current) fileRef.current.value = "";
                        }}
                        className="rounded-full p-1 text-[#667781] hover:bg-black/5"
                        aria-label="Remove attachment"
                      >
                        <X aria-hidden className="size-3.5" />
                      </button>
                    </div>
                  )}
                  <form
                    className="flex items-center gap-1 px-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send(text, file);
                    }}
                  >
                    <input ref={fileRef} id="wa-file" type="file" accept={STATEMENT_ACCEPT} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                    <label htmlFor="wa-file" className={cn(iconButton, "cursor-pointer")} title="Attach a statement (PDF, Excel, Word or CSV)">
                      <Plus aria-hidden className="size-6 stroke-[2]" />
                      <span className="sr-only">{file ? `Attached ${file.name}` : "Attach a statement"}</span>
                    </label>
                    <label htmlFor="wa-text" className="sr-only">
                      Message
                    </label>
                    <input
                      id="wa-text"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder={file ? "Add a caption" : "Message"}
                      maxLength={1000}
                      autoComplete="off"
                      enterKeyHint="send"
                      className="h-9 min-w-0 flex-1 rounded-full border border-black/10 bg-white px-3.5 text-[15px] text-[#111b21] outline-none placeholder:text-[#8696a0] focus-visible:ring-2 focus-visible:ring-[#008069]/30 dark:border-white/10 dark:bg-[#202c33] dark:text-[#e9edef]"
                    />
                    {text.trim() || file ? (
                      <button
                        type="submit"
                        aria-label="Send"
                        disabled={busy}
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white outline-none active:scale-95 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#008069]/40"
                      >
                        {busy ? <Spinner /> : <SendHorizontal aria-hidden className="size-[18px]" />}
                      </button>
                    ) : (
                      <span aria-hidden className="contents">
                        <span className={iconButton}>
                          <Camera className="size-[22px]" />
                        </span>
                        <span className={iconButton}>
                          <Mic className="size-[22px]" />
                        </span>
                      </span>
                    )}
                  </form>
                </div>
              )}
            </PhoneFrame>
          </div>
        </section>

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
