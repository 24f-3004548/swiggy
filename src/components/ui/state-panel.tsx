import Link from "next/link";
import type { ReactNode } from "react";
import { Artifact, type ArtifactName } from "@/components/artifacts/artifact";

type Action = { label: string; href: string } | { label: string; onClick: () => void };

type Props = {
  title: string;
  body?: ReactNode;
  action?: Action;
  secondary?: Action;
  tone?: "neutral" | "error";
  headingLevel?: 1 | 2;
  /** A small campus illustration above the title, for empty states. */
  artifact?: ArtifactName;
  /** Any other decorative illustration, such as a mascot. Takes precedence over `artifact`. */
  illustration?: ReactNode;
};

function ActionControl({ action, primary }: { action: Action; primary: boolean }) {
  const className = primary
    ? "inline-flex h-11 items-center rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
    : "inline-flex h-11 items-center px-1 text-[15px] font-medium underline underline-offset-4 hover:text-secondary";
  return "href" in action ? (
    <Link href={action.href} className={className}>
      {action.label}
    </Link>
  ) : (
    <button type="button" onClick={action.onClick} className={className}>
      {action.label}
    </button>
  );
}

/** Empty, error and recovery states with one clear next step. */
export function StatePanel({ title, body, action, secondary, tone = "neutral", headingLevel = 2, artifact, illustration }: Props) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section
      role={tone === "error" ? "alert" : undefined}
      className="max-w-xl rounded-2xl border border-border p-6 sm:p-8"
    >
      {illustration ? (
        <div className="mb-4">{illustration}</div>
      ) : artifact ? (
        <Artifact name={artifact} size={72} className="mb-4" />
      ) : null}
      <Heading className="text-xl font-semibold tracking-tight">{title}</Heading>
      {body ? <div className="mt-2 text-[15px] leading-relaxed text-secondary">{body}</div> : null}
      {action || secondary ? (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          {action ? <ActionControl action={action} primary /> : null}
          {secondary ? <ActionControl action={secondary} primary={false} /> : null}
        </div>
      ) : null}
    </section>
  );
}
