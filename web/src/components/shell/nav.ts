import { Building2, CirclePlus, History, LayoutDashboard, MessageCircle, Settings, Table2, UserRound, Users, type LucideIcon } from "lucide-react";

import type { Role } from "@/lib/types";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Roles that see the item; absent means everyone. */
  roles?: Role[];
}

export const WORKSPACE_NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/applications", label: "Applications", icon: Table2 },
  { href: "/merchants", label: "Merchants", icon: Building2 },
  { href: "/assess", label: "New assessment", icon: CirclePlus, roles: ["admin", "officer"] },
  { href: "/whatsapp", label: "WhatsApp", icon: MessageCircle },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/team", label: "Team", icon: Users, roles: ["admin"] },
  { href: "/activity", label: "Activity log", icon: History, roles: ["admin"] },
  { href: "/settings", label: "Settings", icon: Settings },
];

export const ACCOUNT_NAV: NavItem[] = [{ href: "/profile", label: "Profile", icon: UserRound }];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function visible(items: NavItem[], role: Role | undefined) {
  return items.filter((i) => !i.roles || (role && i.roles.includes(role)));
}

/** Section and page label for the breadcrumb, from the first path segment. */
export function sectionFor(pathname: string): { section: string; item: NavItem | null } {
  for (const [section, items] of [
    ["Workspace", WORKSPACE_NAV],
    ["Admin", ADMIN_NAV],
    ["Account", ACCOUNT_NAV],
  ] as const) {
    const item = items.find((i) => isActive(pathname, i.href));
    if (item) return { section, item };
  }
  return { section: "Workspace", item: null };
}
