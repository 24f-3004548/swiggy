/**
 * Campus and hub labels. TISS Mumbai has two campuses that both have a
 * "Main Gate", so a hub is always shown with its campus: "Main Campus · Main Gate".
 */
import { DEMO_CAMPUSES, type Campus, type Hub } from "@/lib/demo/fixture";

type CampusLike = Pick<Campus, "id" | "name"> & { shortName?: string; institutionId?: string };

/** The default competition pickup point (Worker B's ids). */
export const TISS_DEFAULT = { campusId: "tiss-main", hubId: "tiss-main-gate" } as const;

export function campusShortName(campus: CampusLike): string {
  return campus.shortName ?? campus.name;
}

/** "Main Campus · Main Gate". Single-campus fixtures keep the bare hub name. */
export function hubLabel(campus: CampusLike | undefined, hub: Pick<Hub, "name">): string {
  if (!campus?.institutionId) return hub.name;
  return `${campusShortName(campus)} · ${hub.name}`;
}

/** Looks up a hub anywhere, with its campus, for labelling. */
export function locateHub(hubId: string): { campus: Campus; hub: Hub } | null {
  for (const campus of DEMO_CAMPUSES) {
    const hub = campus.hubs.find((h) => h.id === hubId);
    if (hub) return { campus, hub };
  }
  return null;
}

/** Label for a hub id, falling back to the id's hub name when unknown. */
export function hubLabelById(hubId: string): string {
  const found = locateHub(hubId);
  return found ? hubLabel(found.campus, found.hub) : hubId;
}
