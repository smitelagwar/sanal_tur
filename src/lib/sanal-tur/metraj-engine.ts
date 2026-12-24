/**
 * Real 3D Architectural Quantity Takeoff (Otomatik Metraj) Engine
 * for Mustafa Selvi 3B Sanal Tur.
 *
 * Computes exact, non-overlapping floor, skirting, ceramic, paint, ceiling,
 * beam, gypsum, and clip-in ceiling quantities directly from the architectural
 * CAD/Blender mesh packets (kat-0 + kat-<unit>), floor room grid (map.bin),
 * and movable furniture exclusions (pieces.json).
 *
 * Pure TypeScript (zero Three.js / DOM dependencies) so the exact same code
 * runs in Node unit tests and in the browser.
 */

export type RoomRecord = {
  id: number;
  unit: number;
  label: string;
  x: number;
  y: number;
  yaw: number;
  area: number;
};

export type PieceExclusionRecord = {
  id: string;
  unit: number;
  label: string;
  center: [number, number, number];
  size: [number, number, number];
  ranges: Array<[number, number, number]>;
};

export type ArchitecturalMeshData = {
  positions: Float32Array;
  normals: Float32Array | Int8Array;
  /** Material channel ID per vertex (1=plaster, 2=oak parquet, 4=ceramic/travertine, 13=clip-in ceiling, etc.) */
  kinds: Uint8Array;
  indices: Uint32Array;
  /** Optional 1-byte-per-triangle mask where 1 marks movable furniture triangles to skip */
  excludedTriangles?: Uint8Array;
};

export type MetrajOptions = {
  includeBeams: boolean;
  deductKitchenCabinetWall: boolean;
  includeBalconyPaint: boolean;
};

export const DEFAULT_METRAJ_OPTIONS: MetrajOptions = {
  includeBeams: true,
  deductKitchenCabinetWall: true,
  includeBalconyPaint: false,
};

/** Raw 3D measurements per room before applying optional scope toggles */
export type RawRoomMeasurements = {
  roomId: number;
  unit: number;
  label: string;
  planAreaM2: number;
  isBalcony: boolean;
  isWetRoom: boolean;
  parquetM2: number;
  ceramicFloorM2: number;
  ceramicWallM2: number;
  clipInCeilingM2: number;
  clipInHeightM: number | null;
  wallPlasterM2: number;
  beamSidesM2: number;
  kitchenCabinetWallM2: number;
  parquetSkirtingM: number;
  ceramicSkirtingM: number;
};

export type UnitRawMetraj = {
  unit: number;
  unitLabel: string;
  rooms: RawRoomMeasurements[];
};

/** Final evaluated room quantities after anti-overlap rules & toggles */
export type EvaluatedRoomMetraj = {
  roomId: number;
  unit: number;
  label: string;
  planAreaM2: number;
  floorKind: "parke" | "seramik" | "karma";
  isBalcony: boolean;
  hasClipIn: boolean;
  parquetM2: number;
  ceramicFloorM2: number;
  ceramicWallM2: number;
  parquetSkirtingM: number;
  ceramicSkirtingM: number;
  wallPaintM2: number;
  wallGypsumM2: number;
  ceilingFlatM2: number;
  beamSidesM2: number;
  ceilingPaintM2: number;
  totalGypsumM2: number;
  clipInCeilingM2: number;
  kitchenDeductedM2: number;
  note: string;
};

export type MetrajLineItem = {
  id:
    | "wall-paint"
    | "ceiling-paint"
    | "gypsum"
    | "parquet"
    | "parquet-skirting"
    | "ceramic-floor"
    | "ceramic-wall"
    | "ceramic-skirting"
    | "clip-in";
  title: string;
  unit: "m²" | "mtül";
  netAmount: number;
  orderAmount: number | null;
  wastePct: number | null;
  orderNote: string;
};

export type ScopedMetrajSummary = {
  unit: number;
  unitLabel: string;
  scopeLabel: string;
  roomId: number | null;
  planAreaM2: number;
  options: MetrajOptions;
  rooms: EvaluatedRoomMetraj[];
  items: MetrajLineItem[];
  totals: {
    parquetM2: number;
    ceramicFloorM2: number;
    ceramicWallM2: number;
    parquetSkirtingM: number;
    ceramicSkirtingM: number;
    wallPaintM2: number;
    wallGypsumM2: number;
    ceilingFlatM2: number;
    beamSidesM2: number;
    ceilingPaintM2: number;
    totalGypsumM2: number;
    clipInCeilingM2: number;
    kitchenDeductedM2: number;
  };
};

const GRID_W = 1190;
const GRID_H = 590;
const GRID_SCALE = 25; // 25 px/m = 4 cm cells

const ROOM_ORDER: Record<string, number> = {
  Salon: 1,
  "Oturma odası": 2,
  Mutfak: 3,
  "Yatak odası": 4,
  "Çocuk odası": 5,
  "Giyinme odası": 6,
  Antre: 7,
  "Gece holü": 8,
  Banyo: 9,
  "Ebeveyn duşu": 10,
  Lavabo: 11,
  WC: 12,
  Kiler: 13,
  Balkon: 14,
  "Kat holü": 15,
};

function isRoomCell(cell: number): boolean {
  return cell >= 1 && cell <= 77;
}

function unitDisplayName(unit: number): string {
  return unit > 0 ? `Daire ${unit}` : "Ortak Alan";
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatTrNumber(n: number, decimals = 1): string {
  return n.toLocaleString("tr-TR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Decodes an unzipped `kat-*.bin` binary packet directly into ArchitecturalMeshData.
 * Used in unit tests and offline verification scripts.
 */
export function decodeBinaryToMeshData(
  data: Uint8Array,
  unit: number,
  pieces: PieceExclusionRecord[],
): ArchitecturalMeshData {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = view.getUint32(0, true);
  const length = view.getUint32(4, true);

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const kinds = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++) {
      positions[i * 3 + j] =
        (data[16 + i + 2 * j * count] + 256 * data[16 + i + (2 * j + 1) * count]) / 1250 - 2;
      normals[i * 3 + j] = (data[16 + i + (j + 6) * count] - 128) / 127;
    }
    kinds[i] = data[16 + i + 12 * count];
  }

  const indices = new Uint32Array(length);
  const idxOffset = 16 + count * 24;
  for (let k = 0; k < length; k++) {
    indices[k] = view.getUint32(idxOffset + k * 4, true);
  }

  const excludedTriangles = buildFurnitureMask(Math.floor(length / 3), unit, pieces);
  return { positions, normals, kinds, indices, excludedTriangles };
}

/**
 * Builds a 1-byte-per-triangle exclusion mask for all movable furniture in a unit.
 */
export function buildFurnitureMask(
  triangleCount: number,
  unit: number,
  pieces: PieceExclusionRecord[],
): Uint8Array {
  const mask = new Uint8Array(triangleCount);
  for (const p of pieces) {
    if (p.unit !== unit) continue;
    for (const [pass, first, cnt] of p.ranges) {
      if (pass !== 0) continue;
      const end = Math.min(triangleCount, first + cnt);
      for (let t = Math.max(0, first); t < end; t++) {
        mask[t] = 1;
      }
    }
  }
  return mask;
}

/**
 * Subdivides large triangles recursively until every edge <= maxEdgeM (~0.38 m)
 * so long CAD walls and continuous floor/ceiling slabs assign accurately to each room.
 */
function forEachSubTri(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  maxEdgeM: number,
  cb: (
    a0: number,
    b0: number,
    c0: number,
    a1: number,
    b1: number,
    c1: number,
    a2: number,
    b2: number,
    c2: number,
  ) => void,
) {
  const d01 = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const d12 = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
  const d20 = Math.hypot(x0 - x2, y0 - y2, z0 - z2);
  if (Math.max(d01, d12, d20) <= maxEdgeM) {
    cb(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    return;
  }
  if (d01 >= d12 && d01 >= d20) {
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    forEachSubTri(x0, y0, z0, mx, my, mz, x2, y2, z2, maxEdgeM, cb);
    forEachSubTri(mx, my, mz, x1, y1, z1, x2, y2, z2, maxEdgeM, cb);
  } else if (d12 >= d20) {
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const mz = (z1 + z2) * 0.5;
    forEachSubTri(x0, y0, z0, x1, y1, z1, mx, my, mz, maxEdgeM, cb);
    forEachSubTri(x0, y0, z0, mx, my, mz, x2, y2, z2, maxEdgeM, cb);
  } else {
    const mx = (x2 + x0) * 0.5;
    const my = (y2 + y0) * 0.5;
    const mz = (z2 + z0) * 0.5;
    forEachSubTri(x0, y0, z0, x1, y1, z1, mx, my, mz, maxEdgeM, cb);
    forEachSubTri(mx, my, mz, x1, y1, z1, x2, y2, z2, maxEdgeM, cb);
  }
}

/**
 * Computes exact raw 3D measurements for every room in the requested unit
 * without double-counting hidden back faces, furniture, exterior walls, or
 * concealed suspended-ceiling plenums.
 */
export function computeUnitRawMetraj(params: {
  unit: number;
  rooms: RoomRecord[];
  grid: Uint8Array;
  shellMesh: ArchitecturalMeshData;
  unitMesh: ArchitecturalMeshData | null;
  pieces: PieceExclusionRecord[];
}): UnitRawMetraj {
  const { unit, rooms, grid, shellMesh, unitMesh, pieces } = params;
  const unitRooms = rooms.filter((r) => r.unit === unit);

  const cellAt = (x: number, y: number): number => {
    const gx = Math.floor(x * GRID_SCALE);
    const gy = Math.floor(y * GRID_SCALE);
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return 0;
    return grid[gy * GRID_W + gx] & 127;
  };

  const nearestRoom = (x: number, y: number): number => {
    const gx = Math.floor(x * GRID_SCALE);
    const gy = Math.floor(y * GRID_SCALE);
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return 0;
    const c0 = grid[gy * GRID_W + gx] & 127;
    if (isRoomCell(c0)) return c0;
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
          const c = grid[ny * GRID_W + nx] & 127;
          if (isRoomCell(c)) return c;
        }
      }
    }
    return 0;
  };

  // Orientation-agnostic classifier for single-sided CAD shell walls (handles mirrored normals cleanly)
  // Always checks ascending distance tiers (3.5cm -> 7.5cm -> 11.5cm) so the immediate room face
  // wins over an adjacent room on the far side of a 10 cm interior partition wall.
  const classifyShellWall = (px: number, py: number, hx: number, hy: number): number => {
    const p1 = cellAt(px + hx * 0.035, py + hy * 0.035);
    const n1 = cellAt(px - hx * 0.035, py - hy * 0.035);
    const pr1 = isRoomCell(p1) ? p1 : 0;
    const nr1 = isRoomCell(n1) ? n1 : 0;
    if (pr1 && !nr1) return pr1;
    if (nr1 && !pr1) return nr1;
    if (pr1) return pr1;

    const p2 = cellAt(px + hx * 0.075, py + hy * 0.075);
    const n2 = cellAt(px - hx * 0.075, py - hy * 0.075);
    const pr2 = isRoomCell(p2) && p1 !== 0 ? p2 : 0;
    const nr2 = isRoomCell(n2) && n1 !== 0 ? n2 : 0;
    if (pr2 && !nr2) return pr2;
    if (nr2 && !pr2) return nr2;
    if (pr2) return pr2;

    const p3 = cellAt(px + hx * 0.115, py + hy * 0.115);
    const n3 = cellAt(px - hx * 0.115, py - hy * 0.115);
    const pr3 = isRoomCell(p3) && p1 === 99 && p2 === 99 ? p3 : 0;
    const nr3 = isRoomCell(n3) && n1 === 99 && n2 === 99 ? n3 : 0;
    if (pr3 && !nr3) return pr3;
    if (nr3 && !pr3) return nr3;
    return pr3 || nr3;
  };

  // Strict outward-facing classifier for 2-sided ceramic wall tiles & skirting strips (rejects back faces!)
  const classifyStripFront = (px: number, py: number, hx: number, hy: number): number => {
    const b1 = cellAt(px - hx * 0.055, py - hy * 0.055);
    const b2 = cellAt(px - hx * 0.095, py - hy * 0.095);
    if (isRoomCell(b1) || isRoomCell(b2)) return 0;
    const f1 = cellAt(px + hx * 0.045, py + hy * 0.045);
    if (isRoomCell(f1)) return f1;
    const f2 = cellAt(px + hx * 0.085, py + hy * 0.085);
    if (isRoomCell(f2) && f1 !== 0) return f2;
    const f3 = cellAt(px + hx * 0.125, py + hy * 0.125);
    if (isRoomCell(f3) && f1 === 99 && f2 === 99) return f3;
    return 0;
  };

  // Compute tight XY bounding box of this unit from the floor grid so we skip other units fast
  let unitMinX = Infinity;
  let unitMaxX = -Infinity;
  let unitMinY = Infinity;
  let unitMaxY = -Infinity;
  const byId = new Map<number, RawRoomMeasurements>();

  for (const r of unitRooms) {
    byId.set(r.id, {
      roomId: r.id,
      unit: r.unit,
      label: r.label,
      planAreaM2: r.area,
      isBalcony: r.label === "Balkon",
      isWetRoom: /Banyo|duşu|Lavabo|WC/i.test(r.label),
      parquetM2: 0,
      ceramicFloorM2: 0,
      ceramicWallM2: 0,
      clipInCeilingM2: 0,
      clipInHeightM: null,
      wallPlasterM2: 0,
      beamSidesM2: 0,
      kitchenCabinetWallM2: 0,
      parquetSkirtingM: 0,
      ceramicSkirtingM: 0,
    });
  }

  for (let gy = 0; gy < GRID_H; gy++) {
    const rowOff = gy * GRID_W;
    for (let gx = 0; gx < GRID_W; gx++) {
      const c = grid[rowOff + gx] & 127;
      if (byId.has(c)) {
        const wx = gx / GRID_SCALE;
        const wy = gy / GRID_SCALE;
        if (wx < unitMinX) unitMinX = wx;
        if (wx > unitMaxX) unitMaxX = wx;
        if (wy < unitMinY) unitMinY = wy;
        if (wy > unitMaxY) unitMaxY = wy;
      }
    }
  }
  unitMinX -= 0.6;
  unitMaxX += 0.6;
  unitMinY -= 0.6;
  unitMaxY += 0.6;

  // Build exact 10 cm XY footprint of built-in kitchen cabinets from actual mesh triangles
  // (avoids L-shaped AABB over-deducting opposite empty kitchen walls!)
  const kitchenPieces = pieces.filter((p) => p.unit === unit && /mutfak tezg/i.test(p.label));
  const kitchenCells = new Set<number>();
  let kitchenMaxZ = 0;
  const KCELL_SCALE = 10; // 10 cm cells
  const KCELL_STRIDE = 1024;
  const addKitchenCell = (gx: number, gy: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        kitchenCells.add((gy + dy + 64) * KCELL_STRIDE + (gx + dx + 64));
      }
    }
  };
  if (unitMesh && kitchenPieces.length > 0) {
    const { positions, indices } = unitMesh;
    const triTotal = Math.floor(indices.length / 3);
    for (const kp of kitchenPieces) {
      const pzMax = kp.center[2] + kp.size[2] * 0.5 + 0.04;
      if (pzMax > kitchenMaxZ) kitchenMaxZ = pzMax;
      for (const [pass, first, cnt] of kp.ranges) {
        if (pass !== 0) continue;
        const end = Math.min(triTotal, first + cnt);
        for (let t = Math.max(0, first); t < end; t++) {
          const i0 = indices[t * 3];
          const i1 = indices[t * 3 + 1];
          const i2 = indices[t * 3 + 2];
          const x0 = positions[i0 * 3];
          const y0 = positions[i0 * 3 + 1];
          const x1 = positions[i1 * 3];
          const y1 = positions[i1 * 3 + 1];
          const x2 = positions[i2 * 3];
          const y2 = positions[i2 * 3 + 1];
          const zMaxTri = Math.max(positions[i0 * 3 + 2], positions[i1 * 3 + 2], positions[i2 * 3 + 2]);
          if (zMaxTri < 0.2) continue;
          const tMinX = Math.floor(Math.min(x0, x1, x2) * KCELL_SCALE);
          const tMaxX = Math.floor(Math.max(x0, x1, x2) * KCELL_SCALE);
          const tMinY = Math.floor(Math.min(y0, y1, y2) * KCELL_SCALE);
          const tMaxY = Math.floor(Math.max(y0, y1, y2) * KCELL_SCALE);
          for (let gy = tMinY; gy <= tMaxY; gy++) {
            for (let gx = tMinX; gx <= tMaxX; gx++) {
              addKitchenCell(gx, gy);
            }
          }
        }
      }
    }
  }

  const isBehindKitchenCabinet = (x: number, y: number, z: number): boolean => {
    if (kitchenCells.size === 0 || z > kitchenMaxZ) return false;
    const gx = Math.floor(x * KCELL_SCALE);
    const gy = Math.floor(y * KCELL_SCALE);
    return kitchenCells.has((gy + 64) * KCELL_STRIDE + (gx + 64));
  };

  // Pass 1: Scan finish mesh (kat-<unit> for apartments, or kat-0 for Kat holü)
  const finishMesh = unit === 0 ? shellMesh : unitMesh;
  if (finishMesh) {
    const { positions, normals, kinds, indices, excludedTriangles } = finishMesh;
    const triCount = Math.floor(indices.length / 3);
    for (let t = 0; t < triCount; t++) {
      if (excludedTriangles && excludedTriangles[t]) continue;
      const i0 = indices[t * 3];
      const i1 = indices[t * 3 + 1];
      const i2 = indices[t * 3 + 2];
      if (i0 === i1 && i1 === i2) continue;

      const x0 = positions[i0 * 3];
      const y0 = positions[i0 * 3 + 1];
      const z0 = positions[i0 * 3 + 2];
      const x1 = positions[i1 * 3];
      const y1 = positions[i1 * 3 + 1];
      const z1 = positions[i1 * 3 + 2];
      const x2 = positions[i2 * 3];
      const y2 = positions[i2 * 3 + 1];
      const z2 = positions[i2 * 3 + 2];

      if (
        Math.max(x0, x1, x2) < unitMinX ||
        Math.min(x0, x1, x2) > unitMaxX ||
        Math.max(y0, y1, y2) < unitMinY ||
        Math.min(y0, y1, y2) > unitMaxY
      ) {
        continue;
      }

      const k = kinds[i0];
      if (k !== 0 && k !== 2 && k !== 4 && k !== 13) continue;

      const ax = x1 - x0;
      const ay = y1 - y0;
      const az = z1 - z0;
      const bx = x2 - x0;
      const by = y2 - y0;
      const bz = z2 - z0;
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      const areaFull = 0.5 * Math.hypot(cx, cy, cz);
      if (areaFull < 1e-6) continue;

      let nx = cx / (2 * areaFull);
      let ny = cy / (2 * areaFull);
      let nz = cz / (2 * areaFull);
      const vnx = normals[i0 * 3] + normals[i1 * 3] + normals[i2 * 3];
      const vny = normals[i0 * 3 + 1] + normals[i1 * 3 + 1] + normals[i2 * 3 + 1];
      const vnz = normals[i0 * 3 + 2] + normals[i1 * 3 + 2] + normals[i2 * 3 + 2];
      if (nx * vnx + ny * vny + nz * vnz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }

      const minZTri = Math.min(z0, z1, z2);
      const maxZTri = Math.max(z0, z1, z2);

      forEachSubTri(x0, y0, z0, x1, y1, z1, x2, y2, z2, 0.38, (a0, b0, c0, a1, b1, c1, a2, b2, c2) => {
        const ex1 = a1 - a0;
        const ey1 = b1 - b0;
        const ez1 = c1 - c0;
        const ex2 = a2 - a0;
        const ey2 = b2 - b0;
        const ez2 = c2 - c0;
        const area =
          0.5 *
          Math.hypot(
            ey1 * ez2 - ez1 * ey2,
            ez1 * ex2 - ex1 * ez2,
            ex1 * ey2 - ey1 * ex2,
          );
        const mx = (a0 + a1 + a2) / 3;
        const my = (b0 + b1 + b2) / 3;
        const mz = (c0 + c1 + c2) / 3;

        if (nz > 0.7 && mz < 0.08) {
          const rid = nearestRoom(mx, my);
          const room = byId.get(rid);
          if (!room) return;
          if (k === 2) room.parquetM2 += area;
          else if (k === 4) room.ceramicFloorM2 += area;
        } else if (nz < -0.7 && mz > 1.8 && k === 13) {
          const rid = nearestRoom(mx, my);
          const room = byId.get(rid);
          if (!room) return;
          room.clipInCeilingM2 += area;
          if (room.clipInHeightM === null || mz < room.clipInHeightM) {
            room.clipInHeightM = mz;
          }
        } else if (Math.abs(nz) < 0.35) {
          const hl = Math.hypot(nx, ny) || 1;
          const hx = nx / hl;
          const hy = ny / hl;
          const rid = classifyStripFront(mx, my, hx, hy);
          const room = byId.get(rid);
          if (!room) return;
          if (k === 4) {
            if (maxZTri <= 0.16 && minZTri >= -0.02) {
              const hSpan = Math.max(0.05, maxZTri - minZTri);
              room.ceramicSkirtingM += area / hSpan;
            } else {
              room.ceramicWallM2 += area;
            }
          } else if (k === 0 && maxZTri <= 0.16 && minZTri >= -0.02) {
            const hSpan = Math.max(0.05, maxZTri - minZTri);
            room.parquetSkirtingM += area / hSpan;
          }
        }
      });
    }
  }

  // Pass 2: Scan structural architectural shell (kat-0) for plastered walls & beam sides
  {
    const { positions, normals, kinds, indices, excludedTriangles } = shellMesh;
    const triCount = Math.floor(indices.length / 3);
    for (let t = 0; t < triCount; t++) {
      if (excludedTriangles && excludedTriangles[t]) continue;
      const i0 = indices[t * 3];
      const i1 = indices[t * 3 + 1];
      const i2 = indices[t * 3 + 2];
      if (i0 === i1 && i1 === i2) continue;
      if (kinds[i0] !== 1) continue;

      const x0 = positions[i0 * 3];
      const y0 = positions[i0 * 3 + 1];
      const z0 = positions[i0 * 3 + 2];
      const x1 = positions[i1 * 3];
      const y1 = positions[i1 * 3 + 1];
      const z1 = positions[i1 * 3 + 2];
      const x2 = positions[i2 * 3];
      const y2 = positions[i2 * 3 + 1];
      const z2 = positions[i2 * 3 + 2];

      if (
        Math.max(x0, x1, x2) < unitMinX ||
        Math.min(x0, x1, x2) > unitMaxX ||
        Math.max(y0, y1, y2) < unitMinY ||
        Math.min(y0, y1, y2) > unitMaxY
      ) {
        continue;
      }

      const ax = x1 - x0;
      const ay = y1 - y0;
      const az = z1 - z0;
      const bx = x2 - x0;
      const by = y2 - y0;
      const bz = z2 - z0;
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      const areaFull = 0.5 * Math.hypot(cx, cy, cz);
      if (areaFull < 1e-6) continue;

      let nx = cx / (2 * areaFull);
      let ny = cy / (2 * areaFull);
      let nz = cz / (2 * areaFull);
      if (Math.abs(nz) >= 0.35) continue;

      const vnx = normals[i0 * 3] + normals[i1 * 3] + normals[i2 * 3];
      const vny = normals[i0 * 3 + 1] + normals[i1 * 3 + 1] + normals[i2 * 3 + 1];
      const vnz = normals[i0 * 3 + 2] + normals[i1 * 3 + 2] + normals[i2 * 3 + 2];
      if (nx * vnx + ny * vny + nz * vnz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }

      const minZTri = Math.min(z0, z1, z2);
      const hl = Math.hypot(nx, ny) || 1;
      const hx = nx / hl;
      const hy = ny / hl;

      forEachSubTri(x0, y0, z0, x1, y1, z1, x2, y2, z2, 0.38, (a0, b0, c0, a1, b1, c1, a2, b2, c2) => {
        const ex1 = a1 - a0;
        const ey1 = b1 - b0;
        const ez1 = c1 - c0;
        const ex2 = a2 - a0;
        const ey2 = b2 - b0;
        const ez2 = c2 - c0;
        const area =
          0.5 *
          Math.hypot(
            ey1 * ez2 - ez1 * ey2,
            ez1 * ex2 - ex1 * ez2,
            ex1 * ey2 - ey1 * ex2,
          );
        const mx = (a0 + a1 + a2) / 3;
        const my = (b0 + b1 + b2) / 3;
        const mz = (c0 + c1 + c2) / 3;

        const rid = classifyShellWall(mx, my, hx, hy);
        const room = byId.get(rid);
        if (!room) return;

        // Exclude concealed plenum wall hidden above wet-room clip-in suspended ceiling!
        if (room.clipInCeilingM2 > 0.5 && room.clipInHeightM !== null && mz > room.clipInHeightM) {
          return;
        }

        if (minZTri >= 2.25) {
          room.beamSidesM2 += area;
        } else {
          room.wallPlasterM2 += area;
          if (room.label === "Mutfak" && isBehindKitchenCabinet(mx, my, mz)) {
            room.kitchenCabinetWallM2 += area;
          }
        }
      });
    }
  }

  const orderedRooms = [...byId.values()].sort(
    (a, b) => (ROOM_ORDER[a.label] ?? 99) - (ROOM_ORDER[b.label] ?? 99) || a.roomId - b.roomId,
  );

  return {
    unit,
    unitLabel: unitDisplayName(unit),
    rooms: orderedRooms,
  };
}

/**
 * Applies anti-overlap engineering rules and user options to produce a clean,
 * contractor-ready metraj summary for either a whole apartment or a single room.
 */
export function evaluateMetrajScope(
  raw: UnitRawMetraj,
  roomId: number | null,
  options: MetrajOptions = DEFAULT_METRAJ_OPTIONS,
): ScopedMetrajSummary {
  const targetRaw = roomId ? raw.rooms.filter((r) => r.roomId === roomId) : raw.rooms;
  const activeRaw = targetRaw.length > 0 ? targetRaw : raw.rooms;

  const normalizeRoom = (r: RawRoomMeasurements) => {
    const hasClipIn = r.clipInCeilingM2 > 0.5;
    const isFullyTiledWetRoom = r.isWetRoom && hasClipIn && r.ceramicWallM2 > 6;
    const paintExteriorSkip = (r.isBalcony && !options.includeBalconyPaint) || isFullyTiledWetRoom;

    // Suppress tiny <0.5 m² wet-room doorway bleed slivers in dry rooms (e.g. Antre/Kiler)
    const effectiveCeramicWallM2 =
      !r.isWetRoom && r.ceramicWallM2 < 0.5 ? 0 : r.ceramicWallM2;
    // Fully tiled wet rooms carry full-height wall tiles to the floor (no separate 8 cm skirting strip)
    const effectiveCeramicSkirtingM = isFullyTiledWetRoom ? 0 : r.ceramicSkirtingM;
    const effectiveParquetSkirtingM = isFullyTiledWetRoom ? 0 : r.parquetSkirtingM;

    // Anti-overlap rule: deduct full wall ceramic area from plastered/painted walls;
    // fully tiled wet rooms with clip-in ceilings require zero interior wall paint/gypsum
    const rawPaintableWall = isFullyTiledWetRoom
      ? 0
      : Math.max(0, r.wallPlasterM2 - effectiveCeramicWallM2);
    const wallGypsumM2 = paintExteriorSkip ? 0 : rawPaintableWall;
    const kitchenDeductedM2 =
      !paintExteriorSkip && options.deductKitchenCabinetWall
        ? Math.min(rawPaintableWall, r.kitchenCabinetWallM2)
        : 0;
    const wallPaintM2 = Math.max(0, wallGypsumM2 - kitchenDeductedM2);

    // Anti-overlap rule: clip-in wet-room ceilings are NEVER painted or plastered
    const ceilingFlatM2 = hasClipIn || paintExteriorSkip ? 0 : r.planAreaM2;
    const beamSidesM2 = hasClipIn || paintExteriorSkip || !options.includeBeams ? 0 : r.beamSidesM2;
    const ceilingPaintM2 = ceilingFlatM2 + beamSidesM2;
    const totalGypsumM2 = wallGypsumM2 + ceilingPaintM2;

    return {
      r,
      hasClipIn,
      isFullyTiledWetRoom,
      effectiveCeramicWallM2,
      effectiveCeramicSkirtingM,
      effectiveParquetSkirtingM,
      wallGypsumM2,
      kitchenDeductedM2,
      wallPaintM2,
      ceilingFlatM2,
      beamSidesM2,
      ceilingPaintM2,
      totalGypsumM2,
    };
  };

  const normalized = activeRaw.map(normalizeRoom);

  const evaluated: EvaluatedRoomMetraj[] = normalized.map((n) => {
    const {
      r,
      hasClipIn,
      isFullyTiledWetRoom,
      effectiveCeramicWallM2,
      effectiveCeramicSkirtingM,
      effectiveParquetSkirtingM,
      wallGypsumM2,
      kitchenDeductedM2,
      wallPaintM2,
      ceilingFlatM2,
      beamSidesM2,
      ceilingPaintM2,
      totalGypsumM2,
    } = n;

    const floorKind: EvaluatedRoomMetraj["floorKind"] =
      r.parquetM2 > 0.5 && r.ceramicFloorM2 > 0.5
        ? "karma"
        : r.parquetM2 > r.ceramicFloorM2
          ? "parke"
          : "seramik";

    let note = "";
    if (isFullyTiledWetRoom) {
      note = "Tam seramik · clip-in tavan";
    } else if (hasClipIn && effectiveCeramicWallM2 > 1) {
      note = "Duvar seramik · clip-in tavan";
    } else if (r.isBalcony && !options.includeBalconyPaint) {
      note = "Dış cephe · iç boya hariç";
    } else if (kitchenDeductedM2 > 0.5) {
      note = `Dolap arkası ${formatTrNumber(kitchenDeductedM2)} m² boyadan düşüldü`;
    }

    return {
      roomId: r.roomId,
      unit: r.unit,
      label: r.label,
      planAreaM2: round1(r.planAreaM2),
      floorKind,
      isBalcony: r.isBalcony,
      hasClipIn,
      parquetM2: round1(r.parquetM2),
      ceramicFloorM2: round1(r.ceramicFloorM2),
      ceramicWallM2: round1(effectiveCeramicWallM2),
      parquetSkirtingM: round1(effectiveParquetSkirtingM),
      ceramicSkirtingM: round1(effectiveCeramicSkirtingM),
      wallPaintM2: round1(wallPaintM2),
      wallGypsumM2: round1(wallGypsumM2),
      ceilingFlatM2: round1(ceilingFlatM2),
      beamSidesM2: round1(beamSidesM2),
      ceilingPaintM2: round1(ceilingPaintM2),
      totalGypsumM2: round1(totalGypsumM2),
      clipInCeilingM2: round1(r.clipInCeilingM2),
      kitchenDeductedM2: round1(kitchenDeductedM2),
      note,
    };
  });

  // Sum from unrounded values to prevent cumulative rounding drift
  const sumNorm = (fn: (n: ReturnType<typeof normalizeRoom>) => number) =>
    normalized.reduce((acc, n) => acc + fn(n), 0);

  const parquetM2 = round1(sumNorm((n) => n.r.parquetM2));
  const ceramicFloorM2 = round1(sumNorm((n) => n.r.ceramicFloorM2));
  const ceramicWallM2 = round1(sumNorm((n) => n.effectiveCeramicWallM2));
  const parquetSkirtingM = round1(sumNorm((n) => n.effectiveParquetSkirtingM));
  const ceramicSkirtingM = round1(sumNorm((n) => n.effectiveCeramicSkirtingM));
  const wallPaintM2 = round1(sumNorm((n) => n.wallPaintM2));
  const wallGypsumM2 = round1(sumNorm((n) => n.wallGypsumM2));
  const ceilingFlatM2 = round1(sumNorm((n) => n.ceilingFlatM2));
  const beamSidesM2 = round1(sumNorm((n) => n.beamSidesM2));
  const ceilingPaintM2 = round1(sumNorm((n) => n.ceilingPaintM2));
  const totalGypsumM2 = round1(sumNorm((n) => n.totalGypsumM2));
  const clipInCeilingM2 = round1(sumNorm((n) => n.r.clipInCeilingM2));
  const kitchenDeductedM2 = round1(sumNorm((n) => n.kitchenDeductedM2));
  const planAreaM2 = round1(sumNorm((n) => n.r.planAreaM2));

  const items: MetrajLineItem[] = [];

  if (wallPaintM2 > 0.1) {
    const buckets = Math.max(1, Math.ceil(wallPaintM2 / 75));
    items.push({
      id: "wall-paint",
      title: "İç Duvar Boyası",
      unit: "m²",
      netAmount: wallPaintM2,
      orderAmount: null,
      wastePct: null,
      orderNote: `2 kat · yaklaşık ${buckets} kova (15 L)`,
    });
  }

  if (ceilingPaintM2 > 0.1) {
    const buckets = Math.max(1, Math.ceil(ceilingPaintM2 / 60));
    const beamTxt =
      beamSidesM2 > 0.1 ? ` · ${formatTrNumber(beamSidesM2)} m² kiriş yanı dahil` : "";
    items.push({
      id: "ceiling-paint",
      title: "Tavan Boyası",
      unit: "m²",
      netAmount: ceilingPaintM2,
      orderAmount: null,
      wastePct: null,
      orderNote: `2 kat · yaklaşık ${buckets} kova (17,5 kg)${beamTxt}`,
    });
  }

  if (totalGypsumM2 > 0.1) {
    items.push({
      id: "gypsum",
      title: "İç Alçı (Duvar + Tavan)",
      unit: "m²",
      netAmount: totalGypsumM2,
      orderAmount: null,
      wastePct: null,
      orderNote: `Duvar ${formatTrNumber(wallGypsumM2)} m² · Tavan ve kiriş ${formatTrNumber(ceilingPaintM2)} m²`,
    });
  }

  if (parquetM2 > 0.1) {
    const orderM2 = round1(parquetM2 * 1.08);
    const packs = Math.ceil(orderM2 / 2.1);
    items.push({
      id: "parquet",
      title: "Laminat Parke",
      unit: "m²",
      netAmount: parquetM2,
      orderAmount: orderM2,
      wastePct: 8,
      orderNote: `%8 fire dahil ${formatTrNumber(orderM2)} m² · ~${packs} paket`,
    });
  }

  if (parquetSkirtingM > 0.1) {
    const orderM = round1(parquetSkirtingM * 1.07);
    const sticks = Math.ceil(orderM / 2.4);
    items.push({
      id: "parquet-skirting",
      title: "Parke Süpürgeliği",
      unit: "mtül",
      netAmount: parquetSkirtingM,
      orderAmount: orderM,
      wastePct: 7,
      orderNote: `%7 fire dahil ${formatTrNumber(orderM)} mtül · ${sticks} boy (2,4 m)`,
    });
  }

  if (ceramicFloorM2 > 0.1) {
    const orderM2 = round1(ceramicFloorM2 * 1.1);
    items.push({
      id: "ceramic-floor",
      title: "Zemin Seramiği",
      unit: "m²",
      netAmount: ceramicFloorM2,
      orderAmount: orderM2,
      wastePct: 10,
      orderNote: `%10 fire dahil ${formatTrNumber(orderM2)} m²`,
    });
  }

  if (ceramicWallM2 > 0.1) {
    const orderM2 = round1(ceramicWallM2 * 1.1);
    items.push({
      id: "ceramic-wall",
      title: "Duvar Seramiği",
      unit: "m²",
      netAmount: ceramicWallM2,
      orderAmount: orderM2,
      wastePct: 10,
      orderNote: `%10 fire dahil ${formatTrNumber(orderM2)} m²`,
    });
  }

  if (ceramicSkirtingM > 0.1) {
    const orderM = round1(ceramicSkirtingM * 1.1);
    items.push({
      id: "ceramic-skirting",
      title: "Seramik Süpürgelik",
      unit: "mtül",
      netAmount: ceramicSkirtingM,
      orderAmount: orderM,
      wastePct: 10,
      orderNote: `%10 fire dahil ${formatTrNumber(orderM)} mtül`,
    });
  }

  if (clipInCeilingM2 > 0.1) {
    items.push({
      id: "clip-in",
      title: "Clip-in Asma Tavan",
      unit: "m²",
      netAmount: clipInCeilingM2,
      orderAmount: null,
      wastePct: null,
      orderNote: "Islak hacimler · boya ve alçıya dahil edilmez",
    });
  }

  const scopeLabel =
    roomId && evaluated.length === 1
      ? `${raw.unitLabel} · ${evaluated[0].label}`
      : `${raw.unitLabel} (Tüm Odalar)`;

  return {
    unit: raw.unit,
    unitLabel: raw.unitLabel,
    scopeLabel,
    roomId: roomId && evaluated.length === 1 ? roomId : null,
    planAreaM2,
    options,
    rooms: evaluated,
    items,
    totals: {
      parquetM2,
      ceramicFloorM2,
      ceramicWallM2,
      parquetSkirtingM,
      ceramicSkirtingM,
      wallPaintM2,
      wallGypsumM2,
      ceilingFlatM2,
      beamSidesM2,
      ceilingPaintM2,
      totalGypsumM2,
      clipInCeilingM2,
      kitchenDeductedM2,
    },
  };
}

/**
 * Formats a clean, plain-Turkish message ready to paste to a contractor (WhatsApp / SMS / Email).
 */
export function formatMetrajPlainText(summary: ScopedMetrajSummary): string {
  const lines: string[] = [
    `Mustafa Selvi — ${summary.scopeLabel} Metraj Özeti (${formatTrNumber(summary.planAreaM2)} m² net alan)`,
    "",
  ];
  for (const item of summary.items) {
    lines.push(
      `• ${item.title}: ${formatTrNumber(item.netAmount)} ${item.unit} (${item.orderNote})`,
    );
  }
  if (summary.rooms.length > 1) {
    lines.push("", "Oda Bazlı Özet:");
    for (const r of summary.rooms) {
      const floorText =
        r.parquetM2 > r.ceramicFloorM2
          ? `${formatTrNumber(r.parquetM2)} m² parke`
          : `${formatTrNumber(r.ceramicFloorM2)} m² seramik`;
      const parts = [floorText];
      if (r.wallPaintM2 > 0) parts.push(`duvar boya ${formatTrNumber(r.wallPaintM2)} m²`);
      if (r.ceilingPaintM2 > 0) parts.push(`tavan ${formatTrNumber(r.ceilingPaintM2)} m²`);
      if (r.ceramicWallM2 > 0) parts.push(`duvar ser. ${formatTrNumber(r.ceramicWallM2)} m²`);
      const skirt = r.parquetSkirtingM + r.ceramicSkirtingM;
      if (skirt > 0) parts.push(`süpürgelik ${formatTrNumber(skirt)} m`);
      lines.push(`- ${r.label}: ${parts.join(", ")}`);
    }
  }
  return lines.join("\n");
}

/**
 * Formats a UTF-8 BOM Excel-compatible Turkish CSV (semicolon separator, decimal comma).
 */
export function formatMetrajCsv(summary: ScopedMetrajSummary): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows: string[] = [
    ["Kalem", "Net Miktar", "Birim", "Sipariş / Açıklama"].map(esc).join(";"),
  ];
  for (const item of summary.items) {
    rows.push(
      [item.title, formatTrNumber(item.netAmount), item.unit, item.orderNote].map(esc).join(";"),
    );
  }
  rows.push("");
  rows.push(
    [
      "Oda",
      "Plan (m²)",
      "Parke (m²)",
      "Zemin Seramiği (m²)",
      "Duvar Seramiği (m²)",
      "Parke Süp. (mtül)",
      "Seramik Süp. (mtül)",
      "Duvar Boyası (m²)",
      "Tavan & Kiriş (m²)",
      "Alçı Toplam (m²)",
      "Clip-in Tavan (m²)",
    ]
      .map(esc)
      .join(";"),
  );
  for (const r of summary.rooms) {
    rows.push(
      [
        r.label,
        formatTrNumber(r.planAreaM2),
        formatTrNumber(r.parquetM2),
        formatTrNumber(r.ceramicFloorM2),
        formatTrNumber(r.ceramicWallM2),
        formatTrNumber(r.parquetSkirtingM),
        formatTrNumber(r.ceramicSkirtingM),
        formatTrNumber(r.wallPaintM2),
        formatTrNumber(r.ceilingPaintM2),
        formatTrNumber(r.totalGypsumM2),
        formatTrNumber(r.clipInCeilingM2),
      ]
        .map(esc)
        .join(";"),
    );
  }
  return "\uFEFF" + rows.join("\r\n");
}
