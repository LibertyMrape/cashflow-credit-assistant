"use client";

import { Menu, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

import { useSidebar } from "@/components/ui/sidebar";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

import { isActive, WORKSPACE_NAV } from "./nav";

const TABS = ["/", "/applications", "/whatsapp", "/merchants"] as const;
const SHORT: Record<string, string> = { "/": "Home", "/applications": "Applications", "/whatsapp": "WhatsApp", "/merchants": "Merchants" };

function Tabs({ pathname }: { pathname: string | null }) {
  const { canWork } = useSession();
  const { setOpenMobile } = useSidebar();
  const items = TABS.map((href) => WORKSPACE_NAV.find((n) => n.href === href)!).filter(Boolean);
  const left = items.slice(0, 2);
  const right = items.slice(2);

  const tab = (href: string, Icon: (typeof items)[number]["icon"]) => {
    const active = pathname !== null && isActive(pathname, href);
    return (
      <li key={href} className="flex-1">
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex h-full flex-col items-center justify-center gap-1 text-[10.5px] font-medium tracking-tight outline-none transition-colors focus-visible:text-foreground",
            active ? "text-primary" : "text-muted-foreground active:text-foreground",
          )}
        >
          <Icon aria-hidden className={cn("size-[22px]", active ? "stroke-[2.25]" : "stroke-[1.75]")} />
          {SHORT[href]}
        </Link>
      </li>
    );
  };

  return (
    <ul className="flex h-[58px] items-stretch px-1">
      {left.map((i) => tab(i.href, i.icon))}
      <li className="flex flex-1 items-center justify-center">
        {canWork ? (
          <Link
            href="/assess"
            aria-label="New assessment"
            className={cn(
              "flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/25 outline-none transition-transform active:scale-95 focus-visible:ring-[3px] focus-visible:ring-ring/50",
              pathname === "/assess" && "ring-[3px] ring-primary/25",
            )}
          >
            <Plus aria-hidden className="size-5 stroke-[2.5]" />
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => setOpenMobile(true)}
            className="flex h-full w-full flex-col items-center justify-center gap-1 text-[10.5px] font-medium text-muted-foreground outline-none"
          >
            <Menu aria-hidden className="size-[22px] stroke-[1.75]" />
            More
          </button>
        )}
      </li>
      {right.map((i) => tab(i.href, i.icon))}
    </ul>
  );
}

function ActiveTabs() {
  return <Tabs pathname={usePathname()} />;
}

/** Phone-only bottom navigation, the way native iOS apps do it. Sits above the home indicator. */
export function MobileTabBar() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden print:hidden"
    >
      <Suspense fallback={<Tabs pathname={null} />}>
        <ActiveTabs />
      </Suspense>
    </nav>
  );
}
