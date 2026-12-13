"use client";

import { FileSpreadsheet, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api";
import { cn, PROFILE_TONE } from "@/lib/format";
import { useApi } from "@/lib/useApi";

import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Select, Skeleton } from "../ui";

const PHONE_HINT = "Optional. International format, for example +263 77 123 4567. Used for WhatsApp updates if the merchant opts in.";

export function AssessView() {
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
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Data source" />
            <CardBody className="space-y-5">
              <div role="radiogroup" aria-label="Data source" className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["sample", "Sample merchant", "Five synthetic merchants with known profiles", FileSpreadsheet],
                    ["upload", "Upload a statement", "CSV or JSON export from a till or mobile-money wallet", Upload],
                  ] as const
                ).map(([value, label, hint, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={mode === value}
                    onClick={() => setMode(value)}
                    className={cn(
                      "flex items-start gap-3 rounded-lg border p-4 text-left transition-colors",
                      mode === value ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2",
                    )}
                  >
                    <Icon aria-hidden className={cn("mt-0.5 h-5 w-5", mode === value ? "text-accent" : "text-muted")} />
                    <span>
                      <span className="block text-sm font-medium text-fg">{label}</span>
                      <span className="block text-xs text-muted">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>

              {mode === "sample" ? (
                samples.error ? (
                  <Alert tone="danger" title="Could not load samples">
                    {samples.error.message}
                  </Alert>
                ) : !samples.data ? (
                  <Skeleton className="h-48" />
                ) : (
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-fg">Choose a merchant</legend>
                    <div className="divide-y divide-line rounded-lg border border-line">
                      {samples.data.map((s) => (
                        <label key={s.id} className={cn("flex cursor-pointer items-start gap-3 p-4", sampleId === s.id && "bg-accent-soft/60")}>
                          <input
                            type="radio"
                            name="sample"
                            value={s.id}
                            checked={sampleId === s.id}
                            onChange={() => setSampleId(s.id)}
                            className="mt-1 accent-[var(--accent)]"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-fg">{s.name}</span>
                              <Badge tone={PROFILE_TONE[s.profile] ?? "neutral"}>{s.profile}</Badge>
                            </span>
                            <span className="mt-0.5 block text-xs text-muted">
                              {s.business_type} · {s.location} · {s.transactions.toLocaleString()} transactions
                            </span>
                            <span className="mt-1 block text-sm text-fg-2">{s.description}</span>
                          </span>
                        </label>
                      ))}
                    </div>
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
                        <a href="/statement-template.csv" download className="font-medium text-accent hover:underline">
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
                      className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm file:text-fg"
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
                      <Select id="cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                        {["USD", "ZWG", "ZAR", "KES", "ZMW", "UGX", "NGN", "GHS", "TZS"].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Merchant contact" />
            <CardBody className="space-y-4">
              <Field label="WhatsApp number" htmlFor="phone" hint={PHONE_HINT}>
                <Input id="phone" type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+263 77 123 4567" maxLength={20} />
              </Field>
              {mode === "upload" && (
                <label className="flex items-start gap-3 rounded-lg border border-line p-3 text-sm">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
                  <span className="text-fg-2">
                    The merchant agreed that we may use this statement to assess a loan, and that the result is stored with an audit trail.
                  </span>
                </label>
              )}
            </CardBody>
          </Card>

          {error && <Alert tone="danger">{error}</Alert>}

          <Button type="submit" variant="primary" className="w-full" loading={busy}>
            Run assessment
          </Button>
          <p className="text-xs text-muted">
            Nothing is sent to the merchant until an officer decides and the merchant has opted in on WhatsApp.
          </p>
        </div>
      </form>
    </>
  );
}
