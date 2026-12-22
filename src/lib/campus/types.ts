/**
 * Institution, campus and location contract (TISS cycle). Worker B owns
 * these definitions.
 *
 * Institution → Campus → Pickup hub. Hub ids are globally unique and prefixed
 * by campus, so the two TISS Main Gates never collide.
 *
 * Location rules:
 * - Coordinates exist only at campus level, as a reference for discovery
 *   (e.g. provider restaurant search). They are never a delivery point.
 * - Pickup hubs carry no coordinates until a point is individually verified.
 *   Proposed hubs are names only, with no claim that they accept deliveries.
 * - Student GPS is never collected.
 */

export type Institution = {
  id: string;
  name: string;
  fullName: string;
  city: string;
  timezone: "Asia/Kolkata";
};

/**
 * - "verified": two independent public sources agree within 200 m.
 * - "single_source": one public source, consistent with the official description.
 * - "unverified": no usable public source.
 */
export type LocationVerification = "verified" | "single_source" | "unverified";

export type LocationSource = {
  /** e.g. "OpenStreetMap", "Wikipedia (Wikidata)", "TISS official location map". */
  name: string;
  url: string;
  /** e.g. "way 302858264 (centroid)". */
  reference: string;
  latitude: number | null;
  longitude: number | null;
};

export type CampusLocation = {
  /** Campus-level reference point, never a gate or delivery point. */
  latitude: number;
  longitude: number;
  precision: "campus";
  /** Human-readable address as published by the institution. */
  address: string;
  verification: LocationVerification;
  /** ISO date the sources were last checked. */
  checkedAt: string;
  sources: LocationSource[];
  note: string;
};

export type HubLocation = {
  /** "proposed": a named pickup point with no verified coordinates or delivery acceptance. */
  status: "proposed" | "verified";
  latitude: number | null;
  longitude: number | null;
};

export type CampusSummary = {
  id: string;
  institutionId: string | null;
  name: string;
  shortName: string;
  officialName: string | null;
  simulated: boolean;
  location: CampusLocation | null;
  hubs: { id: string; name: string; proposed: boolean }[];
};
