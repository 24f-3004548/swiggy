import { Avatar } from "@/components/ui/avatar";
import { initials } from "./use-identity";

/** The viewer's original character, or their initials until it is known. */
export function ProfileAvatar({ index, name, size = 36, className = "" }: { index: number | null; name: string; size?: number; className?: string }) {
  if (index !== null) return <Avatar index={index} size={size} className={className} />;
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      className={`flex shrink-0 items-center justify-center rounded-full bg-border font-semibold text-secondary ${className}`}
    >
      {initials(name)}
    </span>
  );
}
