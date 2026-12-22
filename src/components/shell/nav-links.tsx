"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { ShoppingBag } from "lucide-react";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { ProfileAvatar } from "@/components/profile/profile-avatar";
import { useIdentity } from "@/components/profile/use-identity";
import { BOTTOM_BAR, CAMPUS, PERSONAL, PRIMARY, isActivePath, toolsFor, type Destination } from "./destinations";

type IsActive = (href: string) => boolean;

// Before the pathname is known (prerender of dynamic routes), nothing is marked current.
const NONE_ACTIVE: IsActive = () => false;

function useIsActive(): IsActive {
  const pathname = usePathname();
  return (href) => isActivePath(pathname, href);
}

function useCartCount() {
  const { cart } = useMarketplace();
  return cart.status === "ready" ? cart.itemCount : 0;
}

function CountBadge({ count, className = "" }: { count: number; className?: string }) {
  if (count === 0) return null;
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-[#141414] tabular-nums ${className}`}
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

/**
 * Primary destinations, then Campus and Personal. Operator consoles appear in
 * a Tools group only for signed-in accounts holding the matching role; the
 * browser demo lists them in the profile menu instead.
 */
function SidebarList({ isActive }: { isActive: IsActive }) {
  const { roles } = useIdentity();
  const tools = toolsFor(roles);
  const groups: { id: string; title: string | null; items: readonly Destination[] }[] = [
    { id: "primary", title: null, items: PRIMARY },
    { id: "campus", title: "Campus", items: CAMPUS },
    { id: "personal", title: "Personal", items: PERSONAL },
    ...(tools.length ? [{ id: "tools", title: "Tools", items: tools }] : []),
  ];
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groups.map(({ id, title, items }) => {
        if (!title) return <SidebarLinks key={id} items={items} isActive={isActive} />;
        const headingId = `nav-${id}`;
        return (
          <section key={id} aria-labelledby={headingId}>
            <h2 id={headingId} className="px-3 pb-1 text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">
              {title}
            </h2>
            <SidebarLinks items={items} isActive={isActive} />
          </section>
        );
      })}
    </nav>
  );
}

function SidebarLinks({ items, isActive }: { items: readonly Destination[]; isActive: IsActive }) {
  return (
    <ul className="flex flex-col">
      {items.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`relative flex h-10 items-center gap-3 rounded-lg px-3 text-[14.5px] transition-colors ${
                active ? "font-semibold text-foreground" : "text-secondary hover:bg-surface hover:text-foreground"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-full ${active ? "bg-brand" : "bg-transparent"}`}
              />
              <Icon aria-hidden="true" className={`size-[18px] ${active ? "text-foreground" : ""}`} strokeWidth={active ? 2.25 : 1.75} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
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

const TAB =
  "relative flex h-full flex-col items-center justify-center gap-1 text-xs transition-colors active:bg-surface";

/** Home, Explore, Food Guide, Pools and Profile. The cart lives in the header. */
function BottomList({ isActive }: { isActive: IsActive }) {
  const { avatar, name, mode } = useIdentity();
  const profileActive = isActive("/settings");
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] lg:hidden"
    >
      <ul className="mx-auto flex h-(--nav-height) max-w-md items-stretch">
        {BOTTOM_BAR.map(({ href, shortLabel, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`${TAB} ${active ? "font-semibold text-foreground" : "text-secondary"}`}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.25 : 1.75} />
                {shortLabel ?? label}
                <span aria-hidden="true" className={`h-0.5 w-5 rounded-full ${active ? "bg-brand" : "bg-transparent"}`} />
              </Link>
            </li>
          );
        })}
        <li className="flex-1">
          <Link
            href="/settings"
            aria-current={profileActive ? "page" : undefined}
            className={`${TAB} ${profileActive ? "font-semibold text-foreground" : "text-secondary"}`}
          >
            {mode === "loading" ? (
              <span aria-hidden="true" className="size-[22px] rounded-full bg-surface" />
            ) : (
              <ProfileAvatar
                index={avatar}
                name={name}
                size={22}
                className={profileActive ? "ring-2 ring-foreground" : "ring-1 ring-border-strong"}
              />
            )}
            Profile
            <span aria-hidden="true" className={`h-0.5 w-5 rounded-full ${profileActive ? "bg-brand" : "bg-transparent"}`} />
          </Link>
        </li>
      </ul>
    </nav>
  );
}

/** Header cart shortcut with the item count, at every width. */
export function HeaderCart() {
  const count = useCartCount();
  return (
    <Link
      href="/cart"
      aria-label={cartLabel(count) ?? "Cart"}
      className="relative flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-surface active:bg-surface"
    >
      <ShoppingBag aria-hidden="true" className="size-5" />
      <CountBadge count={count} className="absolute top-0.5 right-0" />
    </Link>
  );
}
