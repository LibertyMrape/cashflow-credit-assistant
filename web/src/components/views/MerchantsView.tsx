"use client";

import { ChevronRight, MessageCircle, RotateCw, Search, Store } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { dateTime, money, relative } from "@/lib/format";
import type { MerchantSummary } from "@/lib/types";

import { BandBadge, EmptyState, ErrorAlert, PageHeader, StatusBadge } from "../shared";

const DEBOUNCE_MS = 250;

export function MerchantsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const initial = params.get("q") ?? "";

  const [input, setInput] = useState(initial);
  const [query, setQuery] = useState(initial.trim());
  const [result, setResult] = useState<{ q: string; rows: MerchantSummary[] } | null>(null);
  const [error, setError] = useState<{ q: string; error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lastUrlQuery = useRef(initial.trim());

  // Debounce typing, and keep ?q in the address so a search can be shared or reloaded.
  useEffect(() => {
    const t = setTimeout(() => {
      const q = input.trim();
      setQuery(q);
      if (q === lastUrlQuery.current) return;
      lastUrlQuery.current = q;
      const qs = q ? `?q=${encodeURIComponent(q)}` : "";
      router.replace(`${pathname}${qs}`, { scroll: false });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [input, pathname, router]);

  useEffect(() => {
    let live = true;
    api.merchants(query || undefined).then(
      (rows) => {
        if (!live) return;
        setResult({ q: query, rows });
        setError(null);
      },
      (e) => live && setError({ q: query, error: e instanceof Error ? e : new Error(String(e)) }),
    );
    return () => {
      live = false;
    };
  }, [query, attempt]);

  const failed = error?.q === query ? error.error : null;
  const loading = !failed && result?.q !== query;
  const rows = result?.rows ?? [];

  return (
    <>
      <PageHeader title="Merchants" description="Every business that has applied, with their latest score and what has been lent so far." />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-col gap-3 border-b px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative sm:w-80">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Search name, phone, sector or location"
              aria-label="Search merchants"
              className="h-8 pl-8"
            />
          </div>
          <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
            {loading ? "Searching…" : failed ? "" : `${rows.length} merchant${rows.length === 1 ? "" : "s"}`}
          </p>
        </div>

        {failed ? (
          <div className="p-5">
            <ErrorAlert
              title="Could not load merchants"
              action={
                <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
                  <RotateCw />
                  Try again
                </Button>
              }
            >
              {failed.message}
            </ErrorAlert>
          </div>
        ) : loading && !result ? (
          <div className="space-y-2 p-5" aria-busy="true" aria-label="Loading merchants">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Store />} title={query ? `No merchants match “${query}”` : "No merchants yet"}>
            {query ? "Check the spelling, or search by phone number instead." : "Merchants appear here after their first assessment."}
          </EmptyState>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : undefined} aria-busy={loading || undefined}>
            <ul className="divide-y md:hidden">
              {rows.map((m) => (
                <li key={m.id}>
                  <Link
                    href={`/merchants/${encodeURIComponent(m.id)}`}
                    className="flex items-center gap-3 px-4 py-3.5 outline-none active:bg-muted/70 focus-visible:bg-muted/50"
                  >
                    <BandBadge band={m.latest_band} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[15px] font-medium">{m.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{relative(m.last_activity_at)}</span>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="truncate">{m.location ?? m.sector ?? "Location not recorded"}</span>
                          {m.whatsapp_consent && <MessageCircle aria-label="WhatsApp consent given" className="size-3 shrink-0 text-positive" />}
                          <span aria-hidden>·</span>
                          <span className="shrink-0 tabular-nums">
                            {m.applications} app{m.applications === 1 ? "" : "s"}
                          </span>
                        </span>
                        <StatusBadge status={m.latest_status} />
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/60" />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <Table className="min-w-[880px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-5 text-xs text-muted-foreground">Merchant</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Location</TableHead>
                    <TableHead className="text-right text-xs text-muted-foreground">Applications</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Latest</TableHead>
                    <TableHead className="text-right text-xs text-muted-foreground">Score</TableHead>
                    <TableHead className="text-right text-xs text-muted-foreground">Approved</TableHead>
                    <TableHead className="text-right text-xs text-muted-foreground">Disbursed</TableHead>
                    <TableHead className="pr-5 text-xs text-muted-foreground">Last activity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((m) => (
                    <TableRow key={m.id} className="relative">
                      <TableCell className="pl-5">
                        <Link
                          href={`/merchants/${encodeURIComponent(m.id)}`}
                          className="font-medium outline-none after:absolute after:inset-0 hover:underline focus-visible:underline"
                        >
                          {m.name}
                        </Link>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="truncate">{m.sector ?? "Sector not recorded"}</span>
                          {m.whatsapp_consent && (
                            <span className="inline-flex items-center gap-1 text-positive" title="Consented to WhatsApp updates">
                              <MessageCircle aria-hidden className="size-3" />
                              <span className="sr-only">WhatsApp consent given</span>
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{m.location ?? <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{m.applications}</TableCell>
                      <TableCell>
                        <StatusBadge status={m.latest_status} />
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="inline-flex items-center justify-end gap-2">
                          <span className="tabular-nums">{m.latest_score ?? "—"}</span>
                          <BandBadge band={m.latest_band} />
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{m.total_approved ? money(m.total_approved, m.currency) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{m.total_disbursed ? money(m.total_disbursed, m.currency) : "—"}</TableCell>
                      <TableCell className="pr-5 text-sm text-muted-foreground tabular-nums" title={dateTime(m.last_activity_at)}>
                        {relative(m.last_activity_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
