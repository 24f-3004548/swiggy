import { Suspense, type ReactNode } from "react";
import { ProfileRow } from "@/components/profile/profile-menu";
import { AccountStatus } from "./account-status";
import { HeaderSearch } from "./header-search";
import { HubSwitcher } from "./hub-switcher";
import { BottomNav, HeaderCart, SidebarNav } from "./nav-links";
import { Wordmark } from "./wordmark";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-foreground focus:px-4 focus:py-2 focus:text-background"
      >
        Skip to content
      </a>

      <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Fixed height: the nav scrolls on its own and the profile row stays at the bottom. */}
        <aside className="sticky top-0 hidden h-dvh flex-col overflow-hidden border-r border-border bg-sidebar lg:flex">
          <div className="px-5 pt-4">
            <Wordmark />
          </div>
          <div className="mt-2 px-3">
            <Suspense fallback={<div aria-hidden="true" className="h-[52px] rounded-xl bg-surface" />}>
              <HubSwitcher variant="sidebar" />
            </Suspense>
          </div>
          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
            <SidebarNav />
          </div>
          <div className="space-y-2 border-t border-border px-3 pt-3 pb-3">
            <ProfileRow />
            <AccountStatus />
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-20 border-b border-border bg-background pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
              <div className="lg:hidden">
                <Wordmark />
              </div>
              {/* The sidebar carries the campus selector on desktop. */}
              <div className="flex min-w-0 flex-1 justify-end lg:hidden">
                <Suspense fallback={<div aria-hidden="true" className="h-10 w-32 rounded-lg bg-surface" />}>
                  <HubSwitcher />
                </Suspense>
              </div>
              <div className="hidden min-w-0 md:block md:w-72 lg:w-auto lg:flex-1">
                <Suspense fallback={null}>
                  <HeaderSearch />
                </Suspense>
              </div>
              <HeaderCart />
            </div>
          </header>

          <main
            id="main"
            tabIndex={-1}
            className="flex-1 pb-[calc(var(--nav-height)+env(safe-area-inset-bottom)+2rem)] outline-none lg:pb-12"
          >
            {children}
          </main>
        </div>
      </div>

      <BottomNav />
    </>
  );
}
