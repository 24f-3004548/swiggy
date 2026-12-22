import {
  Activity,
  CircleDot,
  Compass,
  House,
  Map as MapIcon,
  Plug,
  Receipt,
  Repeat,
  Search,
  Settings,
  ShieldCheck,
  Store,
  Timer,
  UsersRound,
  UtensilsCrossed,
  Megaphone,
  ClipboardList,
  Flag,
  type LucideIcon,
} from "lucide-react";
import type { OpsRole } from "@/lib/operations/types";

export type Destination = {
  href: string;
  label: string;
  /** Bottom bar label. */
  shortLabel?: string;
  icon: LucideIcon;
};

/** Sidebar primary group. The first four (plus Profile) form the mobile bottom bar. */
export const PRIMARY: readonly Destination[] = [
  { href: "/", label: "Home", shortLabel: "Home", icon: House },
  { href: "/explore", label: "Explore", shortLabel: "Explore", icon: Search },
  { href: "/food-guide", label: "Food Guide", shortLabel: "Food Guide", icon: Compass },
  { href: "/pools", label: "Smart Pools", shortLabel: "Pools", icon: UsersRound },
  { href: "/zero-wait", label: "Zero-Wait", icon: Timer },
  { href: "/routines", label: "Routines", icon: Repeat },
];

export const CAMPUS: readonly Destination[] = [
  { href: "/dine-together", label: "DineTogether", icon: UtensilsCrossed },
  { href: "/circles", label: "Food Circles", icon: CircleDot },
  { href: "/pulse", label: "Campus Pulse", icon: Activity },
  { href: "/campus", label: "Campus Map", icon: MapIcon },
];

export const PERSONAL: readonly Destination[] = [
  { href: "/orders", label: "Orders", icon: Receipt },
  { href: "/discover", label: "Connected services", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings },
];

export const BOTTOM_BAR: readonly Destination[] = PRIMARY.slice(0, 4);

/** Everything the mobile bottom bar leaves out, listed on /settings below 1024 px. */
export const MORE_FROM_QUAD: readonly Destination[] = [
  PRIMARY[4],
  PRIMARY[5],
  PERSONAL[0],
  CAMPUS[0],
  CAMPUS[3],
  CAMPUS[1],
  CAMPUS[2],
  PERSONAL[1],
];

/** Operator consoles, shown only to the matching roles (or as demo tools). */
export const TOOLS: readonly (Destination & { roles: readonly OpsRole[] })[] = [
  { href: "/admin", label: "Admin", icon: ShieldCheck, roles: ["admin"] },
  { href: "/vendor", label: "Vendor", icon: Store, roles: ["vendor", "admin"] },
  { href: "/staff", label: "Hub staff", icon: ClipboardList, roles: ["staff", "admin"] },
  { href: "/ambassador", label: "Ambassador", icon: Megaphone, roles: ["ambassador", "admin"] },
  { href: "/moderation", label: "Moderation", icon: Flag, roles: ["moderator", "admin"] },
];

export function toolsFor(roles: readonly OpsRole[]) {
  return TOOLS.filter((tool) => tool.roles.some((role) => roles.includes(role)));
}

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
