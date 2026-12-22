import Link from "next/link";
import { QuadBag } from "@/components/shell/wordmark";

export default function NotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <QuadBag className="h-12 w-auto" />
      <h1 className="mt-2 text-2xl font-bold tracking-tight">This page isn&apos;t on the menu</h1>
      <p className="max-w-sm text-[15px] text-secondary">The link may be old, or the page moved.</p>
      <Link
        href="/"
        className="mt-2 inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85"
      >
        Back to Home
      </Link>
    </div>
  );
}
