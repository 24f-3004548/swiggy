"use client";

import { Avatar, characterFor } from "@/components/ui/avatar";
import { useMyAvatar } from "@/components/use-my-avatar";

type Props = { poolId: string; participants: number; capacity: number; joined: boolean; size?: "sm" | "lg" };

/**
 * Seats as illustrated characters, with open spots outlined. The viewer's seat
 * shows their own character, ringed in orange. Other students stay anonymous:
 * their characters come from the pool and seat number, never from an account,
 * so nobody can be recognised across pools.
 */
export function ParticipantStack({ poolId, participants, capacity, joined, size = "sm" }: Props) {
  const mine = useMyAvatar();
  const px = size === "lg" ? 44 : 28;
  const filled = Math.min(participants, capacity);
  const label = `${participants} of ${capacity} spots filled${joined ? ", including you" : ""}`;
  return (
    <ul aria-label={label} className={`flex flex-wrap ${size === "lg" ? "gap-2" : "-space-x-1.5"}`}>
      {Array.from({ length: capacity }, (_, index) => {
        const taken = index < filled;
        // The viewer is shown as the last filled seat.
        const you = joined && index === filled - 1;
        const character = you && mine !== null ? mine : characterFor(`${poolId}:${index}`);
        return (
          <li
            // Keyed by seat state so a newly taken seat animates in.
            key={`${index}-${taken ? (you ? "you" : "in") : "open"}`}
            aria-hidden="true"
            className={`flex items-center justify-center rounded-full ${
              taken
                ? `seat-in bg-background ring-2 ${you ? "ring-brand" : "ring-background"}`
                : "border border-dashed border-border-strong bg-background"
            }`}
            style={{ width: px, height: px, ...(taken ? { animationDelay: `${Math.min(index, 6) * 30}ms` } : {}) }}
          >
            {taken ? <Avatar index={character} size={px} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
