"use client";

import { ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { api, session } from "@/lib/api";
import { ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/session";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/utils";

import { BrandMark } from "../shell/Brand";
import { ErrorAlert, Field, Spinner } from "../shared";

/** Demo credentials from docs/ACCOUNTS.md; offered only when /health reports demo_accounts. */
const DEMO: { role: Role; email: string; password: string }[] = [
  { role: "admin", email: "admin@cashflow.demo", password: "DemoAdmin#2026" },
  { role: "officer", email: "officer@cashflow.demo", password: "DemoOfficer#2026" },
  { role: "viewer", email: "viewer@cashflow.demo", password: "DemoViewer#2026" },
];

const FIGURES: [string, string][] = [
  ["13", "cash-flow factors behind every score"],
  ["6", "fraud rules plus an anomaly model"],
  ["300–850", "explainable score with reasons"],
  ["100%", "of decisions logged with who and why"],
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Only same-site paths are allowed as a destination after sign-in. */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || raw.startsWith("/login")) return "/";
  return raw;
}

function ProductPanel() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-zinc-950 p-10 text-zinc-50 lg:flex">
      {/* Fine grid texture: structure, not decoration. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      <div className="relative flex items-center gap-2.5">
        <BrandMark />
        <span className="leading-tight">
          <span className="block text-sm font-semibold">Cashflow Credit</span>
          <span className="block text-xs text-zinc-400">SME lending console</span>
        </span>
      </div>

      <div className="relative max-w-md">
        <p className="text-sm font-medium text-emerald-400">For loan officers</p>
        <h2 className="mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance">
          Lend on cash flow, not collateral.
        </h2>
        <p className="mt-4 text-sm leading-relaxed text-zinc-400">
          Score small merchants from their till and mobile-money history, size a loan they can actually repay, check for fraud, and decide with a full
          audit trail. Merchants follow along on WhatsApp.
        </p>
        <dl className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/10 bg-white/10">
          {FIGURES.map(([value, label]) => (
            <div key={label} className="bg-zinc-950 p-5">
              <dt className="sr-only">{label}</dt>
              <dd>
                <span className="block text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
                <span className="mt-1 block text-xs leading-snug text-zinc-400">{label}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <p className="relative flex items-center gap-2 text-xs text-zinc-500">
        <ShieldCheck aria-hidden className="size-4" />
        Sessions are held in a secure, http-only cookie and expire after 12 hours.
      </p>
    </aside>
  );
}

export function LoginView() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    let live = true;
    api.health().then(
      (h) => live && setDemo(Boolean(h.demo_accounts)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  const emailError = touched && !EMAIL_RE.test(email.trim()) ? "Enter a valid email address." : null;
  const passwordError = touched && !password ? "Enter your password." : null;

  const signIn = async (e: string, p: string, key: string) => {
    setBusy(key);
    setError(null);
    try {
      await session.signIn(e, p);
      router.replace(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  };

  const onSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setTouched(true);
    if (!EMAIL_RE.test(email.trim()) || !password) return;
    void signIn(email.trim(), password, "form");
  };

  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <ProductPanel />

      <main className="flex flex-col px-6 py-10 sm:px-10">
        <div className="flex items-center gap-2.5 lg:hidden">
          <BrandMark />
          <span className="text-sm font-semibold">Cashflow Credit</span>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Use the account your administrator created for you.</p>

          <form onSubmit={onSubmit} className="mt-8 grid gap-5" noValidate aria-describedby={error ? "login-error" : undefined}>
            <Field label="Email" htmlFor="email" error={emailError}>
              <Input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoFocus
                placeholder="name@lender.co.zw"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? "email-error" : undefined}
                required
              />
            </Field>
            <Field label="Password" htmlFor="password" error={passwordError}>
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={passwordError ? "password-error" : undefined}
                  className="pr-10"
                  required
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-1/2 right-0.5 -translate-y-1/2 text-muted-foreground"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? "Hide password" : "Show password"}
                  aria-pressed={show}
                >
                  {show ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </Field>

            {error && (
              <div id="login-error">
                <ErrorAlert title="Could not sign you in">{error}</ErrorAlert>
              </div>
            )}

            <Button type="submit" size="lg" disabled={busy !== null} aria-busy={busy === "form" || undefined}>
              {busy === "form" ? <Spinner /> : null}
              {busy === "form" ? "Signing in…" : "Sign in"}
              {busy !== "form" && <ArrowRight aria-hidden />}
            </Button>
          </form>

          {demo && (
            <section aria-labelledby="demo-h" className="mt-10">
              <div className="flex items-center gap-3">
                <Separator className="flex-1" />
                <h2 id="demo-h" className="text-xs font-medium text-muted-foreground">
                  Demo workspace
                </h2>
                <Separator className="flex-1" />
              </div>
              <p className="mt-3 text-center text-xs text-muted-foreground">Explore with sample data. Each role sees a different console.</p>
              <ul className="mt-4 grid gap-2">
                {DEMO.map((d) => (
                  <li key={d.role}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void signIn(d.email, d.password, d.role)}
                      className={cn(
                        "group flex w-full items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-left shadow-xs transition-colors outline-none",
                        "hover:border-primary/40 hover:bg-brand-soft/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">Try as {ROLE_LABEL[d.role]}</span>
                        <span className="block truncate text-xs text-muted-foreground">{ROLE_DESCRIPTION[d.role]}</span>
                      </span>
                      {busy === d.role ? (
                        <Spinner className="text-muted-foreground" />
                      ) : (
                        <ArrowRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <p className="text-center text-xs text-muted-foreground">Trouble signing in? Your administrator can reset your account.</p>
      </main>
    </div>
  );
}
