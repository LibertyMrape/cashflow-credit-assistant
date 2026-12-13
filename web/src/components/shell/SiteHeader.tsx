"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, Suspense } from "react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

import { CommandMenu } from "./CommandMenu";
import { NotificationsBell } from "./NotificationsBell";
import { useCrumbLabel } from "./crumb";
import { sectionFor } from "./nav";

function Crumbs() {
  const pathname = usePathname();
  const detail = useCrumbLabel();
  const { section, item } = sectionFor(pathname);
  const isDetail = item !== null && pathname !== item.href;

  const trail: { label: string; href?: string }[] = [{ label: section }];
  if (item) trail.push({ label: item.label, href: isDetail ? item.href : undefined });
  if (isDetail) trail.push({ label: detail ?? "Loading…" });
  if (!item) trail.push({ label: "Not found" });

  return (
    <Breadcrumb>
      <BreadcrumbList className="flex-nowrap">
        {trail.map((c, i) => {
          const last = i === trail.length - 1;
          return (
            <Fragment key={`${c.label}-${i}`}>
              {i > 0 && <BreadcrumbSeparator className={i === 1 ? "hidden md:block" : undefined} />}
              <BreadcrumbItem className={i === 0 ? "hidden md:inline-flex" : "min-w-0"}>
                {last ? (
                  <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>
                ) : c.href ? (
                  <BreadcrumbLink asChild>
                    <Link href={c.href}>{c.label}</Link>
                  </BreadcrumbLink>
                ) : (
                  <span>{c.label}</span>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 flex shrink-0 items-center gap-2 border-b bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 md:rounded-t-xl md:bg-background/95 print:hidden">
      <div className="flex h-14 w-full items-center gap-2 px-4 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
        <div className="min-w-0 flex-1">
          <Suspense fallback={<span className="text-sm text-muted-foreground">Cashflow Credit</span>}>
            <Crumbs />
          </Suspense>
        </div>
        <div className="w-28 shrink-0 sm:w-auto">
          <CommandMenu />
        </div>
        <NotificationsBell />
      </div>
    </header>
  );
}
