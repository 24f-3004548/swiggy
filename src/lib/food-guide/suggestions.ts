import type { GuideSuggestion } from "./types";

/** Starter prompts by time of day in India (UTC+5:30). Each one parses with the rules engine. */
export function suggestionsFor(now: Date): GuideSuggestion[] {
  const hour = (now.getUTCHours() + 5 + Math.floor((now.getUTCMinutes() + 30) / 60)) % 24;
  const timely: GuideSuggestion =
    hour >= 6 && hour < 11
      ? { label: "South Indian breakfast", query: "South Indian breakfast under ₹120" }
      : hour >= 11 && hour < 16
        ? { label: "Filling lunch under ₹150", query: "Find something filling under ₹150" }
        : hour >= 16 && hour < 20
          ? { label: "Chai and snacks", query: "Chai or snacks under ₹100" }
          : { label: "Late-night spicy", query: "Bhai 150 ke andar kuch spicy bata" };
  return [
    timely,
    { label: "Vegetarian under ₹200", query: "Show vegetarian meals under ₹200" },
    { label: "Pool with ₹0 delivery", query: "Find me a pool with zero delivery" },
    { label: "With my roommate", query: "What can I order with my roommate?" },
    { label: "High protein", query: "Something high protein" },
    { label: "Momos", query: "Momos under ₹150" },
  ];
}
