const DAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
const DATE_TIME = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "Tue, 23 Dec · 12:30 pm – 1:30 pm". Host-set times, never a guarantee. */
export function formatMealTime(startsAt: string, endsAt: string) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  return `${DAY.format(start)} · ${TIME.format(start)} – ${TIME.format(end)}`;
}

export function formatDateTime(iso: string) {
  return DATE_TIME.format(new Date(iso));
}

export function seatsLabel(seatsLeft: number) {
  return seatsLeft === 1 ? "1 seat left" : `${seatsLeft} seats left`;
}

export function memberLabel(count: number | null) {
  if (count === null) return "Fewer than 3 members";
  return `${new Intl.NumberFormat("en-IN").format(count)} members`;
}
