import type { ReactNode } from "react";
import { HubSwitcher } from "./hub-switcher";
import { BottomNav, SidebarNav } from "./nav-links";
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

      <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh flex-col border-r border-border px-4 py-5 lg:flex">
          <div className="px-3">
            <Wordmark />
          </div>
          <div className="mt-8">
            <SidebarNav />
          </div>
          <p className="mt-auto px-3 text-[13px] leading-snug text-secondary">
            Demo mode. Restaurants, pools and prices are simulated. Nothing is ordered or charged.
          </p>
        </aside>

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-20 border-b border-border bg-background">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
              <div className="lg:hidden">
                <Wordmark />
              </div>
              <div className="flex min-w-0 justify-end lg:flex-1 lg:justify-start">
                <HubSwitcher />
              </div>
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
