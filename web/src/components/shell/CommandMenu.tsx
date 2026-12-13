"use client";

import { Building2, FileText, LogOut, Monitor, Moon, Search, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { api } from "@/lib/api";
import { STATUS_META } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

import { ACCOUNT_NAV, ADMIN_NAV, visible, WORKSPACE_NAV } from "./nav";

/** Cmd/Ctrl+K palette: jump to any page, open an application or a merchant, switch theme, sign out. */
export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { user, signOut } = useSession();
  const { setTheme } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Load the searchable records the first time the palette opens, then keep them.
  const [wanted, setWanted] = useState(false);
  const apps = useApi(wanted ? "cmd-apps" : null, () => api.applications());
  const merchants = useApi(wanted ? "cmd-merchants" : null, () => api.merchants());

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setWanted(true);
  };

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const role = user?.role;
  const pages = [...visible(WORKSPACE_NAV, role), ...visible(ADMIN_NAV, role), ...ACCOUNT_NAV];
  const loading = wanted && (apps.loading || merchants.loading) && !(apps.data && merchants.data);

  return (
    <>
      <Button
        variant="outline"
        onClick={() => onOpenChange(true)}
        className="h-8 w-full justify-start gap-2 bg-muted/40 px-2.5 text-sm font-normal text-muted-foreground shadow-none sm:w-64"
        aria-label="Search and jump (Ctrl K)"
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search aria-hidden />
        <span className="hidden truncate sm:inline">Search applications, merchants…</span>
        <span className="truncate sm:hidden">Search</span>
        <kbd className="pointer-events-none ml-auto hidden h-5 items-center gap-1 rounded border bg-background px-1.5 font-mono text-[10px] font-medium text-muted-foreground select-none sm:inline-flex">
          <span className="text-xs">⌘</span>K
        </kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={onOpenChange} title="Search and jump" description="Go to a page, an application or a merchant.">
        <CommandInput placeholder="Type a page, merchant or reference…" />
        <CommandList>
          <CommandEmpty>{loading ? "Loading…" : "No matches."}</CommandEmpty>
          <CommandGroup heading="Pages">
            {pages.map(({ href, label, icon: Icon }) => (
              <CommandItem key={href} value={`page ${label}`} onSelect={() => go(href)}>
                <Icon /> {label}
              </CommandItem>
            ))}
          </CommandGroup>
          {apps.data && apps.data.length > 0 && (
            <CommandGroup heading="Applications">
              {apps.data.slice(0, 50).map((a) => (
                <CommandItem key={a.id} value={`app ${a.reference} ${a.merchant_name} ${a.id}`} onSelect={() => go(`/applications/${a.id}`)}>
                  <FileText />
                  <span className="truncate">{a.merchant_name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{a.reference}</span>
                  <CommandShortcut className="tracking-normal">{STATUS_META[a.status]?.label ?? a.status}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {merchants.data && merchants.data.length > 0 && (
            <CommandGroup heading="Merchants">
              {merchants.data.slice(0, 50).map((m) => (
                <CommandItem key={m.id} value={`merchant ${m.name} ${m.sector ?? ""} ${m.location ?? ""} ${m.id}`} onSelect={() => go(`/merchants/${m.id}`)}>
                  <Building2 />
                  <span className="truncate">{m.name}</span>
                  {m.location && <span className="truncate text-xs text-muted-foreground">{m.location}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandSeparator />
          <CommandGroup heading="Preferences">
            <CommandItem value="theme light" onSelect={() => run(() => setTheme("light"))}>
              <Sun /> Light theme
            </CommandItem>
            <CommandItem value="theme dark" onSelect={() => run(() => setTheme("dark"))}>
              <Moon /> Dark theme
            </CommandItem>
            <CommandItem value="theme system" onSelect={() => run(() => setTheme("system"))}>
              <Monitor /> System theme
            </CommandItem>
            <CommandItem value="sign out log out" onSelect={() => run(() => void signOut())}>
              <LogOut /> Sign out
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
