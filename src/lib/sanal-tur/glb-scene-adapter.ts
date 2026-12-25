import type { CatalogRoom } from "./catalog";
import type { DiffOperation, LayoutDiffSummary } from "./layout-diff";

export type GlbMeshRole =
  | "wall"
  | "floor"
  | "ceiling"
  | "door"
  | "window"
  | "fixed"
  | "lighting"
  | "fixture"
  | "furniture";

export type GlbPieceTransformPatch = {
  dx?: number;
  dy?: number;
  dz?: number;
  ryDeg?: number;
  deleted?: boolean;
};

export type GlbLayoutDraft = Record<string, GlbPieceTransformPatch>;

export type GlbSurfaceSummary = {
  floorM2: number;
  wallM2: number;
  ceilingM2: number;
  openingsM2: number;
  totalShellM2: number;
};

const WALL_RE = /(wall|duvar|kolon|column|beam|kiris|perde|parapet|partition)/i;
const FLOOR_RE = /(floor|zemin|doseme|parke|seramik|tile|slab|balkon|terrace|terras)/i;
const CEILING_RE = /(ceiling|tavan|asma|soffit)/i;
const WINDOW_RE = /(window|pencere|glass|cam|glazing|frame|dograma|curtainwall)/i;
const DOOR_RE = /(door|kapi|entry|threshold|esik)/i;
const FIXED_RE = /(stair|merdiven|railing|korkuluk|fixed|sabit|shell|mimari|facade|cephe|roof|cati|elevator|asansor)/i;
const LIGHTING_RE = /(lamp|avize|spot|light|isik|sarkit|aplik|chandelier|led|pendant)/i;
const FIXTURE_RE = /(sink|lavabo|faucet|musluk|batarya|toilet|klozet|shower|dus|bathtub|kuvet|radiator|petek|kombi|boiler|towel)/i;

/**
 * Classifies a GLB mesh/group name into fixed architectural shell vs movable
 * interior item using Turkish & English BIM/Blender naming conventions.
 */
export function classifyGlbMesh(name: string): GlbMeshRole {
  const clean = name.trim();
  if (!clean) return "furniture";
  if (WALL_RE.test(clean)) return "wall";
  if (FLOOR_RE.test(clean)) return "floor";
  if (CEILING_RE.test(clean)) return "ceiling";
  if (WINDOW_RE.test(clean)) return "window";
  if (DOOR_RE.test(clean)) return "door";
  if (FIXED_RE.test(clean)) return "fixed";
  if (LIGHTING_RE.test(clean)) return "lighting";
  if (FIXTURE_RE.test(clean)) return "fixture";
  return "furniture";
}

export function isMovableGlbRole(role: GlbMeshRole): boolean {
  return role === "furniture" || role === "lighting" || role === "fixture";
}

/**
 * Converts raw Blender/glTF object names (e.g. "sofa_living_01") into
 * clean display labels ("Sofa Living").
 */
export function formatGlbPieceLabel(rawName: string): string {
  const cleaned = rawName
    .replace(/^glb-\d+-/i, "")
    .replace(/\.[0-9]+$/g, "")
    .replace(/(?:[_-]\d+)+$/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Eşya";
  return cleaned
    .split(" ")
    .map((word) => word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1))
    .join(" ");
}

/**
 * Maps an architectural room coordinate (x, y, eye) into Three.js Y-up world
 * coordinates. For Z-up GLBs rotated by -PI/2 around X, architectural (x, y, z)
 * maps to Three.js world (x, z, -y).
 */
export function roomToWorldPosition(
  room: Pick<CatalogRoom, "x" | "y" | "eye">,
  defaultEyeHeight: number,
  upAxis: "y" | "z",
): [number, number, number] {
  const worldY = room.eye ?? defaultEyeHeight;
  const worldZ = upAxis === "z" ? -room.y : room.y;
  return [room.x, worldY, worldZ];
}

/**
 * Inverse mapping from Three.js world XZ coordinates back into architectural
 * room plan (x, y) coordinates.
 */
export function worldToRoomCoords(
  worldX: number,
  worldZ: number,
  upAxis: "y" | "z",
): [number, number] {
  return [worldX, upAxis === "z" ? -worldZ : worldZ];
}

/**
 * Converts a world-space furniture offset (dx, dy, dz) and horizontal yaw delta
 * (ryDeg) into the local position/rotation of a mesh under either a Y-up root
 * or a Z-up root rotated -PI/2 around X.
 */
export function computeGlbLocalTransform(
  originPos: readonly [number, number, number],
  originRot: readonly [number, number, number],
  patch: GlbPieceTransformPatch | undefined,
  upAxis: "y" | "z",
): {
  pos: [number, number, number];
  rot: [number, number, number];
  visible: boolean;
} {
  if (!patch) {
    return {
      pos: [originPos[0], originPos[1], originPos[2]],
      rot: [originRot[0], originRot[1], originRot[2]],
      visible: true,
    };
  }

  const dx = patch.dx ?? 0;
  const dy = patch.dy ?? 0;
  const dz = patch.dz ?? 0;
  const yawRad = ((patch.ryDeg ?? 0) * Math.PI) / 180;

  if (upAxis === "z") {
    // Under root.rotation.x = -PI/2: local (lx, ly, lz) -> world (lx, lz, -ly)
    return {
      pos: [originPos[0] + dx, originPos[1] - dz, originPos[2] + dy],
      rot: [originRot[0], originRot[1], originRot[2] + yawRad],
      visible: !patch.deleted,
    };
  }

  return {
    pos: [originPos[0] + dx, originPos[1] + dy, originPos[2] + dz],
    rot: [originRot[0], originRot[1] + yawRad, originRot[2]],
    visible: !patch.deleted,
  };
}

export function computeNearestRoom(
  rooms: readonly CatalogRoom[],
  x: number,
  y: number,
): CatalogRoom | null {
  if (rooms.length === 0) return null;
  let best = rooms[0];
  let bestDist = Infinity;
  for (const r of rooms) {
    const dx = r.x - x;
    const dy = r.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist) {
      bestDist = d2;
      best = r;
    }
  }
  return best;
}

export function summarizeGlbSurfaceAreas(
  samples: readonly { role: GlbMeshRole; areaM2: number }[],
): GlbSurfaceSummary {
  let floorM2 = 0;
  let wallM2 = 0;
  let ceilingM2 = 0;
  let openingsM2 = 0;
  for (const s of samples) {
    if (!Number.isFinite(s.areaM2) || s.areaM2 <= 0) continue;
    if (s.role === "floor") floorM2 += s.areaM2;
    else if (s.role === "wall") wallM2 += s.areaM2;
    else if (s.role === "ceiling") ceilingM2 += s.areaM2;
    else if (s.role === "door" || s.role === "window") openingsM2 += s.areaM2;
  }
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const f = round2(floorM2);
  const w = round2(wallM2);
  const c = round2(ceilingM2);
  const o = round2(openingsM2);
  return {
    floorM2: f,
    wallM2: w,
    ceilingM2: c,
    openingsM2: o,
    totalShellM2: round2(f + w + c),
  };
}

export function parseGlbLayoutDraft(raw: string | null): GlbLayoutDraft {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: GlbLayoutDraft = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!key || key.length > 120 || !val || typeof val !== "object" || Array.isArray(val)) {
        continue;
      }
      const rec = val as Record<string, unknown>;
      const patch: GlbPieceTransformPatch = {};
      if (typeof rec.dx === "number" && Number.isFinite(rec.dx)) patch.dx = rec.dx;
      if (typeof rec.dy === "number" && Number.isFinite(rec.dy)) patch.dy = rec.dy;
      if (typeof rec.dz === "number" && Number.isFinite(rec.dz)) patch.dz = rec.dz;
      if (typeof rec.ryDeg === "number" && Number.isFinite(rec.ryDeg)) patch.ryDeg = rec.ryDeg;
      if (typeof rec.deleted === "boolean") patch.deleted = rec.deleted;
      if (Object.keys(patch).length > 0) out[key] = patch;
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeGlbLayoutDraft(draft: GlbLayoutDraft): string {
  return JSON.stringify(draft);
}

/**
 * Produces a genuine LayoutDiffSummary for any generic/GLB TourPack layout so
 * Düzenlerim ("Ne değişti?") works identically across all TourPacks.
 */
export function computeGenericLayoutDiff(
  layout: Record<string, unknown> | null | undefined,
  projectTitle = "3B Sahne",
): LayoutDiffSummary {
  const counts: Record<DiffOperation, number> = {
    added: 0,
    moved: 0,
    rotated: 0,
    deleted: 0,
  };
  if (!layout || typeof layout !== "object") {
    return { total: 0, counts, groups: [] };
  }

  const items: LayoutDiffSummary["groups"][number]["items"] = [];
  for (const [id, rawPatch] of Object.entries(layout)) {
    if (!rawPatch || typeof rawPatch !== "object" || Array.isArray(rawPatch)) {
      continue;
    }
    const p = rawPatch as GlbPieceTransformPatch;
    let operation: DiffOperation | null = null;
    const movedDist = Math.hypot(p.dx ?? 0, p.dy ?? 0, p.dz ?? 0);
    const rotDeg = ((Math.round(p.ryDeg ?? 0) % 360) + 360) % 360;

    if (p.deleted) operation = "deleted";
    else if (movedDist > 0.005) operation = "moved";
    else if (rotDeg !== 0) operation = "rotated";

    if (!operation) continue;
    counts[operation]++;
    items.push({
      id,
      label: formatGlbPieceLabel(id),
      unit: 0,
      roomId: null,
      roomLabel: projectTitle,
      operation,
      deltaAngleDeg: rotDeg,
    });
  }

  return {
    total: items.length,
    counts,
    groups:
      items.length > 0
        ? [
            {
              key: "glb-scene",
              unit: 0,
              roomId: null,
              title: projectTitle,
              items,
            },
          ]
        : [],
  };
}
