/**
 * What this deployment can do, so the UI can choose demo or account flows
 * without probing each route. Public; reveals configuration presence only,
 * never values.
 *
 *   GET /api/capabilities → Capabilities
 */
export type Capabilities = {
  /** True when Supabase accounts are configured on this server. */
  accountMode: boolean;
  providers: {
    sarvam: "configured" | "unconfigured";
    /** "available" means per-student Swiggy connections can be made; each student must still sign in. */
    swiggy: "available" | "unavailable";
  };
  /** Realtime is an optional enhancement; polling always works. */
  realtime: "optional";
  demo: { scenarioVersion: number };
};
