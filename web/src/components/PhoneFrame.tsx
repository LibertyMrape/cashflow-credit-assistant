"use client";

import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

function useClock() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }).replace(/^0/, ""));
    tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, []);
  return now ?? "9:41";
}

function StatusIcons() {
  return (
    <span aria-hidden className="flex items-center gap-[5px]">
      <svg viewBox="0 0 18 12" className="h-[11px] w-[17px] fill-current">
        <rect x="0" y="8" width="3" height="4" rx="0.8" />
        <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" />
        <rect x="10" y="3" width="3" height="9" rx="0.8" />
        <rect x="15" y="0" width="3" height="12" rx="0.8" />
      </svg>
      <svg viewBox="0 0 16 12" className="h-[11px] w-[15px] fill-current">
        <path d="M8 2.6c2.2 0 4.2.9 5.7 2.3l1.1-1.1A9.6 9.6 0 0 0 8 1 9.6 9.6 0 0 0 1.2 3.8l1.1 1.1A8 8 0 0 1 8 2.6Z" />
        <path d="M8 5.8c1.3 0 2.5.5 3.4 1.3l1.1-1.1A6.4 6.4 0 0 0 8 4.2c-1.7 0-3.3.7-4.5 1.8l1.1 1.1C5.5 6.3 6.7 5.8 8 5.8Z" />
        <path d="M8 9.1c.5 0 .9.2 1.2.5L8 10.8 6.8 9.6c.3-.3.7-.5 1.2-.5Z" />
      </svg>
      <svg viewBox="0 0 27 13" className="h-[12px] w-[26px]">
        <rect x="0.5" y="0.5" width="22.5" height="12" rx="3.6" className="fill-none stroke-current opacity-40" />
        <rect x="2.2" y="2.2" width="17" height="8.6" rx="2.2" className="fill-current" />
        <path d="M24.6 4.4v4.2a2.2 2.2 0 0 0 0-4.2Z" className="fill-current opacity-45" />
      </svg>
    </span>
  );
}

/**
 * A modern iPhone (thin titanium band, Dynamic Island, home indicator) around its children on md screens and up.
 * On a real phone it gets out of the way and the content fills the screen.
 */
export function PhoneFrame({ children, statusClassName, className }: { children: ReactNode; statusClassName?: string; className?: string }) {
  const time = useClock();
  return (
    <div
      className={cn(
        "relative md:w-[380px] md:shrink-0 md:rounded-[3.6rem] md:bg-gradient-to-br md:from-[#d4d4d8] md:via-[#71717a] md:to-[#3f3f46] md:p-[3px]",
        "md:shadow-[0_50px_100px_-30px_rgba(15,23,42,0.55),0_30px_60px_-30px_rgba(0,0,0,0.45)] dark:md:from-[#52525b] dark:md:via-[#27272a] dark:md:to-[#18181b]",
        className,
      )}
    >
      {/* Side buttons: action button and volume on the left, power and camera control on the right. */}
      <span aria-hidden className="absolute top-[118px] -left-[3px] hidden h-7 w-[3px] rounded-l-sm bg-zinc-500 md:block" />
      <span aria-hidden className="absolute top-[168px] -left-[3px] hidden h-12 w-[3px] rounded-l-sm bg-zinc-500 md:block" />
      <span aria-hidden className="absolute top-[228px] -left-[3px] hidden h-12 w-[3px] rounded-l-sm bg-zinc-500 md:block" />
      <span aria-hidden className="absolute top-[190px] -right-[3px] hidden h-20 w-[3px] rounded-r-sm bg-zinc-500 md:block" />
      <span aria-hidden className="absolute top-[440px] -right-[3px] hidden h-10 w-[3px] rounded-r-sm bg-zinc-600 md:block" />

      <div className="md:rounded-[3.45rem] md:bg-black md:p-[9px]">
        <div className="relative flex h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-7.125rem)] flex-col overflow-hidden bg-background md:h-[780px] md:rounded-[2.85rem] md:[transform:translateZ(0)]">
          <div
            className={cn(
              "relative hidden h-[54px] shrink-0 items-center justify-between px-8 pt-1 text-[15px] font-semibold tracking-tight md:flex",
              statusClassName,
            )}
          >
            <span className="w-14 text-center tabular-nums" suppressHydrationWarning>
              {time}
            </span>
            <span aria-hidden className="absolute top-[11px] left-1/2 h-[34px] w-[122px] -translate-x-1/2 rounded-full bg-black">
              <span className="absolute top-1/2 right-[14px] size-[11px] -translate-y-1/2 rounded-full bg-[#111827] ring-1 ring-[#1e293b]" />
            </span>
            <StatusIcons />
          </div>
          {children}
          <span aria-hidden className="pointer-events-none absolute bottom-[7px] left-1/2 hidden h-[5px] w-[134px] -translate-x-1/2 rounded-full bg-black/85 md:block dark:bg-white/85" />
        </div>
      </div>
    </div>
  );
}
