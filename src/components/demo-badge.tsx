type Props = { label?: string; className?: string };

/** Marks simulated content. Text, not color alone, carries the meaning. */
export function DemoBadge({ label = "Simulated", className = "" }: Props) {
  return (
    <span
      className={`inline-flex items-center rounded-md border border-border-strong bg-elevated px-1.5 py-0.5 text-xs font-medium text-secondary ${className}`}
    >
      {label}
    </span>
  );
}
