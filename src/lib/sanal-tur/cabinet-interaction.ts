import type { PlacedCabinet } from "./cabinet-parametric";

export type Vec2Tuple = readonly [number, number];
export type Vec3Tuple = readonly [number, number, number];

export interface CabinetWorldObb {
  center: [number, number, number];
  /** [widthAlongWall, depthOutFromWall, height] in meters */
  dims: [number, number, number];
  /** Z-rotation in radians matching CabinetEngine basis */
  rotZ: number;
  /** Outward unit normal into room (+Y local) */
  front: [number, number];
  /** Viewer-left tangent along wall (+X local) */
  viewerLeft: [number, number];
  /** Viewer-right tangent along wall (-X local) */
  viewerRight: [number, number];
}

export interface CabinetRayPick {
  cabinet: PlacedCabinet;
  distance: number;
  obb: CabinetWorldObb;
}

export interface SmartWallClampResult {
  anchor: [number, number, number];
  shiftedCm: number;
  clampedSide: "left" | "right" | "centered" | "none";
}

/**
 * Computes orthonormal local axes for a cabinet whose back rests against a wall
 * with outward normal [nx, ny]. Matches `CabinetEngine.getCabinetBasis`.
 */
export function computeCabinetBasis(normal: Vec2Tuple): {
  front: [number, number];
  viewerLeft: [number, number];
  viewerRight: [number, number];
  rotZ: number;
} {
  const len = Math.hypot(normal[0], normal[1]) || 1;
  const fx = normal[0] / len;
  const fy = normal[1] / len;
  const normZero = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);
  // Local +Y = front, Local +X = viewerLeft (facing the cabinet from inside the room)
  const vlx = normZero(fy);
  const vly = normZero(-fx);
  const rotZ = Math.atan2(vly, vlx);
  return {
    front: [normZero(fx), normZero(fy)],
    viewerLeft: [vlx, vly],
    viewerRight: [normZero(-vlx), normZero(-vly)],
    rotZ,
  };
}

/**
 * Rotates a 2D wall/cabinet normal by `quarterTurns` * 90° clockwise (positive) or CCW (negative).
 */
export function rotateNormalQuarterTurns(
  normal: Vec2Tuple,
  quarterTurns: number,
): [number, number] {
  const len = Math.hypot(normal[0], normal[1]) || 1;
  let nx = normal[0] / len;
  let ny = normal[1] / len;
  const steps = ((quarterTurns % 4) + 4) % 4;
  for (let i = 0; i < steps; i++) {
    // 90° clockwise in XY plane: (x, y) -> (y, -x)
    const nextX = ny;
    const nextY = -nx;
    nx = nextX;
    ny = nextY;
  }
  return [Math.abs(nx) < 1e-12 ? 0 : nx, Math.abs(ny) < 1e-12 ? 0 : ny];
}

/**
 * Converts a PlacedCabinet into its exact 3D world-space oriented bounding box.
 */
export function getCabinetWorldObb(item: PlacedCabinet): CabinetWorldObb {
  const basis = computeCabinetBasis(item.normal);
  const w = item.widthCm / 100;
  const d = item.depthCm / 100;
  const h = item.heightCm / 100;
  const baseZ = item.floorZ + item.elevationCm / 100;
  return {
    center: [
      item.anchor[0] + basis.front[0] * (d * 0.5),
      item.anchor[1] + basis.front[1] * (d * 0.5),
      baseZ + h * 0.5,
    ],
    dims: [w, d, h],
    rotZ: basis.rotZ,
    front: basis.front,
    viewerLeft: basis.viewerLeft,
    viewerRight: basis.viewerRight,
  };
}

/**
 * Pure ray-OBB intersection against all placed cabinets in the active unit.
 * Returns the closest hit within `maxDistance` (and closer than `occludeDistance` if provided).
 */
export function pickCabinetByRayObb(
  rayOrigin: Vec3Tuple,
  rayDir: Vec3Tuple,
  cabinets: readonly PlacedCabinet[],
  maxDistance = 9.0,
  occludeDistance = Infinity,
): CabinetRayPick | null {
  const dirLen = Math.hypot(rayDir[0], rayDir[1], rayDir[2]);
  if (dirLen < 1e-6 || cabinets.length === 0) return null;
  const dx = rayDir[0] / dirLen;
  const dy = rayDir[1] / dirLen;
  const dz = rayDir[2] / dirLen;

  let best: CabinetRayPick | null = null;
  const limit = Math.min(maxDistance, occludeDistance);

  for (const cabinet of cabinets) {
    const obb = getCabinetWorldObb(cabinet);
    const [cx, cy, cz] = obb.center;
    const [w, d, h] = obb.dims;
    const [vlx, vly] = obb.viewerLeft;
    const [fx, fy] = obb.front;

    // Transform ray origin & direction into cabinet local OBB frame
    // Local X = viewerLeft, Local Y = front, Local Z = world Z
    const ox = rayOrigin[0] - cx;
    const oy = rayOrigin[1] - cy;
    const oz = rayOrigin[2] - cz;

    const lox = ox * vlx + oy * vly;
    const loy = ox * fx + oy * fy;
    const loz = oz;

    const ldx = dx * vlx + dy * vly;
    const ldy = dx * fx + dy * fy;
    const ldz = dz;

    const hx = w * 0.5 + 0.025;
    const hy = d * 0.5 + 0.025;
    const hz = h * 0.5 + 0.025;

    let tMin = 0.04;
    let tMax = best ? Math.min(best.distance, limit) : limit;

    const slab = (o: number, dir: number, half: number): boolean => {
      if (Math.abs(dir) < 1e-7) {
        return o >= -half && o <= half;
      }
      let t1 = (-half - o) / dir;
      let t2 = (half - o) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      return tMin <= tMax;
    };

    if (!slab(lox, ldx, hx)) continue;
    if (!slab(loy, ldy, hy)) continue;
    if (!slab(loz, ldz, hz)) continue;

    if (tMin >= 0.04 && tMin <= limit) {
      best = { cabinet, distance: tMin, obb };
    }
  }

  return best;
}

/**
 * Automatically slides a wall-mounted or floor-standing cabinet along the wall tangent
 * so it snaps flush to corners instead of clipping through perpendicular walls/doorways.
 *
 * - If only one side clips while the opposite side has spare room, slides cleanly along the wall.
 * - If the entire wall segment is narrower than the cabinet, centers it cleanly between both walls.
 */
export function computeSmartWallClamp(
  anchor: Vec3Tuple,
  normal: Vec2Tuple,
  widthCm: number,
  leftFromCenterM: number | null,
  rightFromCenterM: number | null,
  ventSideCm = 0,
): SmartWallClampResult {
  if (leftFromCenterM === null && rightFromCenterM === null) {
    return {
      anchor: [anchor[0], anchor[1], anchor[2]],
      shiftedCm: 0,
      clampedSide: "none",
    };
  }

  const basis = computeCabinetBasis(normal);
  const halfW = widthCm / 200;
  const padM = Math.max(0.015, Math.min(0.06, ventSideCm / 100));
  const reqHalf = halfW + padM;

  // Positive shift moves along viewerLeft (+X local); negative shift moves along viewerRight (-X local)
  const leftClear = leftFromCenterM !== null ? leftFromCenterM - reqHalf : Infinity;
  const rightClear = rightFromCenterM !== null ? rightFromCenterM - reqHalf : Infinity;

  let shiftLeftM = 0;
  let clampedSide: SmartWallClampResult["clampedSide"] = "none";

  if (leftClear < 0 && rightClear < 0) {
    // Both sides clip -> wall segment is narrower than cabinet; center cleanly between both walls
    if (leftFromCenterM !== null && rightFromCenterM !== null) {
      shiftLeftM = (leftFromCenterM - rightFromCenterM) * 0.5;
      clampedSide = "centered";
    }
  } else if (leftClear < 0) {
    // Clipping on left side -> push toward right (negative viewerLeft)
    const needPushRight = -leftClear;
    const maxPushRight = Number.isFinite(rightClear) ? Math.max(0, rightClear) : needPushRight;
    const actualPush = Math.min(needPushRight, maxPushRight);
    shiftLeftM = -actualPush;
    clampedSide = actualPush > 0.005 ? "left" : "none";
  } else if (rightClear < 0) {
    // Clipping on right side -> push toward left (positive viewerLeft)
    const needPushLeft = -rightClear;
    const maxPushLeft = Number.isFinite(leftClear) ? Math.max(0, leftClear) : needPushLeft;
    const actualPush = Math.min(needPushLeft, maxPushLeft);
    shiftLeftM = actualPush;
    clampedSide = actualPush > 0.005 ? "right" : "none";
  }

  // Cap auto-slide to 1.6m so aiming far from a wall doesn't teleport across the room
  shiftLeftM = Math.max(-1.6, Math.min(1.6, shiftLeftM));

  if (Math.abs(shiftLeftM) < 0.004) {
    return {
      anchor: [anchor[0], anchor[1], anchor[2]],
      shiftedCm: 0,
      clampedSide: "none",
    };
  }

  return {
    anchor: [
      anchor[0] + basis.viewerLeft[0] * shiftLeftM,
      anchor[1] + basis.viewerLeft[1] * shiftLeftM,
      anchor[2],
    ],
    shiftedCm: Math.round(Math.abs(shiftLeftM) * 100),
    clampedSide,
  };
}
