/**
 * The only location ever sent to Swiggy: a campus-level reference point with
 * public sources ("verified" or "single_source"). Never a student's position,
 * a gate or a pickup hub.
 */
import { DEMO_CAMPUSES, findCampus, type Campus } from "@/lib/demo/fixture";
import type { DiscoveryLocation } from "./types";

function toDiscovery(campus: Campus): DiscoveryLocation | null {
  const location = campus.location;
  if (!location) return null;
  if (location.verification !== "verified" && location.verification !== "single_source") return null;
  if (!Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return null;
  return {
    campusId: campus.id,
    label: campus.name,
    latitude: location.latitude,
    longitude: location.longitude,
    precision: "campus",
    verification: location.verification,
  };
}

/** The discovery location for a campus, or null when it has no usable public reference point. */
export function discoveryLocation(campusId: string, campuses: readonly Campus[] = DEMO_CAMPUSES): DiscoveryLocation | null {
  const campus = campuses === DEMO_CAMPUSES ? findCampus(campusId) : campuses.find((entry) => entry.id === campusId);
  return campus ? toDiscovery(campus) : null;
}

/** The discovery location for the campus that owns a pickup hub. */
export function discoveryLocationForHub(hubId: string, campuses: readonly Campus[] = DEMO_CAMPUSES): DiscoveryLocation | null {
  const campus = campuses.find((entry) => entry.hubs.some((hub) => hub.id === hubId));
  return campus ? toDiscovery(campus) : null;
}
