"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { Activity, CircleUserRound, Receipt, House, MapPin, Search, ShoppingBag, UsersRound, type LucideIcon } from "lucide-react";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";

type Destination = {
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  /** Sidebar only; the bottom bar keeps four destinations. */
  desktopOnly?: boolean;
};

// Only destinations that work today. Pulse is reached from Home and Pools on mobile.
const DESTINATIONS: readonly Destination[] = [
  { href: "/", label: "Home", shortLabel: "Home", icon: House },
  { href: "/explore", label: "Explore", shortLabel: "Explore", icon: Search },
  { href: "/pools", label: "Pools", shortLabel: "Pools", icon: UsersRound },
  { href: "/cart", label: "Cart", shortLabel: "Cart", icon: ShoppingBag },
  { href: "/login", label: "Account", shortLabel: "Account", icon: CircleUserRound },
  { href: "/orders", label: "Orders", shortLabel: "Orders", icon: Receipt, desktopOnly: true },
  { href: "/pulse", label: "Campus Pulse", shortLabel: "Pulse", icon: Activity, desktopOnly: true },
  { href: "/onboarding", label: "Campus and hub", shortLabel: "Campus", icon: MapPin, desktopOnly: true },
];

type IsActive = (href: string) => boolean;

// Before the pathname is known (prerender of dynamic routes), nothing is marked current.
const NONE_ACTIVE: IsActive = () => false;

function useIsActive(): IsActive {
  const pathname = usePathname();
  return (href) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
}

function useCartCount() {
  const { cart } = useMarketplace();
  return cart.status === "ready" ? cart.itemCount : 0;
}

function CountBadge({ count, className = "" }: { count: number; className?: string }) {
  if (count === 0) return null;
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-white tabular-nums ${className}`}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

function cartLabel(count: number) {
  return count === 0 ? undefined : `Cart, ${count} ${count === 1 ? "item" : "items"}`;
}

export function SidebarNav() {
  return (
    <Suspense fallback={<SidebarList isActive={NONE_ACTIVE} />}>
      <SidebarWithPath />
    </Suspense>
  );
}

function SidebarWithPath() {
  return <SidebarList isActive={useIsActive()} />;
}

function SidebarList({ isActive }: { isActive: IsActive }) {
  const cartCount = useCartCount();
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-1">
        {DESTINATIONS.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          const isCart = href === "/cart";
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={isCart ? cartLabel(cartCount) : undefined}
                className={`flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors ${
                  active
                    ? "bg-surface font-semibold text-foreground"
                    : "text-secondary hover:bg-elevated hover:text-foreground"
                }`}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.25 : 1.75} />
                {label}
                {isCart ? <CountBadge count={cartCount} className="ml-auto" /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function BottomNav() {
  return (
    <Suspense fallback={<BottomList isActive={NONE_ACTIVE} />}>
      <BottomWithPath />
    </Suspense>
  );
}

function BottomWithPath() {
  return <BottomList isActive={useIsActive()} />;
}

function BottomList({ isActive }: { isActive: IsActive }) {
  const cartCount = useCartCount();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto flex h-(--nav-height) max-w-md items-stretch">
        {DESTINATIONS.filter((d) => !d.desktopOnly).map(({ href, shortLabel, icon: Icon }) => {
          const active = isActive(href);
          const isCart = href === "/cart";
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={isCart ? cartLabel(cartCount) : undefined}
                className={`relative flex h-full flex-col items-center justify-center gap-1 text-xs transition-colors active:bg-surface ${
                  active ? "font-semibold text-foreground" : "text-secondary"
                }`}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.25 : 1.75} />
                {isCart ? (
                  <CountBadge count={cartCount} className="absolute top-1.5 left-1/2 ml-1.5" />
                ) : null}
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
