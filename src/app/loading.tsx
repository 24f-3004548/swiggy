import { QuadBag } from "@/components/shell/wordmark";

/** Branded route loading state. Reserves the page area so content doesn't jump. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 px-4">
      <QuadBag className="h-10 w-auto motion-safe:animate-pulse" />
      <span className="text-sm text-secondary">Loading…</span>
    </div>
  );
}
