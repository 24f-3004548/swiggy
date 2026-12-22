"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const ADMIN_OPS_LINKS = [
  { href: "/admin/campuses", label: "Campuses" },
  { href: "/admin/hubs", label: "Hubs" },
  { href: "/admin/restaurants", label: "Restaurants" },
  { href: "/admin/fees", label: "Fee rules" },
  { href: "/admin/flags", label: "Feature flags" },
  { href: "/admin/capacity", label: "Capacity" },
  { href: "/admin/incidents", label: "Incidents" },
  { href: "/admin/moderation-link", label: "Moderation" },
  { href: "/admin/audit", label: "Audit log" },
] as const;

/** Sub-navigation across admin operations pages. */
export function AdminOpsNav() {
  const pathname = usePathname();
  const links = [{ href: "/admin", label: "Dashboard" }, ...ADMIN_OPS_LINKS];
  return (
    <nav aria-label="Admin operations" className="-mx-4 mt-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1 border-b border-border sm:w-auto sm:flex-wrap">
        {links.map((l) => {
          const current = pathname === l.href;
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={current ? "page" : undefined}
                className={`inline-flex h-11 items-center border-b-2 px-3 text-[15px] whitespace-nowrap ${
                  current ? "border-foreground font-semibold" : "border-transparent text-secondary hover:text-foreground"
                }`}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The "Operations" section on the campus dashboard. */
export function AdminOpsLinks() {
  return (
    <nav aria-labelledby="admin-ops-heading" className="mt-6 rounded-2xl border border-border p-4">
      <h2 id="admin-ops-heading" className="text-lg font-semibold tracking-tight">
        Operations
      </h2>
      <ul className="mt-2 flex flex-wrap gap-2">
        {ADMIN_OPS_LINKS.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className="inline-flex h-11 items-center rounded-full border border-border px-4 text-[15px] hover:border-foreground"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
