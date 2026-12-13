"use client";

import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";

import { ErrorAlert } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { SessionProvider, useSession } from "@/lib/session";

import { AppSidebar } from "./AppSidebar";
import { MobileTabBar } from "./MobileTabBar";
import { SiteHeader } from "./SiteHeader";

function SessionBanner() {
  const { status, error, reload } = useSession();
  if (status !== "error") return null;
  return (
    <div className="mb-6">
      <ErrorAlert
        title="Could not confirm your session"
        action={
          <Button size="sm" variant="outline" onClick={() => void reload()}>
            <RotateCw /> Try again
          </Button>
        }
      >
        {error}
      </ErrorAlert>
    </div>
  );
}

export function ConsoleShell({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <SidebarProvider>
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to content
        </a>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <SiteHeader />
          <div id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] outline-none sm:px-6 md:pt-6 md:pb-8 lg:px-8 lg:py-8">
            <SessionBanner />
            {children}
          </div>
          <MobileTabBar />
        </SidebarInset>
      </SidebarProvider>
    </SessionProvider>
  );
}
