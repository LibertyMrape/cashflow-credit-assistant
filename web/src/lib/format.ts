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
  A: "#059669",
  B: "#16a34a",
  C: "#ca8a04",
  D: "#ea580c",
  E: "#dc2626",
};

export const PROFILE_STYLES: Record<string, string> = {
  healthy: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  seasonal: "bg-sky-50 text-sky-700 ring-sky-600/20",
  risky: "bg-amber-50 text-amber-800 ring-amber-600/20",
  fraudulent: "bg-rose-50 text-rose-700 ring-rose-600/20",
};

export const SEVERITY_STYLES: Record<string, string> = {
  high: "bg-rose-100 text-rose-800 ring-rose-600/30",
  medium: "bg-amber-100 text-amber-800 ring-amber-600/30",
  low: "bg-slate-100 text-slate-700 ring-slate-500/30",
  none: "bg-emerald-100 text-emerald-800 ring-emerald-600/30",
};

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
