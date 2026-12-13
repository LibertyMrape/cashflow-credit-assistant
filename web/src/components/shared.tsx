import { CircleAlert, Inbox, LoaderCircle, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { BAND_COLORS, STATUS_META, type Tone } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Maps the console's tones onto the badge variants. */
export const TONE_VARIANT = {
  neutral: "neutral",
  positive: "positive",
  warning: "warning",
  danger: "danger",
  info: "info",
  accent: "brand",
} as const satisfies Record<Tone, string>;

export function ToneBadge({ tone = "neutral", children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <Badge variant={TONE_VARIANT[tone]} className={className}>
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </Badge>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-xs font-medium text-muted-foreground">{eyebrow}</div>}
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight text-balance sm:text-2xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-pretty text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

/** Card section header: title, optional description and actions, with a hairline under it. */
export function SectionHeader({ title, description, actions, id }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
      <div className="min-w-0">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

/** A card with a section header and no built-in padding, the console's standard panel. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  const headingId = id ? `${id}-h` : undefined;
  return (
    <Card className={cn("gap-0 overflow-hidden py-0 print:break-inside-avoid print:shadow-none", className)} aria-labelledby={headingId} role={title ? "region" : undefined}>
      {title && <SectionHeader id={headingId} title={title} description={description} actions={actions} />}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </Card>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const m = STATUS_META[status] ?? { label: status, tone: "neutral" as Tone };
  return (
    <ToneBadge tone={m.tone} dot>
      {m.label}
    </ToneBadge>
  );
}

export function BandBadge({ band, size = "sm" }: { band: string | null | undefined; size?: "sm" | "lg" }) {
  if (!band) return <span className="text-muted-foreground">—</span>;
  return (
    <span
      title={`Risk band ${band}`}
      className={cn(
        "inline-flex items-center justify-center rounded-md font-semibold text-white tabular-nums",
        size === "sm" ? "size-6 text-xs" : "size-9 text-base",
      )}
      style={{ backgroundColor: BAND_COLORS[band] ?? "#71717a" }}
    >
      <span className="sr-only">Band </span>
      {band}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle aria-hidden className={cn("size-4 animate-spin", className)} />;
}

export function Kpi({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <Card className="gap-0 px-4 py-3.5 sm:px-5 sm:py-4">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground sm:text-sm">
        <span className="truncate">{label}</span>
        {icon && (
          <span aria-hidden className="text-muted-foreground [&_svg]:size-4">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-1.5 truncate text-xl font-semibold tracking-tight tabular-nums sm:mt-2 sm:text-2xl">{value}</div>
      {hint && <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground sm:text-xs">{hint}</div>}
    </Card>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="rounded-lg border bg-muted/40 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 text-base font-semibold tabular-nums",
          tone === "danger" ? "text-danger" : tone === "positive" ? "text-positive" : "text-foreground",
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
  icon,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div aria-hidden className="mb-3 flex size-10 items-center justify-center rounded-full border bg-muted/50 text-muted-foreground [&_svg]:size-5">
        {icon ?? <Inbox />}
      </div>
      <div className="text-sm font-medium">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorAlert({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <Alert variant="danger">
      <CircleAlert />
      <AlertTitle>{title}</AlertTitle>
      {(children || action) && (
        <AlertDescription>
          {children}
          {action && <div className="mt-2">{action}</div>}
        </AlertDescription>
      )}
    </Alert>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  required,
  className,
}: {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-2", className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && (
          <span aria-hidden className="text-danger">
            *
          </span>
        )}
      </Label>
      {children}
      {hint && !error && (
        <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${htmlFor}-error`} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function DescriptionList({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("divide-y text-sm", className)}>
      {items.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Polite state for pages a role cannot use. */
export function NoAccess({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <Card className="py-0">
      <EmptyState icon={<Lock />} title={title} action={action}>
        {children}
      </EmptyState>
    </Card>
  );
}
