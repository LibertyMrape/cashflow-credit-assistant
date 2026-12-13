"use client";

import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { actionStyle, NOTIFY_ACTIONS } from "@/lib/activity";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";

import { AUDIT_LABEL } from "../AuditTimeline";

const SEEN_KEY = "cca:notifications-seen";
const POLL_MS = 30_000;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
const readSeen = () => window.localStorage.getItem(SEEN_KEY) ?? "";
const serverSeen = () => null;

function markSeen(at: string) {
  window.localStorage.setItem(SEEN_KEY, at);
  for (const l of listeners) l();
}

/** Header bell: what colleagues and merchants did recently, with an unread count kept per browser. */
export function NotificationsBell() {
  const { user, isAdmin } = useSession();
  const feed = useApi(user ? "notifications" : null, () => api.activity({ limit: 30 }));
  const seen = useSyncExternalStore(subscribe, readSeen, serverSeen);

  const { reload } = feed;
  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [signedIn, reload]);

  const items = useMemo(
    () => (feed.data ?? []).filter((e) => NOTIFY_ACTIONS.has(e.action) && e.actor !== user?.name).slice(0, 12),
    [feed.data, user?.name],
  );
  const unread = seen === null ? 0 : items.filter((e) => e.at > seen).length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8 shrink-0" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell aria-hidden />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-background"
            >
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between px-3 py-2.5">
          <DropdownMenuLabel className="p-0 text-sm">Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => items[0] && markSeen(items[0].at)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <CheckCheck aria-hidden className="size-3.5" /> Mark all read
            </button>
          )}
        </div>
        <DropdownMenuSeparator className="m-0" />
        {feed.error ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Could not load notifications.</p>
        ) : !feed.data ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Loading…</p>
        ) : items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">You are all caught up.</p>
        ) : (
          <div className="max-h-[min(24rem,60dvh)] overflow-y-auto py-1">
            {items.map((e) => {
              const { icon: Icon, className } = actionStyle(e.action);
              const isNew = seen !== null && e.at > seen;
              return (
                <DropdownMenuItem key={e.id} asChild className="items-start gap-3 rounded-none px-3 py-2.5">
                  <Link href={e.application_id ? `/applications/${e.application_id}` : "/applications"} onClick={() => isNew && markSeen(items[0].at)}>
                    <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full", className)}>
                      <Icon aria-hidden className="size-3.5 text-current" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm", isNew && "font-medium")}>{AUDIT_LABEL[e.action] ?? e.action.replace(/_/g, " ")}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {e.merchant_name ?? e.reference ?? "Application"} · {e.actor}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">{relative(e.at)}</span>
                    </span>
                    {isNew && <span aria-label="Unread" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </div>
        )}
        <DropdownMenuSeparator className="m-0" />
        <DropdownMenuItem asChild className="justify-center rounded-none py-2.5 text-xs font-medium">
          <Link href={isAdmin ? "/activity" : "/applications"}>{isAdmin ? "View activity log" : "View applications"}</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
