import { TISS_SCENARIO_VERSION } from "@/lib/demo/tiss-scenario";
import { getSarvamConfig } from "@/lib/sarvam/client";
import { getTokenKey } from "@/lib/swiggy/crypto";
import type { Capabilities } from "./types";

export function capabilitiesFrom(env: Record<string, string | undefined>, accountMode: boolean): Capabilities {
  return {
    accountMode,
    providers: {
      sarvam: getSarvamConfig(env) ? "configured" : "unconfigured",
      // Swiggy discovery needs a signed-in Quad account and the token key.
      swiggy: accountMode && getTokenKey(env) ? "available" : "unavailable",
    },
    realtime: "optional",
    demo: { scenarioVersion: TISS_SCENARIO_VERSION },
  };
}
