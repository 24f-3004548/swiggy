"use client";

import { usePathname, useRouter } from "next/navigation";
import { Search } from "lucide-react";

/** Desktop shortcut into Explore. Explore has its own field, so this hides there. */
export function HeaderSearch() {
  const router = useRouter();
  const pathname = usePathname();
  if (pathname.startsWith("/explore") || pathname.startsWith("/onboarding")) return null;

  return (
    <form
      role="search"
      className="relative hidden w-full max-w-sm md:block"
      onSubmit={(event) => {
        event.preventDefault();
        const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
        router.push(q ? `/explore?q=${encodeURIComponent(q)}` : "/explore");
      }}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-secondary"
      />
      <input
        type="search"
        name="q"
        aria-label="Search dishes and restaurants"
        placeholder="Search dishes and restaurants"
        className="h-11 w-full rounded-xl border border-border bg-elevated pr-3 pl-9 text-[15px] placeholder:text-secondary hover:border-border-strong focus:border-foreground focus:bg-background focus:outline-none"
      />
    </form>
  );
}
