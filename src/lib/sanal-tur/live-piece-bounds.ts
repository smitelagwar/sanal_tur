import * as T from "three/src/Three.js";
import {
  dimensions,
  radians,
  sourceId,
  type Move,
  type Piece,
} from "@/app/sanal-tur/layout-data";

/**
 * Canonical local offset & live mesh extents for a piece in `kat-<unit>.bin`,
 * relative to its SHA-256-locked `pieces.json` center.
 *
 * Because `editor.ts` binds each piece's vertices as `base = liveOrigPos - p.center`
 * and moves them to `move + R(angle) * (base * widthScale)`, storing the canonical
 * unrotated local offset keyed by `sourceId(piece)` gives exact world-space bounds
 * for BOTH original pieces and copies at any moved/rotated pose.
 */
export type LivePieceOffset = {
  offset: [number, number, number];
  size: [number, number, number];
};

export type PassGeometryArrays = {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
};

export type WorldVisualBounds = {
  center: [number, number, number];
  size: [number, number, number];
  /** World-space delta from `move[0..2]` to the live visible mesh center */
  worldOffset: [number, number, number];
};

/**
 * Pure extractor: computes a piece's canonical unrotated `offset` and `size`
 * from raw geometry position/index arrays and the piece's current `move`.
 * Works even if the piece was already moved or rotated before inspection.
 * Returns `null` if the piece is hidden/deleted (`move[2] < -10`) or has no triangles.
 */
export function extractPieceLocalBoundsFromArrays(
  piece: Pick<Piece, "ranges" | "size" | "center" | "label" | "unit" | "id" | "mode" | "facing">,
  currentMove: Move,
  passes: readonly (PassGeometryArrays | null | undefined)[],
): LivePieceOffset | null {
  if (!currentMove || currentMove[2] < -10) return null;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let vertCount = 0;

  const [mx, my, mz, angleDeg] = currentMove;
  const invRad = -radians(angleDeg);
  const cos = Math.cos(invRad);
  const sin = Math.sin(invRad);
  const dims = dimensions(piece as Piece, currentMove);
  const widthScale = piece.size[0] > 1e-6 ? dims[0] / piece.size[0] : 1;
  const invWidthScale = widthScale > 1e-6 ? 1 / widthScale : 1;

  for (let r = 0; r < piece.ranges.length; r++) {
    const [passIdx, firstTri, triCount] = piece.ranges[r];
    const pass = passes[passIdx];
    if (!pass) continue;
    const { positions, indices } = pass;
    const start = firstTri * 3;
    const end = Math.min(indices.length, (firstTri + triCount) * 3);
    for (let i = start; i < end; i++) {
      const v = indices[i] * 3;
      if (v + 2 >= positions.length) continue;
      // Invert editor.ts transform back into canonical local space around p.center
      const dx = positions[v] - mx;
      const dy = positions[v + 1] - my;
      const dz = positions[v + 2] - mz;
      const lx = (dx * cos - dy * sin) * invWidthScale;
      const ly = dx * sin + dy * cos;
      const lz = dz;

      if (lx < minX) minX = lx;
      if (lx > maxX) maxX = lx;
      if (ly < minY) minY = ly;
      if (ly > maxY) maxY = ly;
      if (lz < minZ) minZ = lz;
      if (lz > maxZ) maxZ = lz;
      vertCount++;
    }
  }

  if (vertCount === 0 || !Number.isFinite(minX)) return null;

  const rawSpanX = maxX - minX;
  const rawSpanY = maxY - minY;
  const rawSpanZ = maxZ - minZ;
  // Ignore collapsed/hidden placeholder meshes (e.g., sofas.ts collapses low-poly sofa
  // indices onto a single sentinel vertex and mounts procedural meshes instead).
  if (rawSpanX < 1e-4 && rawSpanY < 1e-4 && rawSpanZ < 1e-4) return null;

  const sx = Math.max(0.004, rawSpanX);
  const sy = Math.max(0.004, rawSpanY);
  const sz = Math.max(0.004, rawSpanZ);
  // Sanity guard: if vertices are somehow at deleted z=-50, skip
  if (Math.abs((minZ + maxZ) * 0.5) > 20) return null;

  return {
    offset: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
    size: [sx, sy, sz],
  };
}

/**
 * Resolves exact world-space visual center & dimensions for any piece (original or copy)
 * at pose `move`, applying its cached live mesh offset when available.
 */
export function resolvePieceWorldVisualBounds(
  piece: Piece,
  move: Move,
  offsets?: ReadonlyMap<string, LivePieceOffset>,
): WorldVisualBounds {
  const baseDims = dimensions(piece, move);
  const entry = offsets?.get(sourceId(piece));
  if (!entry) {
    return {
      center: [move[0], move[1], move[2]],
      size: [baseDims[0], baseDims[1], baseDims[2]],
      worldOffset: [0, 0, 0],
    };
  }

  const widthScale = piece.size[0] > 1e-6 ? baseDims[0] / piece.size[0] : 1;
  const rad = radians(move[3]);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const ox = entry.offset[0] * widthScale;
  const oy = entry.offset[1];
  const oz = entry.offset[2];

  const wx = ox * cos - oy * sin;
  const wy = ox * sin + oy * cos;
  const wz = oz;

  return {
    center: [move[0] + wx, move[1] + wy, move[2] + wz],
    size: [entry.size[0] * widthScale, entry.size[1], entry.size[2]],
    worldOffset: [wx, wy, wz],
  };
}

function readGroupPassArrays(group: T.Group): (PassGeometryArrays | null)[] {
  const passes: (PassGeometryArrays | null)[] = [null, null];
  for (let pass = 0; pass < 2; pass++) {
    const child = group.children[pass] as T.Mesh | undefined;
    if (!child || !child.isMesh || !child.geometry) continue;
    const pos = child.geometry.attributes?.position as T.BufferAttribute | undefined;
    const idx = child.geometry.index;
    if (!pos || !idx) continue;
    passes[pass] = {
      positions: pos.array as ArrayLike<number>,
      indices: idx.array as ArrayLike<number>,
    };
  }
  return passes;
}

/**
 * Deterministically locates the loaded Three.js `T.Group` for apartment `unit` (10..15)
 * inside `scene.children` without modifying `tour.ts`.
 * Every apartment (10..15) occupies a completely disjoint (X, Y) footprint, while the
 * exterior shell (`kat-0`) spans the full building (> 40 m wide).
 */
export function findUnitGroupInScene(
  scene: T.Scene,
  unit: number,
  unitPieces: readonly Piece[],
): T.Group | null {
  if (unit < 10 || unitPieces.length === 0) return null;

  let minTriNeeded = 0;
  let uMinX = Infinity;
  let uMaxX = -Infinity;
  let uMinY = Infinity;
  let uMaxY = -Infinity;

  for (let i = 0; i < unitPieces.length; i++) {
    const p = unitPieces[i];
    if (p.unit !== unit) continue;
    if (p.center[0] < uMinX) uMinX = p.center[0];
    if (p.center[0] > uMaxX) uMaxX = p.center[0];
    if (p.center[1] < uMinY) uMinY = p.center[1];
    if (p.center[1] > uMaxY) uMaxY = p.center[1];
    for (let r = 0; r < p.ranges.length; r++) {
      const [pass, first, cnt] = p.ranges[r];
      if (pass === 0 && first + cnt > minTriNeeded) {
        minTriNeeded = first + cnt;
      }
    }
  }
  if (!Number.isFinite(uMinX)) return null;

  for (let i = 0; i < scene.children.length; i++) {
    const obj = scene.children[i];
    if (!(obj as T.Group).isGroup) continue;
    const grp = obj as T.Group;
    if (grp.name === "fps-builder-visuals" || grp.children.length < 1) continue;
    // Note: sofas.ts & instances.ts append child groups onto apartment zone groups,
    // so children.length can exceed 2 while children[0] remains the decoded pass-0 mesh.
    const pass0 = grp.children[0] as T.Mesh | undefined;
    if (!pass0?.isMesh || !pass0.geometry?.index) continue;
    const pos = pass0.geometry.attributes?.position as T.BufferAttribute | undefined;
    if (!pos) continue;
    const triCount = pass0.geometry.index.count / 3;
    if (triCount < minTriNeeded) continue;

    // Sample vertices across pass0 to check if the group sits inside this apartment's footprint
    // (excludes kat-0 shell which spans ~47m × 23m and excludes other units 10..15).
    const count = pos.count;
    const stride = Math.max(1, Math.floor(count / 64));
    let gMinX = Infinity;
    let gMaxX = -Infinity;
    let gMinY = Infinity;
    let gMaxY = -Infinity;
    for (let v = 0; v < count; v += stride) {
      const x = pos.getX(v);
      const y = pos.getY(v);
      const z = pos.getZ(v);
      if (z < -10) continue; // ignore deleted piece vertices moved to z=-50
      if (x < gMinX) gMinX = x;
      if (x > gMaxX) gMaxX = x;
      if (y < gMinY) gMinY = y;
      if (y > gMaxY) gMaxY = y;
    }
    if (!Number.isFinite(gMinX)) continue;
    const spanX = gMaxX - gMinX;
    const spanY = gMaxY - gMinY;
    // Exterior shell (kat-0) spans > 35m; individual apartments span ~14–19m × ~8–12m
    if (spanX > 26 || spanY > 18) continue;

    const gCx = (gMinX + gMaxX) * 0.5;
    const gCy = (gMinY + gMaxY) * 0.5;
    if (
      gCx >= uMinX - 1.5 &&
      gCx <= uMaxX + 1.5 &&
      gCy >= uMinY - 1.5 &&
      gCy <= uMaxY + 1.5
    ) {
      return grp;
    }
  }
  return null;
}

/**
 * Per-scene cache of canonical live mesh offsets keyed by `sourceId(piece)`.
 * Scans each apartment's `BufferGeometry` once (~2 ms) and lazily backfills
 * any previously-deleted piece when it becomes visible again.
 */
export class LivePieceBoundsCache {
  readonly map = new Map<string, LivePieceOffset>();
  private scannedUnits = new Set<number>();
  private degenerateIds = new Set<string>();
  private unitGroups = new Map<number, T.Group>();

  ensureUnit(
    scene: T.Scene,
    unit: number,
    unitPieces: readonly Piece[],
    getPosition: (p: Piece) => Move,
  ): void {
    if (unit < 10 || unitPieces.length === 0) return;

    let group = this.unitGroups.get(unit);
    if (!group || group.parent !== scene) {
      const found = findUnitGroupInScene(scene, unit, unitPieces);
      if (!found) return;
      group = found;
      this.unitGroups.set(unit, found);
      this.scannedUnits.delete(unit);
    }

    if (!this.scannedUnits.has(unit)) {
      const passes = readGroupPassArrays(group);
      for (let i = 0; i < unitPieces.length; i++) {
        const piece = unitPieces[i];
        const sid = sourceId(piece);
        if (piece.id !== sid) continue; // copies share source's canonical local bounds
        const move = getPosition(piece);
        if (!move || move[2] < -10) continue;
        const extracted = extractPieceLocalBoundsFromArrays(piece, move, passes);
        if (extracted) {
          this.map.set(sid, extracted);
          this.degenerateIds.delete(sid);
        } else {
          this.degenerateIds.add(sid);
        }
      }
      this.scannedUnits.add(unit);
      return;
    }

    // Lazily backfill any restored original piece that was deleted during initial scan
    let passes: (PassGeometryArrays | null)[] | null = null;
    for (let i = 0; i < unitPieces.length; i++) {
      const piece = unitPieces[i];
      const sid = sourceId(piece);
      if (piece.id !== sid || this.map.has(sid) || this.degenerateIds.has(sid)) continue;
      const move = getPosition(piece);
      if (!move || move[2] < -10) continue;
      if (!passes) passes = readGroupPassArrays(group);
      const extracted = extractPieceLocalBoundsFromArrays(piece, move, passes);
      if (extracted) {
        this.map.set(sid, extracted);
      } else {
        this.degenerateIds.add(sid);
      }
    }
  }

  clear(): void {
    this.map.clear();
    this.scannedUnits.clear();
    this.degenerateIds.clear();
    this.unitGroups.clear();
  }
}
