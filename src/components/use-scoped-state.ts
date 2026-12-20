"use client";

import { useCallback, useState } from "react";

/**
 * State that belongs to one scope (such as mode and hub). Reads from another
 * scope return `initial`, and writes are tagged with the scope current when
 * the setter was created, so late responses for a previous scope are ignored.
 * This resets per scope without remounting the tree below.
 */
export function useScopedState<T>(scope: string, initial: T) {
  const [stored, setStored] = useState<{ scope: string; value: T }>({ scope, value: initial });
  const value = stored.scope === scope ? stored.value : initial;
  const set = useCallback(
    (next: T | ((current: T) => T)) =>
      setStored((prev) => {
        const current = prev.scope === scope ? prev.value : initial;
        return {
          scope,
          value: typeof next === "function" ? (next as (current: T) => T)(current) : next,
        };
      }),
    // `initial` is a module constant at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope],
  );
  return [value, set] as const;
}
