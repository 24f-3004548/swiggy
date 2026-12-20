import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { MarketplaceProvider } from "@/components/marketplace/marketplace-provider";
import { PoolsProvider } from "@/components/pools/pools-provider";
import { SessionProvider } from "@/components/session/session-provider";
import { AppShell } from "@/components/shell/app-shell";
import "@/styles/globals.css";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Swiggy Quad", template: "%s · Swiggy Quad" },
  description: "Campus food with shared pickup hubs and pooled delivery. Demo prototype.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${geist.variable} antialiased`}>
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
