"use client";

import { Lock, RotateCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { OrgSettings } from "@/lib/types";

import { ErrorAlert, Field, PageHeader, Panel, Spinner } from "../shared";

const CURRENCIES: [string, string][] = [
  ["USD", "US dollar"],
  ["ZWG", "Zimbabwe gold"],
  ["ZAR", "South African rand"],
  ["KES", "Kenyan shilling"],
  ["NGN", "Nigerian naira"],
  ["GHS", "Ghanaian cedi"],
  ["ZMW", "Zambian kwacha"],
  ["BWP", "Botswana pula"],
];

const PROVIDER_LABEL: Record<string, string> = { simulator: "Simulator", twilio: "Twilio", meta: "Meta Cloud API" };

interface Draft {
  organisation_name: string;
  currency: string;
  default_tenor_months: string;
  officer_approval_limit: string;
}

const toDraft = (s: OrgSettings): Draft => ({
  organisation_name: s.organisation_name,
  currency: s.currency,
  default_tenor_months: String(s.default_tenor_months),
  officer_approval_limit: String(s.officer_approval_limit),
});

function SettingsForm({ settings, editable, onSaved }: { settings: OrgSettings; editable: boolean; onSaved: (s: OrgSettings) => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(settings));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const tenor = Number(d.default_tenor_months);
  const limit = Number(d.officer_approval_limit);
  const errors = {
    name: !d.organisation_name.trim() ? "Enter the organisation's name." : null,
    tenor: !Number.isInteger(tenor) || tenor < 1 || tenor > 60 ? "Use a whole number of months from 1 to 60." : null,
    limit: d.officer_approval_limit.trim() === "" || !Number.isFinite(limit) || limit < 0 ? "Enter an amount of zero or more." : null,
  };
  const valid = !Object.values(errors).some(Boolean);
  const initial = toDraft(settings);
  const dirty = (Object.keys(initial) as (keyof Draft)[]).some((k) => initial[k].trim() !== d[k].trim());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable || !valid) return;
    setBusy(true);
    try {
      const saved = await api.updateSettings({
        organisation_name: d.organisation_name.trim(),
        currency: d.currency,
        default_tenor_months: tenor,
        officer_approval_limit: limit,
      });
      onSaved(saved);
      toast.success("Settings saved");
    } catch (err) {
      toast.error("Could not save settings", { description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const errId = (k: keyof typeof errors, id: string) => (editable && errors[k] ? id : undefined);
  const currencies = CURRENCIES.some(([c]) => c === d.currency) ? CURRENCIES : [[d.currency, d.currency] as [string, string], ...CURRENCIES];

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <fieldset disabled={!editable || busy} className="contents">
        <Panel id="org" title="Organisation" description="Shown on assessments, letters and WhatsApp messages.">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Organisation name" htmlFor="s-name" error={editable ? errors.name : null} className="sm:col-span-2">
              <Input
                id="s-name"
                value={d.organisation_name}
                onChange={(e) => set("organisation_name", e.target.value)}
                aria-invalid={errId("name", "x") ? true : undefined}
                aria-describedby={errId("name", "s-name-error")}
                maxLength={120}
              />
            </Field>
            <Field label="Reporting currency" htmlFor="s-currency" hint="Used for portfolio totals and new assessments.">
              <Select value={d.currency} onValueChange={(v) => set("currency", v)} disabled={!editable || busy}>
                <SelectTrigger id="s-currency" className="w-full" aria-describedby="s-currency-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map(([code, label]) => (
                    <SelectItem key={code} value={code}>
                      <span className="font-medium tabular-nums">{code}</span>
                      <span className="text-muted-foreground">{label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        </Panel>

        <Panel id="lending" title="Lending defaults" description="Applied to new offers and new officers. Existing loans and limits are unchanged.">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Default tenor (months)" htmlFor="s-tenor" error={editable ? errors.tenor : null} hint="Starting term on new offers.">
              <Input
                id="s-tenor"
                type="number"
                inputMode="numeric"
                min={1}
                max={60}
                step={1}
                className="tabular-nums"
                value={d.default_tenor_months}
                onChange={(e) => set("default_tenor_months", e.target.value)}
                aria-invalid={errId("tenor", "x") ? true : undefined}
                aria-describedby={errId("tenor", "s-tenor-error") ?? "s-tenor-hint"}
              />
            </Field>
            <Field
              label="Officer approval limit (USD)"
              htmlFor="s-limit"
              error={editable ? errors.limit : null}
              hint="Default for officers added from now on. Change a person's own limit on the Team page."
            >
              <Input
                id="s-limit"
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                className="tabular-nums"
                value={d.officer_approval_limit}
                onChange={(e) => set("officer_approval_limit", e.target.value)}
                aria-invalid={errId("limit", "x") ? true : undefined}
                aria-describedby={errId("limit", "s-limit-error") ?? "s-limit-hint"}
              />
            </Field>
          </div>
        </Panel>

        <Panel id="integrations" title="Integrations">
          <Field label="WhatsApp provider" htmlFor="s-provider" hint="Set by the server configuration. It cannot be changed here.">
            <Input
              id="s-provider"
              readOnly
              disabled
              value={PROVIDER_LABEL[settings.whatsapp_provider] ?? settings.whatsapp_provider}
              aria-describedby="s-provider-hint"
              className="sm:max-w-xs"
            />
          </Field>
        </Panel>
      </fieldset>

      {editable && (
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" disabled={!dirty || busy} onClick={() => setD(toDraft(settings))}>
            Discard
          </Button>
          <Button type="submit" disabled={!dirty || !valid || busy}>
            {busy && <Spinner />}
            Save settings
          </Button>
        </div>
      )}
    </form>
  );
}

export function SettingsView() {
  const { isAdmin, user } = useSession();
  const [settings, setSettings] = useState<OrgSettings | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSettings(await api.settings());
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
    }
  }, []);

  useEffect(() => {
    let live = true;
    api.settings().then(
      (s) => live && setSettings(s),
      (e) => live && setError(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" description="Organisation-wide defaults for the lending console." />

      {user && !isAdmin && (
        <Alert variant="info" className="mb-6">
          <Lock />
          <AlertDescription>Only administrators can change these settings. You can view them.</AlertDescription>
        </Alert>
      )}

      {error ? (
        <ErrorAlert
          title="Could not load settings"
          action={
            <Button size="sm" variant="outline" onClick={load}>
              <RotateCw />
              Try again
            </Button>
          }
        >
          {error.message}
        </ErrorAlert>
      ) : !settings || !user ? (
        <div className="grid gap-6" aria-busy="true" aria-label="Loading settings">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : (
        <SettingsForm
          key={JSON.stringify(settings)}
          settings={settings}
          editable={isAdmin}
          onSaved={setSettings}
        />
      )}
    </div>
  );
}
