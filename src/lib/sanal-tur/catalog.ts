import {
  MUSTAFA_SELVI_PACK,
  SELVI_PACK_GALLERY,
} from "./packs/mustafa-selvi.pack";
import {
  formatTourUnitName,
  type TourPack,
  type TourPackGalleryItem,
  type TourPackRoom,
} from "./tour-pack";

export type CatalogRoom = TourPackRoom;
export type GalleryItem = TourPackGalleryItem;
export type TourProject = TourPack;

export const SELVI_GALLERY: GalleryItem[] = SELVI_PACK_GALLERY;

export const MUSTAFA_SELVI_PROJECT: TourProject = MUSTAFA_SELVI_PACK;

/**
 * Built-in verified projects. Never add fake or placeholder buildings.
 * Drop-in TourPack v1 folders under public/tours/<slug>/pack.json are
 * auto-discovered on the server via getServerTourProjects().
 */
export const PROJECTS: readonly TourProject[] = [MUSTAFA_SELVI_PROJECT];

export function findProjectBySlug(
  slug: string,
  projects: readonly TourProject[] = PROJECTS,
): TourProject | null {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  return projects.find((p) => p.slug.toLowerCase() === clean) ?? null;
}

export function normalizeTurkish(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR");
}

function foldTurkish(value: string): string {
  return normalizeTurkish(value)
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\u0307/g, "");
}

export function filterProjects(
  projects: readonly TourProject[],
  query: string,
): TourProject[] {
  const needle = normalizeTurkish(query);
  if (!needle) return [...projects];
  const foldedNeedle = foldTurkish(query);
  return projects.filter((project) => {
    const raw = `${project.title} ${project.floorLabel} ${project.unitCountLabel}`;
    return (
      normalizeTurkish(raw).includes(needle) ||
      foldTurkish(raw).includes(foldedNeedle)
    );
  });
}

export function unitDisplayName(
  unit: number,
  unitLabels?: Record<string, string>,
): string {
  return formatTourUnitName(unit, unitLabels, "full");
}

export function unitShortName(
  unit: number,
  unitLabels?: Record<string, string>,
): string {
  return formatTourUnitName(unit, unitLabels, "short");
}

export function roomDisplayLocation(
  room: Pick<CatalogRoom, "unit" | "label">,
  unitLabels?: Record<string, string>,
): string {
  const custom = unitLabels?.[String(room.unit)];
  if (custom) return `${custom} · ${room.label}`;
  return room.unit ? `${unitDisplayName(room.unit)} · ${room.label}` : room.label;
}

export function getDefaultRoom(project: TourProject): CatalogRoom {
  return (
    project.rooms.find(
      (r) =>
        r.unit === project.defaultUnit &&
        r.label === project.defaultRoomLabel,
    ) ?? project.rooms[0]
  );
}

/**
 * Returns the exact room matched by a gallery photo ONLY when the photo has an
 * explicit unit+roomLabel mapping. Detail shots return null so they never guess.
 */
export function resolveGalleryTarget(
  item: GalleryItem,
  rooms: readonly CatalogRoom[],
): CatalogRoom | null {
  if (item.unit === undefined || !item.roomLabel) return null;
  return (
    rooms.find((r) => r.unit === item.unit && r.label === item.roomLabel) ?? null
  );
}

/**
 * Finds the best real gallery item for a chosen room. Returns -1 if that
 * specific unit/room has no dedicated photo (never presents another unit's room as this room).
 */
export function findExactGalleryIndexForRoom(
  gallery: readonly GalleryItem[],
  room: Pick<CatalogRoom, "unit" | "label">,
): number {
  return gallery.findIndex(
    (item) => item.unit === room.unit && item.roomLabel === room.label,
  );
}

/**
 * Validates and extracts a supported Canlı Tur invite token from either a full
 * same-origin /sanal-tur/katil#davet=<64-hex> URL, a relative path, or raw 64-hex token.
 * Rejects foreign domains and invalid tokens without logging secrets.
 */
export function parseSupportedInvite(
  rawInput: string,
  currentOrigin?: string,
): string | null {
  const input = rawInput.trim();
  if (!input) return null;
  if (/^[0-9a-f]{64}$/i.test(input)) {
    return input.toLowerCase();
  }
  try {
    const base = currentOrigin || "https://example.invalid";
    const parsed = new URL(input, base);
    if (
      currentOrigin &&
      parsed.origin !== currentOrigin &&
      !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(parsed.origin)
    ) {
      return null;
    }
    if (!parsed.pathname.endsWith("/sanal-tur/katil")) return null;
    const hashToken = new URLSearchParams(parsed.hash.replace(/^#/, "")).get(
      "davet",
    );
    if (hashToken && /^[0-9a-f]{64}$/i.test(hashToken)) {
      return hashToken.toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}
