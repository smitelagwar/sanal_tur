/**
 * Pure architectural One-Shot Steadicam Walkthrough Engine ("Kesintisiz Çekim").
 *
 * Computes wall-avoiding, doorway-centered continuous camera paths across a
 * floor-plan walkability grid (e.g. Mustafa Selvi's 4 cm map.bin) OR smooth
 * room-to-room splines for GLB TourPacks without a 2D navigation grid.
 *
 * Strictly zero DOM / Three.js imports so every pathfinding & motion guarantee
 * is deterministically verified with node:test.
 */

import type { CatalogRoom } from "./catalog";
import {
  buildPresentationRoute,
  clamp,
  smootherstep,
  type CinemaPoseSample,
  type CinemaSpeed,
  type CinemaStop,
  type DollhouseScope,
} from "./dollhouse-cinema";

export type WalkNavGrid = {
  data: Uint8Array;
  width: number;
  height: number;
  /** Grid cells per meter (Mustafa Selvi map.bin = 25 cells/m = 4 cm/cell) */
  scale: number;
};

export type EntrancePortal = {
  unit: number;
  x: number;
  y: number;
  /** Unit vector pointing FROM the common landing INTO the apartment */
  dx: number;
  dy: number;
};

/** Exact Mustafa Selvi 2nd floor apartment entrance door portals (matching tour.ts) */
export const SELVI_ENTRANCE_PORTALS: readonly EntrancePortal[] = [
  { unit: 10, x: 14.5, y: 10.94, dx: -1, dy: 0 },
  { unit: 11, x: 14.5, y: 12.36, dx: -1, dy: 0 },
  { unit: 12, x: 23.49, y: 13.25, dx: 0, dy: 1 },
  { unit: 13, x: 32.8, y: 12.36, dx: 1, dy: 0 },
  { unit: 14, x: 32.8, y: 10.94, dx: 1, dy: 0 },
  { unit: 15, x: 23.49, y: 10.05, dx: 0, dy: -1 },
];

export type Point2D = { x: number; y: number };

export type WalkthroughSegment =
  | {
      kind: "walk";
      stopIndex: number;
      startTime: number;
      duration: number;
      /** Dense arc-length sampled centerline points along the walkable path */
      points: Point2D[];
      cumLen: number[];
      totalLen: number;
      /** Target arrival yaw for smooth blend into the destination room */
      arrivalYaw: number;
      arrivalPitch: number;
      startYaw: number;
      startPitch: number;
      /** True only if rooms were disconnected and need a brief gentle veil dissolve */
      disconnected: boolean;
      /** Active room metadata shown while walking this segment */
      room: CatalogRoom;
    }
  | {
      kind: "showcase";
      stopIndex: number;
      startTime: number;
      duration: number;
      room: CatalogRoom;
      stop: CinemaStop;
      entryYaw: number;
      exitYaw: number;
      basePitch: number;
    };

export type WalkthroughTimeline = {
  stops: CinemaStop[];
  segments: WalkthroughSegment[];
  /** Start timestamp (seconds at 1x) when each stop's chapter begins */
  stopStartTimes: number[];
  /** End timestamp (seconds at 1x) when each stop's chapter ends */
  stopEndTimes: number[];
  totalDuration: number;
  startsOutsideDoor: boolean;
};

export type WalkthroughSample = CinemaPoseSample & {
  stopIndex: number;
  stop: CinemaStop;
  /** Progress 0..1 within the active stop chapter */
  stopProgress: number;
  /** Overall timeline progress 0..1 */
  totalProgress: number;
  /** Current phase: walking between rooms vs admiring room */
  phase: "walk" | "showcase";
  /** Approximate instantaneous walking speed (m/s) */
  walkSpeedMps: number;
};

/** Shortest signed angular difference from a -> b in [-PI, PI] */
export function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function lerpAngle(from: number, to: number, t: number): number {
  return from + shortestAngleDelta(from, to) * clamp(t, 0, 1);
}

/** Checks whether world coordinate (x, y) is walkable on a WalkNavGrid */
export function isGridPointWalkable(
  grid: WalkNavGrid,
  x: number,
  y: number,
): boolean {
  const gx = Math.round(x * grid.scale);
  const gy = Math.round(y * grid.scale);
  if (gx < 0 || gy < 0 || gx >= grid.width || gy >= grid.height) return false;
  return grid.data[gx + grid.width * gy] >= 128;
}

/**
 * Checks whether the straight segment from a -> b stays strictly inside
 * walkable grid cells (and optionally maintains a small clearance margin).
 */
export function isLineWalkable(
  grid: WalkNavGrid,
  a: Point2D,
  b: Point2D,
  marginMeters = 0.08,
): boolean {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(2, Math.ceil(dist * grid.scale * 1.15));
  const nx = dist > 1e-5 ? -(b.y - a.y) / dist : 0;
  const ny = dist > 1e-5 ? (b.x - a.x) / dist : 0;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    if (!isGridPointWalkable(grid, px, py)) return false;
    if (marginMeters > 0 && i > 0 && i < steps) {
      if (
        !isGridPointWalkable(grid, px + nx * marginMeters, py + ny * marginMeters) ||
        !isGridPointWalkable(grid, px - nx * marginMeters, py - ny * marginMeters)
      ) {
        return false;
      }
    }
  }
  return true;
}

type CoarseMap = {
  cw: number;
  ch: number;
  factor: number;
  /** 0 = blocked, 1..4 = walkable with wall clearance score */
  clearance: Uint8Array;
};

const coarseCache = new WeakMap<Uint8Array, CoarseMap>();

function buildCoarseMap(grid: WalkNavGrid): CoarseMap {
  const cached = coarseCache.get(grid.data);
  if (cached) return cached;

  const factor = 4; // 16 cm cells on Mustafa Selvi (1190x590 -> 297x147)
  const cw = Math.floor(grid.width / factor);
  const ch = Math.floor(grid.height / factor);
  const walkable = new Uint8Array(cw * ch);

  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let openCount = 0;
      const gx0 = cx * factor;
      const gy0 = cy * factor;
      for (let dy = 0; dy < factor; dy++) {
        const row = (gy0 + dy) * grid.width + gx0;
        for (let dx = 0; dx < factor; dx++) {
          if (grid.data[row + dx] >= 128) openCount++;
        }
      }
      // Require majority walkable so doorways (~5 coarse cells wide) stay cleanly open
      walkable[cx + cy * cw] = openCount >= Math.floor(factor * factor * 0.56) ? 1 : 0;
    }
  }

  // Fast 2-pass Chamfer-style wall clearance (1..4 coarse cells from obstacle)
  const clearance = new Uint8Array(cw * ch);
  for (let i = 0; i < walkable.length; i++) {
    clearance[i] = walkable[i] ? 4 : 0;
  }
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      const idx = cx + cy * cw;
      if (!clearance[idx]) continue;
      const left = cx > 0 ? clearance[idx - 1] : 0;
      const up = cy > 0 ? clearance[idx - cw] : 0;
      clearance[idx] = Math.min(clearance[idx], Math.min(left, up) + 1);
    }
  }
  for (let cy = ch - 1; cy >= 0; cy--) {
    for (let cx = cw - 1; cx >= 0; cx--) {
      const idx = cx + cy * cw;
      if (!clearance[idx]) continue;
      const right = cx < cw - 1 ? clearance[idx + 1] : 0;
      const down = cy < ch - 1 ? clearance[idx + cw] : 0;
      clearance[idx] = Math.min(clearance[idx], Math.min(right, down) + 1);
    }
  }

  const map: CoarseMap = { cw, ch, factor, clearance };
  coarseCache.set(grid.data, map);
  return map;
}

function findNearestWalkableCoarse(
  map: CoarseMap,
  cx: number,
  cy: number,
  maxRadius = 10,
): number {
  const sx = clamp(cx, 0, map.cw - 1);
  const sy = clamp(cy, 0, map.ch - 1);
  if (map.clearance[sx + sy * map.cw] > 0) return sx + sy * map.cw;

  for (let r = 1; r <= maxRadius; r++) {
    let bestIdx = -1;
    let bestClearance = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = sx + dx;
        const ny = sy + dy;
        if (nx < 0 || ny < 0 || nx >= map.cw || ny >= map.ch) continue;
        const idx = nx + ny * map.cw;
        const c = map.clearance[idx];
        if (c > bestClearance) {
          bestClearance = c;
          bestIdx = idx;
        }
      }
    }
    if (bestIdx >= 0) return bestIdx;
  }
  return -1;
}

/**
 * Clearance-weighted 8-connected A* pathfinder on a coarse navigation grid,
 * followed by line-of-sight string-pulling so paths stay centered in hallways
 * and doorways without robotic zigzags or wall clipping.
 */
export function findWalkableGridPath(
  grid: WalkNavGrid,
  start: Point2D,
  goal: Point2D,
): Point2D[] | null {
  if (Math.hypot(goal.x - start.x, goal.y - start.y) < 0.15) {
    return [start, goal];
  }

  // Fast direct-line shortcut if completely clear with generous wall margin
  if (isLineWalkable(grid, start, goal, 0.22)) {
    return [start, goal];
  }

  const map = buildCoarseMap(grid);
  const startCell = findNearestWalkableCoarse(
    map,
    Math.floor((start.x * grid.scale) / map.factor),
    Math.floor((start.y * grid.scale) / map.factor),
  );
  const goalCell = findNearestWalkableCoarse(
    map,
    Math.floor((goal.x * grid.scale) / map.factor),
    Math.floor((goal.y * grid.scale) / map.factor),
  );
  if (startCell < 0 || goalCell < 0) return null;
  if (startCell === goalCell) return [start, goal];

  const total = map.cw * map.ch;
  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);

  const gxGoal = goalCell % map.cw;
  const gyGoal = Math.floor(goalCell / map.cw);

  // Compact binary min-heap for fast A* (<2ms on 297x147)
  const heapNodes: number[] = [];
  const heapF: number[] = [];

  const pushHeap = (node: number, f: number) => {
    let i = heapNodes.length;
    heapNodes.push(node);
    heapF.push(f);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapF[parent] <= f) break;
      heapNodes[i] = heapNodes[parent];
      heapF[i] = heapF[parent];
      i = parent;
    }
    heapNodes[i] = node;
    heapF[i] = f;
  };

  const popHeap = (): number => {
    const top = heapNodes[0];
    const lastNode = heapNodes.pop()!;
    const lastF = heapF.pop()!;
    if (heapNodes.length > 0) {
      let i = 0;
      const len = heapNodes.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < len && heapF[l] < lastF) smallest = l;
        if (r < len && heapF[r] < (smallest === i ? lastF : heapF[l])) {
          smallest = r;
        }
        if (smallest === i) break;
        heapNodes[i] = heapNodes[smallest];
        heapF[i] = heapF[smallest];
        i = smallest;
      }
      heapNodes[i] = lastNode;
      heapF[i] = lastF;
    }
    return top;
  };

  gScore[startCell] = 0;
  pushHeap(
    startCell,
    Math.hypot((startCell % map.cw) - gxGoal, Math.floor(startCell / map.cw) - gyGoal),
  );

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.4142],
    [-1, 1, 1.4142],
    [1, -1, 1.4142],
    [-1, -1, 1.4142],
  ] as const;

  let found = false;
  while (heapNodes.length > 0) {
    const cur = popHeap();
    if (cur === goalCell) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;

    const cx = cur % map.cw;
    const cy = Math.floor(cur / map.cw);
    const curG = gScore[cur];

    for (let d = 0; d < dirs.length; d++) {
      const [dx, dy, stepCost] = dirs[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= map.cw || ny >= map.ch) continue;
      const nIdx = nx + ny * map.cw;
      if (closed[nIdx]) continue;
      const clear = map.clearance[nIdx];
      if (clear === 0) continue;

      // Prevent diagonal corner-cutting across walls
      if (dx !== 0 && dy !== 0) {
        if (
          map.clearance[cx + dx + cy * map.cw] === 0 ||
          map.clearance[cx + (cy + dy) * map.cw] === 0
        ) {
          continue;
        }
      }

      // Gently prefer center of hallways & rooms over wall-hugging cells
      const wallPenalty = (4 - clear) * 0.42;
      const tentativeG = curG + stepCost + wallPenalty;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        cameFrom[nIdx] = cur;
        const h = Math.hypot(nx - gxGoal, ny - gyGoal);
        pushHeap(nIdx, tentativeG + h);
      }
    }
  }

  if (!found) return null;

  // Reconstruct world-space path
  const raw: Point2D[] = [];
  let node = goalCell;
  while (node >= 0) {
    const cx = node % map.cw;
    const cy = Math.floor(node / map.cw);
    raw.push({
      x: ((cx + 0.5) * map.factor) / grid.scale,
      y: ((cy + 0.5) * map.factor) / grid.scale,
    });
    if (node === startCell) break;
    node = cameFrom[node];
  }
  raw.reverse();
  raw[0] = start;
  raw[raw.length - 1] = goal;

  // String-pulling (line-of-sight simplification) with wall clearance safety
  const pulled: Point2D[] = [raw[0]];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    let furthest = anchor + 1;
    for (let probe = raw.length - 1; probe > anchor + 1; probe--) {
      if (isLineWalkable(grid, raw[anchor], raw[probe], 0.16)) {
        furthest = probe;
        break;
      }
    }
    pulled.push(raw[furthest]);
    anchor = furthest;
  }

  return pulled;
}

/**
 * Gently rounds sharp corners via Chaikin subdivision while verifying every
 * smoothed point stays inside the walkable grid (if a grid is supplied), then
 * resamples into evenly spaced arc-length points for buttery camera velocity.
 */
function smoothAndSamplePath(
  waypoints: Point2D[],
  grid?: WalkNavGrid | null,
): { points: Point2D[]; cumLen: number[]; totalLen: number } {
  let pts = waypoints;
  if (pts.length >= 3) {
    for (let pass = 0; pass < 2; pass++) {
      const next: Point2D[] = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const q = { x: a.x * 0.76 + b.x * 0.24, y: a.y * 0.76 + b.y * 0.24 };
        const r = { x: a.x * 0.24 + b.x * 0.76, y: a.y * 0.24 + b.y * 0.76 };
        if (i === 0) {
          next.push(r);
        } else if (i === pts.length - 2) {
          next.push(q);
        } else {
          next.push(q, r);
        }
      }
      next.push(pts[pts.length - 1]);
      // Only keep subdivision pass if it never cuts into a wall
      const allSafe =
        !grid ||
        next.every((p, idx) =>
          idx === 0 || idx === next.length - 1
            ? true
            : isGridPointWalkable(grid, p.x, p.y),
        );
      if (allSafe) pts = next;
      else break;
    }
  }

  // Resample densely every ~12 cm for crisp arc-length lookups
  const sampled: Point2D[] = [pts[0]];
  const cumLen: number[] = [0];
  let total = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-4) continue;
    const steps = Math.max(1, Math.ceil(segLen / 0.12));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = a.x + (b.x - a.x) * t;
      const py = a.y + (b.y - a.y) * t;
      const prev = sampled[sampled.length - 1];
      total += Math.hypot(px - prev.x, py - prev.y);
      sampled.push({ x: px, y: py });
      cumLen.push(total);
    }
  }

  return { points: sampled, cumLen, totalLen: total };
}

function samplePolylineAtDist(
  points: Point2D[],
  cumLen: number[],
  dist: number,
): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (dist <= 0 || points.length === 1) return points[0];
  const last = cumLen[cumLen.length - 1];
  if (dist >= last) return points[points.length - 1];

  // Binary search segment
  let lo = 0;
  let hi = cumLen.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumLen[mid] <= dist) lo = mid;
    else hi = mid;
  }
  const segSpan = Math.max(1e-6, cumLen[hi] - cumLen[lo]);
  const t = (dist - cumLen[lo]) / segSpan;
  return {
    x: points[lo].x + (points[hi].x - points[lo].x) * t,
    y: points[lo].y + (points[hi].y - points[lo].y) * t,
  };
}

function findUnitEntranceStart(
  unit: number,
  portals: readonly EntrancePortal[] | undefined,
  grid: WalkNavGrid | null | undefined,
): { start: Point2D; doorPoint: Point2D; entryYaw: number } | null {
  if (!portals || unit === 0) return null;
  const portal = portals.find((p) => p.unit === unit);
  if (!portal) return null;

  // Start ~1.65 m outside the apartment door in Kat Holü facing the door number plate
  const candidates = [1.65, 1.35, 1.05];
  for (const back of candidates) {
    const sx = portal.x - portal.dx * back;
    const sy = portal.y - portal.dy * back;
    if (!grid || isGridPointWalkable(grid, sx, sy)) {
      return {
        start: { x: sx, y: sy },
        doorPoint: { x: portal.x + portal.dx * 0.35, y: portal.y + portal.dy * 0.35 },
        entryYaw: Math.atan2(portal.dx, portal.dy),
      };
    }
  }
  return null;
}

/**
 * Builds a complete, continuous, one-shot handheld architectural walkthrough
 * timeline ("Kesintisiz Çekim") for any TourProject.
 *
 * When a WalkNavGrid + EntrancePortal exist:
 * 1. Opens in the outer hallway facing the apartment's 3D entrance door,
 * 2. Walks through the opening door straight into Antre,
 * 3. Continuously walks room-to-room along wall-cleared doorway paths,
 *    pausing gently in each room for a calm architectural showcase pan.
 */
export function buildWalkthroughTimeline(params: {
  rooms: readonly CatalogRoom[];
  activeUnit: number;
  unitLabels?: Record<string, string>;
  scope: DollhouseScope;
  grid?: WalkNavGrid | null;
  portals?: readonly EntrancePortal[];
  /** Average walking speed at 1x (meters/second) */
  walkSpeedMps?: number;
}): WalkthroughTimeline {
  const {
    rooms,
    activeUnit,
    unitLabels,
    scope,
    grid = null,
    portals,
    walkSpeedMps = 1.38,
  } = params;

  const stops = buildPresentationRoute({
    rooms,
    activeUnit,
    unitLabels,
    scope,
  });

  if (stops.length === 0) {
    return {
      stops: [],
      segments: [],
      stopStartTimes: [],
      stopEndTimes: [],
      totalDuration: 0,
      startsOutsideDoor: false,
    };
  }

  const segments: WalkthroughSegment[] = [];
  const stopStartTimes: number[] = [];
  const stopEndTimes: number[] = [];
  let cursorTime = 0;
  let startsOutsideDoor = false;

  // Determine whether we can open outside the active unit's front door!
  const firstStop = stops[0];
  const entrance = findUnitEntranceStart(firstStop.room.unit, portals, grid);

  let prevPoint: Point2D = { x: firstStop.room.x, y: firstStop.room.y };
  let prevYaw = firstStop.room.yaw;
  let prevPitch = firstStop.pitchStart;

  if (entrance) {
    const insidePath = grid
      ? findWalkableGridPath(grid, entrance.doorPoint, {
          x: firstStop.room.x,
          y: firstStop.room.y,
        })
      : [entrance.doorPoint, { x: firstStop.room.x, y: firstStop.room.y }];

    if (insidePath && insidePath.length >= 2) {
      startsOutsideDoor = true;
      const fullIntroWaypoints: Point2D[] = [
        entrance.start,
        ...insidePath,
      ];
      const sampled = smoothAndSamplePath(fullIntroWaypoints, grid);
      // Calm opening pace as the camera approaches and steps through the opening door
      const introDuration = clamp(sampled.totalLen / (walkSpeedMps * 0.78) + 0.85, 2.6, 6.2);

      stopStartTimes.push(cursorTime);
      segments.push({
        kind: "walk",
        stopIndex: 0,
        startTime: cursorTime,
        duration: introDuration,
        points: sampled.points,
        cumLen: sampled.cumLen,
        totalLen: sampled.totalLen,
        startYaw: entrance.entryYaw,
        startPitch: -0.05,
        arrivalYaw: firstStop.room.yaw,
        arrivalPitch: (firstStop.pitchStart + firstStop.pitchEnd) * 0.5,
        disconnected: false,
        room: firstStop.room,
      });
      cursorTime += introDuration;
      prevPoint = { x: firstStop.room.x, y: firstStop.room.y };
      prevYaw = firstStop.room.yaw;
      prevPitch = (firstStop.pitchStart + firstStop.pitchEnd) * 0.5;
    }
  }

  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    const nextStop = stops[i + 1] ?? null;

    if (i > 0) {
      stopStartTimes.push(cursorTime);
      const targetPt: Point2D = { x: stop.room.x, y: stop.room.y };
      const gridPath = grid ? findWalkableGridPath(grid, prevPoint, targetPt) : null;
      const disconnected = Boolean(grid && !gridPath);
      const rawWaypoints = gridPath ?? [prevPoint, targetPt];
      const sampled = smoothAndSamplePath(rawWaypoints, gridPath ? grid : null);

      const walkDuration = disconnected
        ? 1.6
        : clamp(sampled.totalLen / walkSpeedMps + 0.45, 1.5, 9.5);

      segments.push({
        kind: "walk",
        stopIndex: i,
        startTime: cursorTime,
        duration: walkDuration,
        points: sampled.points,
        cumLen: sampled.cumLen,
        totalLen: sampled.totalLen,
        startYaw: prevYaw,
        startPitch: prevPitch,
        arrivalYaw: stop.room.yaw,
        arrivalPitch: (stop.pitchStart + stop.pitchEnd) * 0.5,
        disconnected,
        room: stop.room,
      });
      cursorTime += walkDuration;
    } else if (stopStartTimes.length === 0) {
      stopStartTimes.push(cursorTime);
    }

    // Peek toward the next room's doorway exit heading so the end of the showcase pan flows naturally!
    let exitYaw = stop.room.yaw + stop.panHalfRad * 0.7;
    if (nextStop) {
      const peekPath = grid
        ? findWalkableGridPath(
            grid,
            { x: stop.room.x, y: stop.room.y },
            { x: nextStop.room.x, y: nextStop.room.y },
          )
        : null;
      const nextWaypoint =
        peekPath && peekPath.length >= 2
          ? peekPath[1]
          : { x: nextStop.room.x, y: nextStop.room.y };
      const dx = nextWaypoint.x - stop.room.x;
      const dy = nextWaypoint.y - stop.room.y;
      if (Math.hypot(dx, dy) > 0.15) {
        exitYaw = Math.atan2(dx, dy);
      }
    }

    // Calm architectural showcase pause inside the room (with extra breathing room if turning around to exit)
    const turnAngle = Math.abs(shortestAngleDelta(stop.room.yaw, exitYaw));
    const turnBonus = turnAngle > 1.2 ? (turnAngle - 1.2) * 0.65 : 0;
    const showcaseDuration = clamp(stop.dwellSeconds * 0.64 + turnBonus, 2.6, 5.2);
    const basePitch = (stop.pitchStart + stop.pitchEnd) * 0.5;

    segments.push({
      kind: "showcase",
      stopIndex: i,
      startTime: cursorTime,
      duration: showcaseDuration,
      room: stop.room,
      stop,
      entryYaw: stop.room.yaw,
      exitYaw,
      basePitch,
    });
    cursorTime += showcaseDuration;
    stopEndTimes.push(cursorTime);

    prevPoint = { x: stop.room.x, y: stop.room.y };
    prevYaw = exitYaw;
    prevPitch = basePitch;
  }

  return {
    stops,
    segments,
    stopStartTimes,
    stopEndTimes,
    totalDuration: cursorTime,
    startsOutsideDoor,
  };
}

/**
 * Evaluates the exact handheld steadicam camera pose at any `timelineSeconds`
 * (measured in 1x timeline seconds) along a WalkthroughTimeline.
 */
export function evaluateWalkthroughAtTime(params: {
  timeline: WalkthroughTimeline;
  timelineSeconds: number;
  speed: CinemaSpeed;
  eyeHeight?: number;
  reducedMotion?: boolean;
}): WalkthroughSample | null {
  const {
    timeline,
    timelineSeconds,
    speed,
    eyeHeight = 1.54,
    reducedMotion = false,
  } = params;

  if (timeline.segments.length === 0 || timeline.stops.length === 0) return null;
  const totalDur = Math.max(0.1, timeline.totalDuration);
  const t = clamp(timelineSeconds, 0, totalDur);

  // Locate active segment
  let seg = timeline.segments[timeline.segments.length - 1];
  for (let i = 0; i < timeline.segments.length; i++) {
    const s = timeline.segments[i];
    if (t <= s.startTime + s.duration || i === timeline.segments.length - 1) {
      seg = s;
      break;
    }
  }

  const stop = timeline.stops[seg.stopIndex] ?? timeline.stops[0];
  const localT = clamp((t - seg.startTime) / Math.max(1e-4, seg.duration), 0, 1);
  const stopStart = timeline.stopStartTimes[seg.stopIndex] ?? 0;
  const stopEnd = timeline.stopEndTimes[seg.stopIndex] ?? totalDur;
  const stopProgress = clamp(
    (t - stopStart) / Math.max(1e-4, stopEnd - stopStart),
    0,
    1,
  );
  const motionScale = reducedMotion ? 0.15 : 1;
  const baseZ = stop.room.eye ?? eyeHeight;

  if (seg.kind === "walk") {
    // Smooth acceleration & deceleration along the path
    const sCurve = smootherstep(0, 1, localT);
    const dist = sCurve * seg.totalLen;
    const pos = samplePolylineAtDist(seg.points, seg.cumLen, dist);

    // Look ahead ~1.45 m along the smoothed curve so corners turn like a human cameraman
    const lookAheadDist = Math.min(seg.totalLen, dist + Math.min(1.55, seg.totalLen * 0.35 + 0.35));
    const ahead = samplePolylineAtDist(seg.points, seg.cumLen, lookAheadDist);
    const tangentDx = ahead.x - pos.x;
    const tangentDy = ahead.y - pos.y;
    const travelYaw =
      Math.hypot(tangentDx, tangentDy) > 0.06
        ? Math.atan2(tangentDx, tangentDy)
        : seg.arrivalYaw;

    // Smoothly blend start yaw -> corridor travel heading -> destination room hero yaw
    const startBlend = smootherstep(0, 0.34, localT);
    const arriveBlend = smootherstep(0.64, 1, localT);
    let yaw = lerpAngle(seg.startYaw, travelYaw, startBlend);
    yaw = lerpAngle(yaw, seg.arrivalYaw, arriveBlend);

    // Calm level walking pitch, easing into room's architectural pitch upon arrival
    const walkPitch = -0.07;
    let pitch = seg.startPitch + (walkPitch - seg.startPitch) * startBlend;
    pitch = pitch + (seg.arrivalPitch - pitch) * arriveBlend;

    // Instantaneous speed profile (bell curve peaking mid-walk, 0 at endpoints)
    const speedEnvelope = Math.sin(localT * Math.PI);
    const walkSpeedMps =
      (seg.totalLen / Math.max(0.2, seg.duration)) * speed * 1.45 * speedEnvelope;

    // Gentle organic handheld steadicam gait (subtle vertical & micro-sway, never nauseating)
    const stridePhase = dist * 3.9;
    const bobZ = Math.sin(stridePhase) * 0.017 * speedEnvelope * motionScale;
    const sway = Math.cos(stridePhase * 0.5) * 0.012 * speedEnvelope * motionScale;
    const sideX = Math.cos(yaw);
    const sideY = -Math.sin(yaw);

    // Zero transition veil during continuous connected walking! Brief dissolve ONLY if disconnected or very start/end of full reel.
    let veilAlpha = 0;
    if (seg.disconnected) {
      const fadeOut = smootherstep(0.18, 0.45, localT);
      const fadeIn = 1 - smootherstep(0.55, 0.84, localT);
      veilAlpha = clamp(Math.min(fadeOut, fadeIn) * 1.15, 0, 1);
    } else if (seg.stopIndex === 0 && localT < 0.08) {
      veilAlpha = 1 - smootherstep(0, 0.08, localT);
    }

    return {
      x: pos.x + sideX * sway,
      y: pos.y + sideY * sway,
      z: baseZ + bobZ,
      yaw,
      pitch,
      progress: stopProgress,
      stopProgress,
      totalProgress: t / totalDur,
      veilAlpha,
      stopIndex: seg.stopIndex,
      stop,
      phase: "walk",
      walkSpeedMps,
    };
  }

  // Showcase phase: gentle handheld steadicam pan admiring the room before smoothly turning toward next doorway
  const turnToExit = smootherstep(0.46, 1, localT);
  const panWave =
    Math.sin(localT * Math.PI * 1.15) *
    seg.stop.panHalfRad *
    0.72 *
    motionScale *
    (1 - turnToExit * 0.7);
  const admiredYaw = seg.entryYaw + panWave;
  const yaw = lerpAngle(admiredYaw, seg.exitYaw, turnToExit);

  const pitch =
    seg.basePitch + Math.sin(localT * Math.PI) * 0.025 * motionScale;

  // Ultra-subtle handheld breathing float (~1 cm) while admiring the room
  const breathZ = Math.sin(localT * Math.PI * 2) * 0.009 * motionScale;
  const drift = (smootherstep(0, 1, localT) - 0.5) * 0.08 * motionScale;
  const x = seg.room.x + Math.sin(seg.entryYaw) * drift;
  const y = seg.room.y + Math.cos(seg.entryYaw) * drift;

  // Soft fade-out only on the very final 8% of the entire walkthrough reel before looping
  const isFinalSegment = seg === timeline.segments[timeline.segments.length - 1];
  const veilAlpha =
    isFinalSegment && localT > 0.9
      ? smootherstep(0.9, 1, localT)
      : 0;

  return {
    x,
    y,
    z: baseZ + breathZ,
    yaw,
    pitch,
    progress: stopProgress,
    stopProgress,
    totalProgress: t / totalDur,
    veilAlpha,
    stopIndex: seg.stopIndex,
    stop,
    phase: "showcase",
    walkSpeedMps: 0,
  };
}
