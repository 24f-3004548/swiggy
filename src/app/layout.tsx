import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { MarketplaceProvider } from "@/components/marketplace/marketplace-provider";
import { PoolsProvider } from "@/components/pools/pools-provider";
import { SessionProvider } from "@/components/session/session-provider";
import { AppShell } from "@/components/shell/app-shell";
import { THEME_BOOT_SCRIPT } from "@/lib/client/theme";
import "@/styles/globals.css";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Swiggy Quad", template: "%s · Swiggy Quad" },
  description: "Campus food with shared pickup hubs and pooled delivery. Independent competition prototype.",
  applicationName: "Swiggy Quad",
  appleWebApp: { title: "Quad", capable: true, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#101113" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The boot script sets data-theme before paint, so React must not flag it as a mismatch.
    <html lang="en-IN" className={`${geist.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh font-sans">
        <SessionProvider>
          <PoolsProvider>
            <MarketplaceProvider>
              <AppShell>{children}</AppShell>
            </MarketplaceProvider>
          </PoolsProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
