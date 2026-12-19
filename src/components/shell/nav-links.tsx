"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, MapPin, type LucideIcon } from "lucide-react";

type Destination = { href: string; label: string; shortLabel: string; icon: LucideIcon };

// Only destinations that work today. Add routes here as they ship.
const DESTINATIONS: readonly Destination[] = [
  { href: "/", label: "Home", shortLabel: "Home", icon: House },
  { href: "/onboarding", label: "Campus and hub", shortLabel: "Campus", icon: MapPin },
];

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
}

export function SidebarNav() {
  const isActive = useIsActive();
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-1">
        {DESTINATIONS.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors ${
                  active
                    ? "bg-surface font-semibold text-foreground"
                    : "text-secondary hover:bg-elevated hover:text-foreground"
                }`}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.25 : 1.75} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function BottomNav() {
  const isActive = useIsActive();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto flex h-(--nav-height) max-w-md items-stretch">
        {DESTINATIONS.map(({ href, shortLabel, icon: Icon }) => {
          const active = isActive(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-full flex-col items-center justify-center gap-1 text-xs transition-colors active:bg-surface ${
                  active ? "font-semibold text-foreground" : "text-secondary"
                }`}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.25 : 1.75} />
                {shortLabel}
                <span
                  aria-hidden="true"
                  className={`h-0.5 w-5 rounded-full ${active ? "bg-brand" : "bg-transparent"}`}
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
