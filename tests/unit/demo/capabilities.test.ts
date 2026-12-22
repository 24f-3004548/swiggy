import { describe, expect, it } from "vitest";
import { capabilitiesFrom } from "../../../src/lib/capabilities/capabilities";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("capabilitiesFrom", () => {
  it("reports a credential-free demo deployment", () => {
    expect(capabilitiesFrom({}, false)).toEqual({
      accountMode: false,
      providers: { sarvam: "unconfigured", swiggy: "unavailable" },
      realtime: "optional",
      demo: { scenarioVersion: 1 },
    });
  });

  it("needs accounts and a valid token key for Swiggy", () => {
    expect(capabilitiesFrom({ SWIGGY_TOKEN_KEY: KEY }, false).providers.swiggy).toBe("unavailable");
    expect(capabilitiesFrom({ SWIGGY_TOKEN_KEY: "short" }, true).providers.swiggy).toBe("unavailable");
    expect(capabilitiesFrom({ SWIGGY_TOKEN_KEY: KEY }, true).providers.swiggy).toBe("available");
  });

  it("never echoes configuration values", () => {
    const text = JSON.stringify(capabilitiesFrom({ SARVAM_API_KEY: "sk_secret_value", SWIGGY_TOKEN_KEY: KEY }, true));
    expect(text).not.toContain("sk_secret_value");
    expect(text).not.toContain(KEY);
  });
});
