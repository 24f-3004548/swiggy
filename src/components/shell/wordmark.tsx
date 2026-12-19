import Link from "next/link";

export function Wordmark() {
  return (
    <Link
      href="/"
      className="inline-flex items-baseline gap-0.5 text-xl font-semibold tracking-tight text-foreground"
      aria-label="Swiggy Quad home"
    >
      Quad
      <span aria-hidden="true" className="size-1.5 rounded-[2px] bg-brand" />
    </Link>
  );
}
