export function money(value: number, currency = "USD", digits = 0): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: digits })}`;
  }
}

export function compact(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function pct(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
}

export const BAND_COLORS: Record<string, string> = {
  A: "#0b7a53",
  B: "#3c9a5f",
  C: "#b7892a",
  D: "#c8642a",
  E: "#b42318",
};

export const PROFILE_TONE: Record<string, Tone> = {
  healthy: "positive",
  seasonal: "info",
  risky: "warning",
  fraudulent: "danger",
};

export const SEVERITY_TONE: Record<string, Tone> = {
  high: "danger",
  medium: "warning",
  low: "neutral",
  none: "positive",
};

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function dateOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function relative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} d ago`;
  return dateOnly(iso);
}

export const STATUS_META: Record<string, { label: string; tone: Tone }> = {
  in_review: { label: "In review", tone: "info" },
  approved: { label: "Approved", tone: "positive" },
  disbursed: { label: "Disbursed", tone: "accent" },
  declined: { label: "Declined", tone: "danger" },
  referred: { label: "Referred", tone: "warning" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export const MODEL_META: Record<string, { label: string; tone: Tone }> = {
  approve: { label: "Approve", tone: "positive" },
  refer: { label: "Refer", tone: "warning" },
  decline: { label: "Decline", tone: "danger" },
};

export const RISK_META: Record<string, { label: string; tone: Tone }> = {
  none: { label: "Clear", tone: "positive" },
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "warning" },
  high: { label: "High", tone: "danger" },
};

export type Tone = "neutral" | "positive" | "warning" | "danger" | "info" | "accent";
