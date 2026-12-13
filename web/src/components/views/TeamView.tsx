"use client";

import { Ellipsis, PencilLine, Power, PowerOff, RotateCw, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { dateTime, initials, money, relative } from "@/lib/format";
import { ROLE_DESCRIPTION, ROLE_LABEL, useSession } from "@/lib/session";
import type { Role, User, UserCreate, UserUpdate } from "@/lib/types";
import { cn } from "@/lib/utils";

import { EmptyState, ErrorAlert, Field, NoAccess, PageHeader, Spinner, ToneBadge } from "../shared";

const ROLES: Role[] = ["admin", "officer", "viewer"];
const MIN_PASSWORD = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_VARIANT = { admin: "brand", officer: "neutral", viewer: "outline" } as const;

function clean(v: string): string | null {
  const t = v.trim();
  return t ? t : null;
}

function limitLabel(u: Pick<User, "role" | "approval_limit">) {
  if (u.role === "viewer") return <span className="text-muted-foreground">—</span>;
  if (u.approval_limit == null) return <span className="text-muted-foreground">No limit</span>;
  return money(u.approval_limit);
}

/* ------------------------------------------------------------------ */
/* Add or edit a user                                                 */
/* ------------------------------------------------------------------ */

interface FormState {
  email: string;
  name: string;
  role: Role;
  password: string;
  title: string;
  phone: string;
  branch: string;
  limit: string;
}

function initialState(user: User | null, defaultLimit: number | null): FormState {
  return {
    email: user?.email ?? "",
    name: user?.name ?? "",
    role: user?.role ?? "officer",
    password: "",
    title: user?.title ?? "",
    phone: user?.phone ?? "",
    branch: user?.branch ?? "",
    limit: user?.approval_limit != null ? String(user.approval_limit) : defaultLimit != null ? String(defaultLimit) : "",
  };
}

function UserDialog({
  open,
  onOpenChange,
  user,
  self,
  defaultLimit,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null to add a new user. */
  user: User | null;
  self: boolean;
  defaultLimit: number | null;
  onSaved: (u: User) => void;
}) {
  const editing = user !== null;
  const [f, setF] = useState<FormState>(() => initialState(user, defaultLimit));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const limitNumber = f.limit.trim() === "" ? null : Number(f.limit);
  const errors = {
    email: !editing && touched && !EMAIL_RE.test(f.email.trim()) ? "Enter a valid email address." : null,
    name: touched && !f.name.trim() ? "Enter the person's name." : null,
    password: !editing && touched && f.password.length < MIN_PASSWORD ? `Use at least ${MIN_PASSWORD} characters.` : null,
    limit:
      touched && f.role === "officer" && (limitNumber === null || !Number.isFinite(limitNumber) || limitNumber < 0)
        ? "Officers need an approval limit of zero or more."
        : null,
  };
  const valid = !Object.values(errors).some(Boolean);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    const check = {
      email: editing || EMAIL_RE.test(f.email.trim()),
      name: Boolean(f.name.trim()),
      password: editing || f.password.length >= MIN_PASSWORD,
      limit: f.role !== "officer" || (limitNumber !== null && Number.isFinite(limitNumber) && limitNumber >= 0),
    };
    if (!Object.values(check).every(Boolean)) return;

    // Admins have no limit and viewers cannot approve, so only officers send one.
    const approval_limit = f.role === "officer" ? limitNumber : null;
    setBusy(true);
    try {
      let saved: User;
      if (editing) {
        const body: UserUpdate = {
          name: f.name.trim(),
          title: clean(f.title),
          phone: clean(f.phone),
          branch: clean(f.branch),
          approval_limit,
        };
        if (!self) body.role = f.role;
        saved = await api.updateUser(user.id, body);
        toast.success(`${saved.name} updated`);
      } else {
        const body: UserCreate = {
          email: f.email.trim().toLowerCase(),
          name: f.name.trim(),
          role: f.role,
          password: f.password,
          title: clean(f.title),
          phone: clean(f.phone),
          branch: clean(f.branch),
          approval_limit,
        };
        saved = await api.createUser(body);
        toast.success(`${saved.name} added`, { description: `Share the temporary password with them securely. They can change it on their profile.` });
      }
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(editing ? "Could not update this user" : "Could not add this user", { description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const aria = (k: keyof typeof errors) => (errors[k] ? { "aria-invalid": true as const, "aria-describedby": `u-${k}-error` } : {});

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${user.name}` : "Add a team member"}</DialogTitle>
          <DialogDescription>
            {editing ? user.email : "They sign in with this email and the temporary password you set."}
          </DialogDescription>
        </DialogHeader>

        <form id="user-form" onSubmit={submit} className="grid gap-4" noValidate>
          {!editing && (
            <Field label="Email" htmlFor="u-email" error={errors.email} required>
              <Input id="u-email" type="email" autoComplete="off" value={f.email} onChange={(e) => set("email", e.target.value)} {...aria("email")} />
            </Field>
          )}
          <Field label="Full name" htmlFor="u-name" error={errors.name} required>
            <Input id="u-name" autoComplete="off" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} {...aria("name")} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Role"
              htmlFor="u-role"
              hint={self ? "You cannot change your own role." : ROLE_DESCRIPTION[f.role]}
            >
              <Select value={f.role} onValueChange={(v) => set("role", v as Role)} disabled={self}>
                <SelectTrigger id="u-role" className="w-full" aria-describedby="u-role-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {f.role === "officer" ? (
              <Field label="Approval limit (USD)" htmlFor="u-limit" error={errors.limit} hint="Largest approval or disbursement they can make.">
                <Input
                  id="u-limit"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={100}
                  className="tabular-nums"
                  value={f.limit}
                  onChange={(e) => set("limit", e.target.value)}
                  {...(errors.limit ? aria("limit") : { "aria-describedby": "u-limit-hint" })}
                />
              </Field>
            ) : (
              <Field label="Approval limit" htmlFor="u-limit-na">
                <Input id="u-limit-na" disabled value={f.role === "admin" ? "No limit" : "Cannot approve"} />
              </Field>
            )}
          </div>

          {!editing && (
            <Field label="Temporary password" htmlFor="u-password" error={errors.password} hint={`At least ${MIN_PASSWORD} characters.`} required>
              <Input
                id="u-password"
                type="password"
                autoComplete="new-password"
                value={f.password}
                onChange={(e) => set("password", e.target.value)}
                {...(errors.password ? aria("password") : { "aria-describedby": "u-password-hint" })}
              />
            </Field>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Job title" htmlFor="u-title">
              <Input id="u-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} />
            </Field>
            <Field label="Phone" htmlFor="u-phone">
              <Input id="u-phone" type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} maxLength={40} />
            </Field>
            <Field label="Branch" htmlFor="u-branch">
              <Input id="u-branch" value={f.branch} onChange={(e) => set("branch", e.target.value)} maxLength={120} />
            </Field>
          </div>
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" disabled={busy || (touched && !valid)}>
            {busy && <Spinner />}
            {editing ? "Save changes" : "Add member"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Activate or deactivate                                              */
/* ------------------------------------------------------------------ */

function ActiveDialog({ user, onClose, onSaved }: { user: User | null; onClose: () => void; onSaved: (u: User) => void }) {
  const [busy, setBusy] = useState(false);
  const deactivating = user?.active ?? false;

  const confirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    try {
      const saved = await api.updateUser(user.id, { active: !user.active });
      onSaved(saved);
      toast.success(saved.active ? `${saved.name} can sign in again` : `${saved.name} has been deactivated`);
      onClose();
    } catch (err) {
      toast.error(deactivating ? "Could not deactivate this user" : "Could not reactivate this user", { description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={user !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{deactivating ? `Deactivate ${user?.name}?` : `Reactivate ${user?.name}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {deactivating
              ? "They are signed out straight away and cannot sign in until reactivated. Their decisions stay in the audit trail."
              : "They can sign in again with their existing password."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirm}
            disabled={busy}
            className={cn(deactivating && "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/30")}
          >
            {busy && <Spinner />}
            {deactivating ? "Deactivate" : "Reactivate"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function TeamView() {
  const { user: me, status, isAdmin, setUser } = useSession();
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [defaultLimit, setDefaultLimit] = useState<number | null>(null);
  const [dialog, setDialog] = useState<{ user: User | null; key: number } | null>(null);
  const [toggling, setToggling] = useState<User | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      setUsers(await api.users());
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    api.users().then(
      (u) => live && setUsers(u),
      (e) => live && setError(e instanceof Error ? e : new Error(String(e))),
    );
    api.settings().then(
      (s) => live && setDefaultLimit(s.officer_approval_limit),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [isAdmin]);

  const saved = (u: User) => {
    setUsers((list) => {
      if (!list) return [u];
      const i = list.findIndex((x) => x.id === u.id);
      return i === -1 ? [...list, u] : list.map((x) => (x.id === u.id ? u : x));
    });
    if (me && u.id === me.id) setUser(u);
  };

  const filtered = useMemo(() => {
    if (!users) return [];
    const q = query.trim().toLowerCase();
    const list = q
      ? users.filter((u) => [u.name, u.email, u.branch ?? "", u.title ?? "", ROLE_LABEL[u.role]].some((v) => v.toLowerCase().includes(q)))
      : users;
    return [...list].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  }, [users, query]);

  const counts = useMemo(() => {
    const c = { admin: 0, officer: 0, viewer: 0, inactive: 0 };
    for (const u of users ?? []) {
      if (!u.active) c.inactive += 1;
      else c[u.role] += 1;
    }
    return c;
  }, [users]);

  if (status === "loading" || !me) {
    return <Skeleton className="h-[60vh] rounded-xl" aria-busy="true" />;
  }

  if (!isAdmin) {
    return (
      <>
        <PageHeader title="Team" />
        <NoAccess title="Team management is for administrators" action={<Button asChild variant="outline"><Link href="/profile">Go to your profile</Link></Button>}>
          Ask an administrator if you need a colleague added or your role or approval limit changed.
        </NoAccess>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Team"
        description="Who can sign in, what they can do, and how much they can approve."
        actions={
          <Button onClick={() => setDialog({ user: null, key: Date.now() })}>
            <UserPlus />
            Add member
          </Button>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-col gap-3 border-b px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
            {users
              ? `${counts.admin} admin${counts.admin === 1 ? "" : "s"} · ${counts.officer} officer${counts.officer === 1 ? "" : "s"} · ${counts.viewer} viewer${counts.viewer === 1 ? "" : "s"}${counts.inactive ? ` · ${counts.inactive} inactive` : ""}`
              : "Loading members…"}
          </p>
          <Input
            type="search"
            placeholder="Filter by name, email or branch"
            aria-label="Filter team members"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 sm:w-64"
          />
        </div>

        {error ? (
          <div className="p-5">
            <ErrorAlert
              title="Could not load the team"
              action={
                <Button size="sm" variant="outline" onClick={load}>
                  <RotateCw />
                  Try again
                </Button>
              }
            >
              {error.message}
            </ErrorAlert>
          </div>
        ) : !users ? (
          <div className="space-y-2 p-5" aria-busy="true" aria-label="Loading team">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Users />} title={query ? "No members match" : "No team members yet"}>
            {query ? "Try another name, email or branch." : "Add the first officer to start sharing the work."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[820px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5 text-xs text-muted-foreground">Member</TableHead>
                  <TableHead className="text-xs text-muted-foreground">Role</TableHead>
                  <TableHead className="text-right text-xs text-muted-foreground">Approval limit</TableHead>
                  <TableHead className="text-xs text-muted-foreground">Branch</TableHead>
                  <TableHead className="text-xs text-muted-foreground">Status</TableHead>
                  <TableHead className="text-xs text-muted-foreground">Last sign-in</TableHead>
                  <TableHead className="w-12 pr-5">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((u) => {
                  const self = u.id === me.id;
                  return (
                    <TableRow key={u.id} className={cn(!u.active && "text-muted-foreground")}>
                      <TableCell className="pl-5">
                        <div className="flex items-center gap-3">
                          <Avatar className={cn("size-8", !u.active && "opacity-60")}>
                            <AvatarFallback className="text-xs font-medium">{u.initials || initials(u.name)}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-foreground">
                              <span className="truncate">{u.name}</span>
                              {self && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {u.email}
                              {u.title ? ` · ${u.title}` : ""}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={ROLE_VARIANT[u.role]}>{ROLE_LABEL[u.role]}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{limitLabel(u)}</TableCell>
                      <TableCell>{u.branch ?? <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell>
                        {u.active ? (
                          <ToneBadge tone="positive" dot>
                            Active
                          </ToneBadge>
                        ) : (
                          <ToneBadge tone="neutral" dot>
                            Inactive
                          </ToneBadge>
                        )}
                      </TableCell>
                      <TableCell className="text-sm tabular-nums" title={dateTime(u.last_login_at)}>
                        {u.last_login_at ? relative(u.last_login_at) : <span className="text-muted-foreground">Never</span>}
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.name}`}>
                              <Ellipsis />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{u.email}</DropdownMenuLabel>
                            <DropdownMenuItem onSelect={() => setDialog({ user: u, key: Date.now() })}>
                              <PencilLine />
                              Edit details
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {u.active ? (
                              <DropdownMenuItem variant="destructive" disabled={self} onSelect={() => setToggling(u)}>
                                <PowerOff />
                                {self ? "Cannot deactivate yourself" : "Deactivate"}
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => setToggling(u)}>
                                <Power />
                                Reactivate
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {dialog && (
        <UserDialog
          key={dialog.key}
          open
          onOpenChange={(o) => !o && setDialog(null)}
          user={dialog.user}
          self={dialog.user?.id === me.id}
          defaultLimit={defaultLimit}
          onSaved={saved}
        />
      )}
      <ActiveDialog user={toggling} onClose={() => setToggling(null)} onSaved={saved} />
    </>
  );
}
