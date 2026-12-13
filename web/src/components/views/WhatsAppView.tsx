"use client";

import { CheckCircle2, Circle, Paperclip, RotateCcw, Send } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import { cn, relative } from "@/lib/format";
import type { WaMessage } from "@/lib/types";
import { useApi } from "@/lib/useApi";

import { Conversation } from "../Conversation";
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Input, PageHeader, Skeleton } from "../ui";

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
    [
      "Decision template",
      Boolean(s?.decision_template),
      "Optional. An approved template lets decisions reach merchants who last wrote more than 24 hours ago.",
    ],
    ["Dedicated business number", s?.active_provider === "meta" && Boolean(meta?.configured), "Later, a spare SIM that is not used on WhatsApp today."],
  ];
  return (
    <Card aria-labelledby="setup-h">
      <CardHeader
        id="setup-h"
        title="Connection"
        actions={s && <Badge tone={s.active_provider === "simulator" ? "info" : "positive"}>Active: {s.active_provider}</Badge>}
      />
      <CardBody>
        {status.error ? (
          <Alert tone="danger">{status.error.message}</Alert>
        ) : !s ? (
          <Skeleton className="h-48" />
        ) : (
          <ol className="space-y-4">
            {steps.map(([title, done, hint]) => (
              <li key={title} className="flex gap-3">
                {done ? <CheckCircle2 aria-label="Done" className="mt-0.5 h-4 w-4 shrink-0 text-positive" /> : <Circle aria-label="Not set up" className="mt-0.5 h-4 w-4 shrink-0 text-muted" />}
                <span>
                  <span className="block text-sm font-medium text-fg">{title}</span>
                  <span className="block text-xs text-muted">{hint}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-5 border-t border-line pt-4 text-xs text-muted">
          Messages from merchants are verified with the provider&apos;s signature before the bot reads them. Merchants must reply YES before any
          data is used, and STOP opts them out at any time.
        </p>
      </CardBody>
    </Card>
  );
}

export function WhatsAppView() {
  const params = useSearchParams();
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
  const readOnly = Boolean(channel && channel !== "simulator");

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const send = async (body: string, attachment: File | null = null) => {
    if (!body.trim() && !attachment) return;
    setBusy(true);
    setError(null);
    setPending({ id: -1, phone, direction: "in", body: body || "", media_name: attachment?.name ?? null, channel: "simulator", status: "sending", created_at: new Date().toISOString() });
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
    } catch {
      /* nothing to reset */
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

      <div className="grid gap-6 xl:grid-cols-[260px_1fr_320px]">
        <Card aria-labelledby="chats-h" className="xl:max-h-[720px] xl:overflow-auto">
          <CardHeader id="chats-h" title="Conversations" />
          <form
            className="flex gap-2 border-b border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              setPhone(draftPhone.trim() || TEST_PHONE);
            }}
          >
            <label htmlFor="wa-phone" className="sr-only">
              Test phone number
            </label>
            <Input id="wa-phone" value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} className="h-8 text-xs" />
            <Button size="sm" type="submit">
              Open
            </Button>
          </form>
          {sessions.data ? (
            sessions.data.length === 0 ? (
              <p className="p-4 text-sm text-muted">No conversations yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {sessions.data.map((s) => (
                  <li key={s.phone}>
                    <button
                      type="button"
                      onClick={() => {
                        setPhone(s.phone);
                        setDraftPhone(s.phone);
                      }}
                      aria-current={s.phone === phone ? "true" : undefined}
                      className={cn("block w-full px-4 py-3 text-left hover:bg-surface-2", s.phone === phone && "bg-accent-soft")}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-fg">{s.phone}</span>
                        <span className="text-[10px] text-muted">{relative(s.updated_at)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted">{s.last_message ?? "—"}</span>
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
        </Card>

        <Card aria-labelledby="chat-h" className="flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line bg-[#075e54] px-4 py-3 text-white dark:bg-[#1f2c34]">
            <div>
              <h2 id="chat-h" className="text-sm font-semibold">
                Cashflow Credit assistant
              </h2>
              <p className="text-xs opacity-80">
                {phone} · {channel && channel !== "simulator" ? channel : "simulator"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {linked && (
                <Link href={`/applications/${linked}`} className="whitespace-nowrap rounded-md bg-white/15 px-2 py-1 text-xs font-medium hover:bg-white/25">
                  View application
                </Link>
              )}
              {!readOnly && (
                <button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-1 text-xs hover:bg-white/25">
                  <RotateCcw aria-hidden className="h-3 w-3" /> Reset
                </button>
              )}
            </div>
          </div>

          <div className="h-[460px] overflow-y-auto bg-[#efeae2] p-4 dark:bg-[#0b141a]" aria-live="polite">
            {thread.loading && !thread.data ? (
              <Skeleton className="h-full" />
            ) : messages.length === 0 ? (
              <EmptyState title="Start the conversation">Send “Hi” to see the welcome and consent message, then “DEMO” to link a sample merchant.</EmptyState>
            ) : (
              <Conversation messages={messages} />
            )}
            <div ref={endRef} />
          </div>

          {readOnly ? (
            <p className="border-t border-line p-4 text-sm text-muted">
              This is a real WhatsApp conversation. It is read-only here; officers reply from the application.
            </p>
          ) : (
            <div className="space-y-2 border-t border-line p-3">
              <div className="flex flex-wrap gap-1.5" aria-label="Quick replies">
                {QUICK.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={busy}
                    onClick={() => send(q)}
                    className="rounded-full border border-line px-2.5 py-1 text-xs text-fg-2 hover:bg-surface-2 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
              {error && <Alert tone="danger">{error}</Alert>}
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(text, file);
                }}
              >
                <input
                  ref={fileRef}
                  id="wa-file"
                  type="file"
                  accept=".csv,.json,.txt"
                  className="sr-only"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <label
                  htmlFor="wa-file"
                  className={cn("inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg hover:bg-surface-2", file ? "text-accent" : "text-muted")}
                  title={file ? file.name : "Attach a statement"}
                >
                  <Paperclip aria-hidden className="h-4 w-4" />
                  <span className="sr-only">{file ? `Attached ${file.name}` : "Attach a statement"}</span>
                </label>
                <label htmlFor="wa-text" className="sr-only">
                  Message
                </label>
                <Input id="wa-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={file ? `Send ${file.name}` : "Type a message"} maxLength={1000} autoComplete="off" />
                <Button type="submit" variant="primary" loading={busy} aria-label="Send" disabled={!text.trim() && !file}>
                  {!busy && <Send aria-hidden className="h-4 w-4" />}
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
