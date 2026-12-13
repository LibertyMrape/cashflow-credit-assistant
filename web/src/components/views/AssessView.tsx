"use client";

import { FileSpreadsheet, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { PROFILE_TONE } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";

import { ErrorAlert, Field, NoAccess, PageHeader, Panel, Spinner, ToneBadge } from "../shared";

const PHONE_HINT = "Optional. International format, for example +263 77 123 4567. Used for WhatsApp updates if the merchant opts in.";
const CURRENCIES = ["USD", "ZWG", "ZAR", "KES", "ZMW", "UGX", "NGN", "GHS", "TZS"];

export function AssessView() {
  const { status, canWork } = useSession();
  if (status === "loading") return <Skeleton className="h-[520px] rounded-xl" />;
  if (!canWork)
    return (
      <>
        <PageHeader title="New assessment" />
        <NoAccess
          title="Your role is read-only"
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/applications">View applications</Link>
            </Button>
          }
        >
          Viewers can read every application and merchant, but only officers and admins run new assessments. Ask an admin if you need more access.
        </NoAccess>
      </>
    );
  return <AssessForm />;
}

function AssessForm() {
  const router = useRouter();
  const samples = useApi("samples", api.samples);
  const [mode, setMode] = useState<"sample" | "upload">("sample");
  const [sampleId, setSampleId] = useState<string>("");
  const [phone, setPhone] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [location, setLocation] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "sample" && !sampleId) return setError("Choose a sample merchant.");
    if (mode === "upload") {
      if (!file) return setError("Choose a statement file to upload.");
      if (!consent) return setError("Record the merchant's consent before uploading their data.");
    }
    setBusy(true);
    try {
      let app;
      if (mode === "sample") app = await api.createFromSample(sampleId, phone.trim() || undefined);
      else {
        const form = new FormData();
        form.append("file", file!);
        form.append("merchant_name", name.trim() || file!.name.replace(/\.(csv|json|txt)$/i, ""));
        if (businessType.trim()) form.append("business_type", businessType.trim());
        if (location.trim()) form.append("location", location.trim());
        form.append("currency", currency);
        if (phone.trim()) form.append("phone", phone.trim());
        form.append("consent", "true");
        app = await api.createFromUpload(form);
      }
      toast.success("Assessment complete", { description: `${app.merchant_name} scored ${app.score} (band ${app.band}).` });
      router.push(`/applications/${app.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="New assessment"
        description="Score a merchant from their sales and mobile-money history. The result opens as an application for an officer to decide."
      />

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3" noValidate>
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Panel title="Data source" bodyClassName="space-y-5">
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as "sample" | "upload")} aria-label="Data source" className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["sample", "Sample merchant", "Five synthetic merchants with known profiles", FileSpreadsheet],
                  ["upload", "Upload a statement", "CSV or JSON export from a till or mobile-money wallet", Upload],
                ] as const
              ).map(([value, label, hint, Icon]) => (
                <Label
                  key={value}
                  htmlFor={`mode-${value}`}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-4 font-normal transition-colors hover:bg-muted/50",
                    mode === value && "border-primary bg-brand-soft hover:bg-brand-soft",
                  )}
                >
                  <RadioGroupItem id={`mode-${value}`} value={value} className="sr-only" />
                  <Icon aria-hidden className={cn("mt-0.5 size-5", mode === value ? "text-primary" : "text-muted-foreground")} />
                  <span className="grid gap-1">
                    <span className="text-sm font-medium">{label}</span>
                    <span className="text-xs leading-snug text-muted-foreground">{hint}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>

            {mode === "sample" ? (
              samples.error ? (
                <ErrorAlert
                  title="Could not load samples"
                  action={
                    <Button size="sm" variant="outline" type="button" onClick={() => void samples.reload()}>
                      Try again
                    </Button>
                  }
                >
                  {samples.error.message}
                </ErrorAlert>
              ) : !samples.data ? (
                <Skeleton className="h-64" />
              ) : (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Choose a merchant</legend>
                  <RadioGroup value={sampleId} onValueChange={setSampleId} className="gap-0 divide-y rounded-lg border">
                    {samples.data.map((s) => (
                      <Label
                        key={s.id}
                        htmlFor={`sample-${s.id}`}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 p-4 font-normal first:rounded-t-lg last:rounded-b-lg hover:bg-muted/40",
                          sampleId === s.id && "bg-brand-soft/70 hover:bg-brand-soft/70",
                        )}
                      >
                        <RadioGroupItem id={`sample-${s.id}`} value={s.id} className="mt-0.5" />
                        <span className="grid min-w-0 flex-1 gap-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium">{s.name}</span>
                            <ToneBadge tone={PROFILE_TONE[s.profile] ?? "neutral"} className="capitalize">
                              {s.profile}
                            </ToneBadge>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {s.business_type} · {s.location} · <span className="tabular-nums">{s.transactions.toLocaleString()}</span> transactions
                          </span>
                          <span className="text-sm leading-snug text-muted-foreground">{s.description}</span>
                        </span>
                      </Label>
                    ))}
                  </RadioGroup>
                </fieldset>
              )
            ) : (
              <div className="space-y-4">
                <Field
                  label="Statement file"
                  htmlFor="file"
                  required
                  hint={
                    <>
                      CSV, JSON or TXT up to 10 MB with timestamp, amount and direction columns.{" "}
                      <a href="/statement-template.csv" download className="font-medium text-primary underline-offset-4 hover:underline">
                        Download a template
                      </a>
                    </>
                  }
                >
                  <Input
                    id="file"
                    type="file"
                    accept=".csv,.json,.txt,text/csv,application/json,text/plain"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    aria-describedby="file-hint"
                    className="cursor-pointer"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Merchant name" htmlFor="name" hint="Defaults to the file name">
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="organization" />
                  </Field>
                  <Field label="Business type" htmlFor="btype">
                    <Input id="btype" value={businessType} onChange={(e) => setBusinessType(e.target.value)} maxLength={120} placeholder="e.g. Grocery" />
                  </Field>
                  <Field label="Location" htmlFor="loc">
                    <Input id="loc" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="e.g. Harare" />
                  </Field>
                  <Field label="Currency" htmlFor="cur">
                    <Select value={currency} onValueChange={setCurrency}>
                      <SelectTrigger id="cur" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CURRENCIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </div>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-6">
          <Panel title="Merchant contact" bodyClassName="space-y-4">
            <Field label="WhatsApp number" htmlFor="phone" hint={PHONE_HINT}>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+263 77 123 4567"
                maxLength={20}
                aria-describedby="phone-hint"
              />
            </Field>
            {mode === "upload" && (
              <div className="flex items-start gap-3 rounded-lg border p-3">
                <Checkbox id="consent" checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
                <Label htmlFor="consent" className="text-sm leading-snug font-normal text-muted-foreground">
                  The merchant agreed that we may use this statement to assess a loan, and that the result is stored with an audit trail.
                </Label>
              </div>
            )}
          </Panel>

          {error && <ErrorAlert title="The assessment did not run">{error}</ErrorAlert>}

          <Button type="submit" className="w-full" size="lg" disabled={busy} aria-busy={busy || undefined}>
            {busy && <Spinner />}
            {busy ? "Scoring…" : "Run assessment"}
          </Button>
          <p className="text-xs text-muted-foreground">Nothing is sent to the merchant until an officer decides and the merchant has opted in on WhatsApp.</p>
        </div>
      </form>
    </>
  );
}
