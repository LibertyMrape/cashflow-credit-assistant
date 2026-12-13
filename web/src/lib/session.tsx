"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { redirectToLogin, session as sessionApi } from "./api";
import type { DecisionAction, Role, User } from "./types";

export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", officer: "Officer", viewer: "Viewer" };

export const ROLE_DESCRIPTION: Record<Role, string> = {
  admin: "Manages users and settings. Approves any amount.",
  officer: "Creates assessments and decides applications up to their approval limit.",
  viewer: "Read-only access to the portfolio, applications and merchants.",
};

interface SessionValue {
  user: User | null;
  status: "loading" | "ready" | "error";
  error: string | null;
  /** Replace the cached user after a profile change. */
  setUser: (user: User) => void;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
  isAdmin: boolean;
  /** Officers and admins create assessments, refer, decline and use the WhatsApp simulator. */
  canWork: boolean;
  canManage: boolean;
  hasRole: (...roles: Role[]) => boolean;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [status, setStatus] = useState<SessionValue["status"]>("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const u = await sessionApi.current();
      if (!u) {
        redirectToLogin();
        return;
      }
      setUserState(u);
      setError(null);
      setStatus("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    let live = true;
    sessionApi.current().then(
      (u) => {
        if (!live) return;
        if (!u) return redirectToLogin();
        setUserState(u);
        setStatus("ready");
      },
      (e: unknown) => {
        if (!live) return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      },
    );
    return () => {
      live = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await sessionApi.signOut();
    } finally {
      // A full navigation on purpose: nothing from the signed-out session stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    }
  }, []);

  const value = useMemo<SessionValue>(() => {
    const role = user?.role;
    return {
      user,
      status,
      error,
      setUser: setUserState,
      reload: load,
      signOut,
      isAdmin: role === "admin",
      canWork: role === "admin" || role === "officer",
      canManage: role === "admin",
      hasRole: (...roles: Role[]) => (role ? roles.includes(role) : false),
    };
  }, [user, status, error, load, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>.");
  return ctx;
}

/** Approve and disburse are limited by amount; the API's `permissions` is the authority. */
export function isMoneyAction(action: DecisionAction) {
  return action === "approve" || action === "disburse";
}
