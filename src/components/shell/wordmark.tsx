import Link from "next/link";

/**
 * The Quad mark: a smiling takeaway handbag. Original artwork, drawn inline so
 * it stays crisp at any size. The body and handle use the brand orange in both
 * themes; the smile is an ink stroke on the orange, so it reads on light and
 * dark backgrounds alike. Simplified so it still reads as a favicon at 16 px.
 * Same geometry as public/quad-bag.svg and src/app/icon.svg.
 */
export function QuadBag({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="7 4 34 39.5" aria-hidden="true" focusable="false" className={className}>
      <path d="M17.5 17v-3.5a6.5 6.5 0 0 1 13 0V17" fill="none" stroke="#FC8019" strokeWidth="4.2" strokeLinecap="round" />
      <path
        d="M13.4 15.5h21.2q2.3 0 2.6 2.3l2.4 20.8q.4 3.4-3 3.4H11.4q-3.4 0-3-3.4l2.4-20.8q.3-2.3 2.6-2.3z"
        fill="#FC8019"
      />
      <path d="M17.5 27.5q6.5 7 13 0" fill="none" stroke="#141414" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The bag followed by “Swiggy Quad” in live text, on one baseline and with no
 * container. “Swiggy” is brand orange; “Quad” follows the foreground colour,
 * so it is near-black in the light theme and white in the dark theme.
 */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="Swiggy Quad home"
      className={`press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg text-[15px] leading-none font-bold tracking-[-0.03em] whitespace-nowrap min-[400px]:gap-2 min-[400px]:text-[17px] lg:text-[19px] ${className}`}
    >
      <QuadBag className="h-[22px] w-auto min-[400px]:h-[26px] lg:h-7" />
      <span className="translate-y-px">
        <span className="text-[#FC8019] dark:text-brand">Swiggy</span> <span className="text-foreground">Quad</span>
      </span>
    </Link>
  );
}
