import { UserRound } from "lucide-react";

type Props = { participants: number; capacity: number; joined: boolean; size?: "sm" | "lg" };

/**
 * Anonymous seats: filled for members, outlined for open spots. The viewer's
 * seat is the only one marked. No names, initials or avatars of other students.
 */
export function ParticipantStack({ participants, capacity, joined, size = "sm" }: Props) {
  const seat = size === "lg" ? "size-11" : "size-6";
  const icon = size === "lg" ? "size-5" : "size-3.5";
  const filled = Math.min(participants, capacity);
  const label = `${participants} of ${capacity} spots filled${joined ? ", including you" : ""}`;
  return (
    <ul aria-label={label} className={`flex flex-wrap ${size === "lg" ? "gap-2" : "gap-1"}`}>
      {Array.from({ length: capacity }, (_, index) => {
        const taken = index < filled;
        // The viewer is shown as the last filled seat.
        const you = joined && index === filled - 1;
        return (
          <li
            // Keyed by seat state so a newly taken seat animates in.
            key={`${index}-${taken ? (you ? "you" : "in") : "open"}`}
            aria-hidden="true"
            className={`flex ${seat} items-center justify-center rounded-full ${
              taken
                ? you
                  ? "seat-in bg-brand text-white"
                  : "seat-in bg-foreground text-background"
                : "border border-dashed border-border-strong text-transparent"
            }`}
            style={taken ? { animationDelay: `${Math.min(index, 6) * 30}ms` } : undefined}
          >
            {taken ? <UserRound className={icon} strokeWidth={2} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
