import { DEMO_CAMPUS } from "@/lib/demo/fixture";
import { parseStoredPreferences, PREFERENCES_STORAGE_KEY, serializePreferences } from "@/lib/demo/preferences";

const KEY = "quad:demo-tab";

export function demoTab() {
  try {
    return typeof window !== "undefined" && sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function switchDemo(enable: boolean) {
  if (enable) {
    const saved = parseStoredPreferences(localStorage.getItem(PREFERENCES_STORAGE_KEY));
    const previous = saved.status === "ready" ? saved.preferences : { dietary: null, budgetPaise: null };
    sessionStorage.setItem(KEY, "1");
    try {
      localStorage.setItem(PREFERENCES_STORAGE_KEY, serializePreferences({
        ...previous, campusId: DEMO_CAMPUS.id, hubId: "gate-2",
      }));
    } catch (error) {
      sessionStorage.removeItem(KEY);
      throw error;
    }
  } else {
    sessionStorage.removeItem(KEY);
  }
  // Reload to drop provider state and active subscriptions from the previous mode.
  window.location.assign(enable ? "/explore" : "/login");
}
