"use client";

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, errorMessage } from "@/lib/api";
import { dateTime, initials, money, relative } from "@/lib/format";
import { ROLE_DESCRIPTION, ROLE_LABEL, useSession } from "@/lib/session";
import type { User } from "@/lib/types";

import { DescriptionList, Field, PageHeader, Panel, Spinner } from "../shared";

const MIN_PASSWORD = 10;

function clean(v: string): string | null {
  const t = v.trim();
  return t ? t : null;
}

function DetailsForm({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  const [name, setName] = useState(user.name);
  const [title, setTitle] = useState(user.title ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [branch, setBranch] = useState(user.branch ?? "");
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const dirty =
    name.trim() !== user.name || clean(title) !== (user.title ?? null) || clean(phone) !== (user.phone ?? null) || clean(branch) !== (user.branch ?? null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError("Your name cannot be empty.");
      return;
    }
    setNameError(null);
    setBusy(true);
    try {
      const updated = await api.updateMe({ name: name.trim(), title: clean(title), phone: clean(phone), branch: clean(branch) });
      onSaved(updated);
      toast.success("Profile updated");
    } catch (err) {
      toast.error("Could not update your profile", { description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setName(user.name);
    setTitle(user.title ?? "");
    setPhone(user.phone ?? "");
    setBranch(user.branch ?? "");
    setNameError(null);
  };

  return (
    <Panel id="details" title="Personal details" description="Shown to colleagues on decisions and in the audit trail.">
      <form onSubmit={submit} className="grid gap-5" noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Full name" htmlFor="name" error={nameError} required>
            <Input
              id="name"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "name-error" : undefined}
              maxLength={120}
            />
          </Field>
          <Field label="Job title" htmlFor="title">
            <Input id="title" autoComplete="organization-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Phone" htmlFor="phone" hint="Include the country code, for example +263 77 123 4567.">
            <Input
              id="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-describedby="phone-hint"
              maxLength={40}
            />
          </Field>
          <Field label="Branch" htmlFor="branch">
            <Input id="branch" value={branch} onChange={(e) => setBranch(e.target.value)} maxLength={120} />
          </Field>
        </div>
        <div className="flex items-center justify-end gap-2 border-t pt-4">
          <Button type="button" variant="ghost" onClick={reset} disabled={!dirty || busy}>
            Discard
          </Button>
          <Button type="submit" disabled={!dirty || busy}>
            {busy && <Spinner />}
            Save changes
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const errors = {
    current: touched && !current ? "Enter your current password." : null,
    next:
      touched && next.length < MIN_PASSWORD
        ? `Use at least ${MIN_PASSWORD} characters.`
        : touched && next && next === current
          ? "Choose a password different from your current one."
          : null,
    confirm: touched && confirm !== next ? "The passwords do not match." : null,
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setServerError(null);
    if (!current || next.length < MIN_PASSWORD || next === current || confirm !== next) return;
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setTouched(false);
      toast.success("Password changed", { description: "Your other sessions have been signed out." });
    } catch (err) {
      const msg = err instanceof ApiError && err.status === 401 ? "Your current password is incorrect." : errorMessage(err);
      setServerError(msg);
      toast.error("Could not change your password", { description: msg });
    } finally {
      setBusy(false);
    }
  };

  const describedBy = (id: keyof typeof errors) => (errors[id] ? `${id === "next" ? "new" : id}-error` : undefined);

  return (
    <Panel id="password" title="Password" description="Changing it signs you out everywhere else.">
      <form onSubmit={submit} className="grid gap-5" noValidate>
        <input type="text" name="username" autoComplete="username" hidden readOnly />
        <Field label="Current password" htmlFor="current" error={errors.current ?? serverError}>
          <Input
            id="current"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            aria-invalid={errors.current || serverError ? true : undefined}
            aria-describedby={errors.current || serverError ? "current-error" : undefined}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="New password" htmlFor="new" error={errors.next} hint={`At least ${MIN_PASSWORD} characters.`}>
            <Input
              id="new"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              aria-invalid={errors.next ? true : undefined}
              aria-describedby={describedBy("next") ?? "new-hint"}
            />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm}>
            <Input
              id="confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={errors.confirm ? true : undefined}
              aria-describedby={describedBy("confirm")}
            />
          </Field>
        </div>
        <div className="flex justify-end border-t pt-4">
          <Button type="submit" variant="outline" disabled={busy}>
            {busy ? <Spinner /> : <KeyRound />}
            Change password
          </Button>
        </div>
      </form>
    </Panel>
  );
}

export function ProfileView() {
  const { user, setUser, status } = useSession();

  if (!user) {
    return (
      <div aria-busy={status === "loading"}>
        <Skeleton className="mb-6 h-14 w-72" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader title="Profile" description="Your details, sign-in and lending authority." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid gap-6">
          {/* key resets the form after a save so it reflects what the server stored. */}
          <DetailsForm key={`${user.name}|${user.title}|${user.phone}|${user.branch}`} user={user} onSaved={setUser} />
          <PasswordForm />
        </div>

        <Panel id="account" title="Account" bodyClassName="p-0">
          <div className="flex items-center gap-3 border-b p-5">
            <Avatar className="size-11">
              <AvatarFallback className="bg-brand-soft font-medium text-primary">{user.initials || initials(user.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="truncate font-medium">{user.name}</div>
              <div className="truncate text-sm text-muted-foreground">{user.email}</div>
            </div>
          </div>
          <div className="px-5 pb-2">
            <DescriptionList
              items={[
                ["Role", <Badge key="r" variant={user.role === "admin" ? "brand" : "neutral"}>{ROLE_LABEL[user.role]}</Badge>],
                [
                  "Approval limit",
                  <span key="l" className="tabular-nums">
                    {user.role === "viewer" ? "None" : user.approval_limit == null ? "No limit" : money(user.approval_limit)}
                  </span>,
                ],
                [
                  "Last sign-in",
                  <span key="s" title={dateTime(user.last_login_at)}>
                    {relative(user.last_login_at)}
                  </span>,
                ],
                ["Member since", dateTime(user.created_at)],
              ]}
            />
          </div>
          <p className="border-t px-5 py-4 text-xs leading-relaxed text-muted-foreground">
            {ROLE_DESCRIPTION[user.role]} Only an administrator can change your role or limit.
          </p>
        </Panel>
      </div>
    </>
  );
}
