/**
 * Display helpers for institutions, campuses and hubs. Records come from the
 * demo fixture; optional fields (institutionId, shortName, officialName,
 * proposed) are read defensively so older fixtures keep working.
 *
 * Map positions here are schematic and illustrative only. They are not
 * coordinates, distances or verified pickup spots.
 */
import { DEMO_CAMPUSES, TISS_INSTITUTION, type Campus, type Hub } from "@/lib/demo/fixture";
import { hubLabel } from "@/lib/client/campus";

export type CampusInfo = Campus;
export type HubInfo = Hub;

export type Institution = {
  id: string;
  name: string;
  detail: string;
  /** Primary institutions are listed first; secondary ones are for testing. */
  primary: boolean;
  campuses: CampusInfo[];
};

const INSTITUTION_COPY: Record<string, { name: string; detail: string }> = {
  [TISS_INSTITUTION.id]: {
    name: TISS_INSTITUTION.name,
    detail: `${TISS_INSTITUTION.fullName} · ${TISS_INSTITUTION.city}`,
  },
};

/** Official institution address. Institution-level only; never a pickup spot. */
export const TISS_ADDRESS = "Tata Institute of Social Sciences, V.N. Purav Marg, Deonar, Mumbai 400088";
export const TISS_DIRECTIONS_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(TISS_ADDRESS)}`;

export function campuses(): CampusInfo[] {
  return [...DEMO_CAMPUSES];
}

/** Institutions in display order: TISS first, then single-campus test fixtures. */
export function institutions(): Institution[] {
  const byId = new Map<string, Institution>();
  for (const campus of campuses()) {
    const id = campus.institutionId ?? campus.id;
    const existing = byId.get(id);
    if (existing) {
      existing.campuses.push(campus);
      continue;
    }
    const copy = campus.institutionId ? INSTITUTION_COPY[campus.institutionId] : undefined;
    byId.set(id, {
      id,
      name: copy?.name ?? (campus.institutionId ? campus.institutionId : campus.name),
      detail: copy?.detail ?? "Test campus for trying Quad",
      primary: Boolean(campus.institutionId),
      campuses: [campus],
    });
  }
  return [...byId.values()].sort((a, b) => Number(b.primary) - Number(a.primary));
}

export function institutionOf(campusId: string): Institution | undefined {
  return institutions().find((inst) => inst.campuses.some((c) => c.id === campusId));
}

export function findCampusInfo(campusId: string): CampusInfo | undefined {
  return campuses().find((c) => c.id === campusId);
}

export function campusName(campus: CampusInfo): string {
  return campus.shortName ?? campus.name;
}

/** "Main Campus · Main Gate" for TISS; the bare hub name for single-campus fixtures. */
export function labelFor(campus: CampusInfo | undefined, hub: Pick<Hub, "name">): string {
  return hubLabel(campus, hub);
}

/** One line describing a hub, never claiming more than the fixture verifies. */
export function hubDescription(hub: HubInfo): string {
  if (hub.proposed) return "Proposed pickup point · access details not yet verified";
  return `${hub.location} · ${hub.access}`;
}

export function locate(hubId: string): { campus: CampusInfo; hub: HubInfo } | null {
  for (const campus of campuses()) {
    const hub = campus.hubs.find((h) => h.id === hubId);
    if (hub) return { campus, hub };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Schematic layout. Positions are percentages inside each campus zone and are
// illustrative only.

export type PinLayout = { x: number; y: number; mark: string };

export const HUB_PINS: Record<string, PinLayout> = {
  "tiss-main-gate": { x: 88, y: 82, mark: "G" },
  "tiss-main-back-gate": { x: 10, y: 30, mark: "B" },
  "tiss-main-quadrangle": { x: 50, y: 52, mark: "Q" },
  "tiss-main-hostel-1": { x: 22, y: 76, mark: "1" },
  "tiss-main-hostel-2": { x: 40, y: 20, mark: "2" },
  "tiss-main-hostel-3": { x: 62, y: 20, mark: "3" },
  "tiss-main-hostel-4": { x: 82, y: 34, mark: "4" },
  "tiss-new-gate": { x: 14, y: 70, mark: "G" },
  "tiss-new-amphitheatre": { x: 52, y: 46, mark: "A" },
  "tiss-new-hostel-5": { x: 76, y: 22, mark: "5" },
  "tiss-new-hostel-6": { x: 80, y: 76, mark: "6" },
};

/** Campuses that have a schematic, in map order. */
export const MAPPED_CAMPUS_IDS = ["tiss-main", "tiss-new"] as const;

export function hasSchematic(campusId: string): boolean {
  return (MAPPED_CAMPUS_IDS as readonly string[]).includes(campusId);
}
