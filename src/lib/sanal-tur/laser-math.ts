export type Vec3 = [number, number, number];

export type SurfaceKind = "wall" | "floor" | "ceiling" | "object";

export type DrawShapeKind = "line" | "arrow" | "circle" | "rect" | "pen";

export type NoteCategory =
  | "defect"
  | "missing"
  | "repair"
  | "check"
  | "socket"
  | "note";

export type LevelLaserMode = "off" | "horizontal" | "vertical" | "cross";

export type LevelLaserColor = "green" | "red";

export type LevelLaserState = {
  mode: LevelLaserMode;
  color: LevelLaserColor;
  origin: Vec3;
  yaw: number;
  floorZ: number;
  roomId: number;
};

export type ElevationInfo = {
  floorZ: number;
  heightM: number;
  heightCm: number;
  label: string;
  shortLabel: string;
  dropStart: Vec3;
  dropEnd: Vec3;
};

export type MeasurementInfo = {
  totalM: number;
  totalCm: number;
  horizontalM: number;
  horizontalCm: number;
  deltaZM: number;
  deltaZCm: number;
  kotACm: number;
  kotBCm: number;
  midpoint: Vec3;
  sameSurface: boolean;
  summary: string;
  detail: string;
};

export type SoloItemKind = "measure" | "kot" | "note" | "draw" | "laser-pin";

export type SoloCameraPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roomId: number;
  unit: number;
};

export type WallTextScale = "sm" | "md" | "lg";

export type SoloLaserItem = {
  id: string;
  code: string;
  kind: SoloItemKind;
  drawShape?: DrawShapeKind;
  category?: NoteCategory;
  status: "open" | "done";
  roomId: number;
  unit: number;
  roomLabel: string;
  surface: SurfaceKind;
  objectId?: string;
  objectLabel?: string;
  world: Vec3;
  normal: Vec3;
  endNormal?: Vec3;
  points?: Vec3[];
  floorZ: number;
  elevationCm: number;
  measurement?: MeasurementInfo;
  text: string;
  textScale?: WallTextScale;
  color: string;
  createdAt: string;
  cameraPose?: SoloCameraPose;
};

export type SoloLaserStore = {
  schema: "selvi-laser-v1";
  items: SoloLaserItem[];
};

export const NOTE_CATEGORIES: Record<
  NoteCategory,
  { label: string; prefix: string; color: string }
> = {
  defect: { label: "Hatalı", prefix: "H", color: "#ef4444" },
  missing: { label: "Eksik", prefix: "E", color: "#f97316" },
  repair: { label: "Tamir", prefix: "T", color: "#f59e0b" },
  check: { label: "Kontrol", prefix: "K", color: "#38bdf8" },
  socket: { label: "Priz / Hat", prefix: "P", color: "#eab308" },
  note: { label: "Not", prefix: "N", color: "#2dd4bf" },
};

export const LEVEL_PRESETS_CM = [
  { cm: 30, label: "+30 cm", desc: "Priz" },
  { cm: 110, label: "+110 cm", desc: "Anahtar" },
  { cm: 150, label: "+150 cm", desc: "Aplik" },
  { cm: 210, label: "+210 cm", desc: "Kapı üstü" },
  { cm: 245, label: "+245 cm", desc: "Kiriş altı" },
] as const;

export const SURFACE_LABELS: Record<SurfaceKind, string> = {
  wall: "Duvar",
  ceiling: "Tavan / Kiriş",
  floor: "Zemin",
  object: "Eşya",
};

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatCm(cm: number): string {
  const fixed = round1(cm);
  return fixed.toLocaleString("tr-TR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function formatDistance(cm: number): string {
  const abs = Math.abs(cm);
  if (abs >= 100) {
    const meters = abs / 100;
    return `${formatCm(abs)} cm (${meters.toLocaleString("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} m)`;
  }
  return `${formatCm(abs)} cm`;
}

export function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-8) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function computeElevation(world: Vec3, floorZ = 0): ElevationInfo {
  const safeFloor = Number.isFinite(floorZ) ? floorZ : 0;
  const heightM = Math.max(0, world[2] - safeFloor);
  const heightCm = round1(heightM * 100);
  const formatted = formatCm(heightCm);
  return {
    floorZ: safeFloor,
    heightM,
    heightCm,
    label: `Kot +${formatted} cm`,
    shortLabel: `+${formatted} cm`,
    dropStart: [world[0], world[1], safeFloor],
    dropEnd: [world[0], world[1], world[2]],
  };
}

export function computeMeasurement(
  a: Vec3,
  b: Vec3,
  floorZ = 0,
  sameSurface = false,
): MeasurementInfo {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const totalM = Math.hypot(dx, dy, dz);
  const horizontalM = Math.hypot(dx, dy);
  const totalCm = round1(totalM * 100);
  const horizontalCm = round1(horizontalM * 100);
  const deltaZCm = round1(dz * 100);
  const kotACm = computeElevation(a, floorZ).heightCm;
  const kotBCm = computeElevation(b, floorZ).heightCm;
  const midpoint: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

  const sign = deltaZCm >= 0 ? "+" : "";
  const summary = `${formatCm(totalCm)} cm`;
  const parts = [`Yatay ${formatCm(horizontalCm)} cm`];
  if (Math.abs(deltaZCm) >= 0.2) {
    parts.push(`ΔKot ${sign}${formatCm(deltaZCm)} cm`);
  }
  parts.push(`Kot ${formatCm(kotACm)}→${formatCm(kotBCm)} cm`);

  return {
    totalM,
    totalCm,
    horizontalM,
    horizontalCm,
    deltaZM: dz,
    deltaZCm,
    kotACm,
    kotBCm,
    midpoint,
    sameSurface,
    summary,
    detail: parts.join(" · "),
  };
}

/**
 * Orthonormal tangent basis (u, v) on any surface plane with unit normal `n`.
 * For vertical walls (|nz| < 0.85), `v` aligns with world Z-up and `u` runs horizontally along the wall.
 * For horizontal floors/ceilings (|nz| >= 0.85), `u` aligns with +X and `v` with ±Y.
 */
export function basisForNormal(rawNormal: Vec3): { u: Vec3; v: Vec3; n: Vec3 } {
  const n = normalize3(rawNormal);
  if (Math.abs(n[2]) >= 0.85) {
    const u: Vec3 = [1, 0, 0];
    const v = normalize3(cross3(n, u));
    const uOrtho = normalize3(cross3(v, n));
    return { u: uOrtho, v, n };
  }
  const worldUp: Vec3 = [0, 0, 1];
  const u = normalize3(cross3(worldUp, n));
  const v = normalize3(cross3(n, u));
  return { u, v, n };
}

export function projectOntoPlane(point: Vec3, origin: Vec3, normal: Vec3): Vec3 {
  const n = normalize3(normal);
  const d = dot3(sub3(point, origin), n);
  return sub3(point, scale3(n, d));
}

export function buildSurfaceShapePoints(
  kind: DrawShapeKind,
  start: Vec3,
  end: Vec3,
  normal: Vec3,
): Vec3[] {
  const { u, v, n } = basisForNormal(normal);
  const endOnPlane = projectOntoPlane(end, start, n);
  const delta = sub3(endOnPlane, start);
  const distance = Math.hypot(delta[0], delta[1], delta[2]);

  if (kind === "circle") {
    const radius = Math.max(0.015, distance);
    const segments = 48;
    return Array.from({ length: segments + 1 }, (_, i) => {
      const t = (i / segments) * Math.PI * 2;
      const cu = Math.cos(t) * radius;
      const sv = Math.sin(t) * radius;
      return add3(start, add3(scale3(u, cu), scale3(v, sv)));
    });
  }

  if (kind === "rect") {
    const du = dot3(delta, u);
    const dv = dot3(delta, v);
    const p00 = start;
    const p10 = add3(start, scale3(u, du));
    const p11 = add3(p10, scale3(v, dv));
    const p01 = add3(start, scale3(v, dv));
    return [p00, p10, p11, p01, p00];
  }

  if (kind === "arrow" && distance > 1e-4) {
    const dir = scale3(delta, 1 / distance);
    const perp = normalize3(cross3(n, dir));
    const headLen = Math.min(0.24, Math.max(0.06, distance * 0.22));
    const headWidth = headLen * 0.48;
    const base = sub3(endOnPlane, scale3(dir, headLen));
    const wing1 = add3(base, scale3(perp, headWidth));
    const wing2 = sub3(base, scale3(perp, headWidth));
    return [start, endOnPlane, wing1, endOnPlane, wing2];
  }

  return [start, endOnPlane];
}

export function buildDimensionTicks(
  a: Vec3,
  b: Vec3,
  normal: Vec3,
  tickHalfLen = 0.055,
): [Vec3, Vec3][] {
  const delta = sub3(b, a);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-4) return [];
  const dir = scale3(delta, 1 / len);
  const n = normalize3(normal);
  let perp = cross3(n, dir);
  if (Math.hypot(perp[0], perp[1], perp[2]) < 0.15) {
    perp = cross3([0, 0, 1], dir);
    if (Math.hypot(perp[0], perp[1], perp[2]) < 0.15) {
      perp = cross3([1, 0, 0], dir);
    }
  }
  const p = scale3(normalize3(perp), tickHalfLen);
  return [
    [sub3(a, p), add3(a, p)],
    [sub3(b, p), add3(b, p)],
  ];
}

export type LaserRaySample = {
  point: Vec3;
  normal?: Vec3;
  valid: boolean;
  dist: number;
};

/**
 * Splits a radial 360° (or planar) sweep of ray hits into crisp continuous wall/surface
 * polyline segments so laser beams never bridge falsely across doorways or depth jumps.
 */
export function segmentLaserHits(
  samples: LaserRaySample[],
  maxGap = 0.42,
  closed = true,
  maxDistJump?: number,
): Vec3[][] {
  const jumpLimit = maxDistJump ?? Math.min(maxGap * 1.15, 0.34);
  const segments: Vec3[][] = [];
  let current: Vec3[] = [];
  let prevDist = 0;

  const flush = () => {
    if (current.length >= 2) segments.push(current);
    current = [];
  };

  for (const s of samples) {
    if (!s.valid) {
      flush();
      continue;
    }
    if (current.length > 0) {
      const prev = current[current.length - 1];
      const gap = dist3(prev, s.point);
      const distJump = Math.abs(s.dist - prevDist);
      if (gap > maxGap || distJump > jumpLimit) {
        flush();
      }
    }
    current.push(s.point);
    prevDist = s.dist;
  }
  flush();

  if (closed && segments.length >= 2) {
    const first = segments[0];
    const last = segments[segments.length - 1];
    if (dist3(last[last.length - 1], first[0]) <= maxGap) {
      segments[0] = [...last, ...first];
      segments.pop();
    }
  } else if (closed && segments.length === 1) {
    const seg = segments[0];
    if (seg.length >= 3 && dist3(seg[seg.length - 1], seg[0]) <= maxGap) {
      seg.push(seg[0]);
    }
  }

  return segments;
}

export type Segment2D = [number, number, number, number];

function sliceTriangleAgainstSignedDists(
  u0: number, v0: number, d0: number,
  u1: number, v1: number, d1: number,
  u2: number, v2: number, d2: number,
  out: Segment2D[],
) {
  // Fast reject: all vertices strictly on one side of the plane
  if ((d0 > 1e-6 && d1 > 1e-6 && d2 > 1e-6) || (d0 < -1e-6 && d1 < -1e-6 && d2 < -1e-6)) {
    return;
  }

  let pts = 0;
  let ax = 0, ay = 0, bx = 0, by = 0;

  const pushPt = (x: number, y: number) => {
    if (pts === 0) {
      ax = x;
      ay = y;
      pts = 1;
    } else if (pts === 1) {
      if (Math.hypot(x - ax, y - ay) > 1e-5) {
        bx = x;
        by = y;
        pts = 2;
      }
    }
  };

  const checkEdge = (ua: number, va: number, da: number, ub: number, vb: number, db: number) => {
    if (Math.abs(da) <= 1e-6) {
      pushPt(ua, va);
      return;
    }
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      pushPt(ua + (ub - ua) * t, va + (vb - va) * t);
    }
  };

  checkEdge(u0, v0, d0, u1, v1, d1);
  checkEdge(u1, v1, d1, u2, v2, d2);
  checkEdge(u2, v2, d2, u0, v0, d0);

  if (pts === 2) {
    out.push([ax, ay, bx, by]);
  }
}

/**
 * Intersects a flat Float32Array of world-space triangles (9 floats per tri)
 * with the horizontal plane Z = planeZ and returns 2D segments relative to (originX, originY).
 */
export function sliceHorizontalPlaneTriangles(
  tris: Float32Array,
  planeZ: number,
  originX: number,
  originY: number,
  maxRange = 15,
): Segment2D[] {
  const out: Segment2D[] = [];
  const len = tris.length;
  for (let i = 0; i + 8 < len; i += 9) {
    const z0 = tris[i + 2];
    const z1 = tris[i + 5];
    const z2 = tris[i + 8];
    const d0 = z0 - planeZ;
    const d1 = z1 - planeZ;
    const d2 = z2 - planeZ;
    if ((d0 > 1e-6 && d1 > 1e-6 && d2 > 1e-6) || (d0 < -1e-6 && d1 < -1e-6 && d2 < -1e-6)) {
      continue;
    }
    const x0 = tris[i] - originX;
    const y0 = tris[i + 1] - originY;
    const x1 = tris[i + 3] - originX;
    const y1 = tris[i + 4] - originY;
    const x2 = tris[i + 6] - originX;
    const y2 = tris[i + 7] - originY;

    // Cheap XY range rejection
    if (
      (x0 > maxRange && x1 > maxRange && x2 > maxRange) ||
      (x0 < -maxRange && x1 < -maxRange && x2 < -maxRange) ||
      (y0 > maxRange && y1 > maxRange && y2 > maxRange) ||
      (y0 < -maxRange && y1 < -maxRange && y2 < -maxRange)
    ) {
      continue;
    }

    sliceTriangleAgainstSignedDists(x0, y0, d0, x1, y1, d1, x2, y2, d2, out);
  }
  return out;
}

/**
 * Intersects world-space triangles with a vertical plane passing through (originX, originY, originZ)
 * spanned by horizontal unit vector (planeDirX, planeDirY, 0) and world Z (0, 0, 1).
 * Returns 2D segments in (u = along planeDir, v = z - originZ) coordinates.
 */
export function sliceVerticalPlaneTriangles(
  tris: Float32Array,
  originX: number,
  originY: number,
  originZ: number,
  planeDirX: number,
  planeDirY: number,
  maxRange = 15,
): Segment2D[] {
  const out: Segment2D[] = [];
  const normX = -planeDirY;
  const normY = planeDirX;
  const len = tris.length;

  for (let i = 0; i + 8 < len; i += 9) {
    const x0 = tris[i] - originX;
    const y0 = tris[i + 1] - originY;
    const x1 = tris[i + 3] - originX;
    const y1 = tris[i + 4] - originY;
    const x2 = tris[i + 6] - originX;
    const y2 = tris[i + 7] - originY;

    const d0 = x0 * normX + y0 * normY;
    const d1 = x1 * normX + y1 * normY;
    const d2 = x2 * normX + y2 * normY;
    if ((d0 > 1e-6 && d1 > 1e-6 && d2 > 1e-6) || (d0 < -1e-6 && d1 < -1e-6 && d2 < -1e-6)) {
      continue;
    }

    const u0 = x0 * planeDirX + y0 * planeDirY;
    const u1 = x1 * planeDirX + y1 * planeDirY;
    const u2 = x2 * planeDirX + y2 * planeDirY;
    if (
      (u0 > maxRange && u1 > maxRange && u2 > maxRange) ||
      (u0 < -maxRange && u1 < -maxRange && u2 < -maxRange)
    ) {
      continue;
    }

    const v0 = tris[i + 2] - originZ;
    const v1 = tris[i + 5] - originZ;
    const v2 = tris[i + 8] - originZ;

    sliceTriangleAgainstSignedDists(u0, v0, d0, u1, v1, d1, u2, v2, d2, out);
  }
  return out;
}

/**
 * Sweeps `steps` radial 2D rays from (0, 0) against pre-sliced 2D segments.
 * Returns a Float64Array of length `steps` containing nearest hit distance in [minDist, maxDist], or -1 on miss.
 */
export function sweep2DSegments(
  segments: Segment2D[],
  steps: number,
  minDist = 0.08,
  maxDist = 14.2,
): Float64Array {
  const dists = new Float64Array(steps);
  dists.fill(-1);
  if (segments.length === 0 || steps <= 0) return dists;

  const cosTable = new Float64Array(steps);
  const sinTable = new Float64Array(steps);
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
  }

  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    const ax = seg[0];
    const ay = seg[1];
    const sx = seg[2] - ax;
    const sy = seg[3] - ay;
    // Quick distance-squared culling if both endpoints are beyond maxDist
    if (
      Math.min(ax, seg[2]) > maxDist ||
      Math.max(ax, seg[2]) < -maxDist ||
      Math.min(ay, seg[3]) > maxDist ||
      Math.max(ay, seg[3]) < -maxDist
    ) {
      continue;
    }

    for (let i = 0; i < steps; i++) {
      const dx = cosTable[i];
      const dy = sinTable[i];
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-8) continue;
      // Ray: t * (dx, dy) = (ax, ay) + u * (sx, sy)
      const t = (ax * sy - ay * sx) / denom;
      if (t < minDist || t > maxDist) continue;
      const prev = dists[i];
      if (prev >= 0 && t >= prev) continue;
      const u = (ax * dy - ay * dx) / denom;
      if (u >= -1e-4 && u <= 1 + 1e-4) {
        dists[i] = t;
      }
    }
  }

  return dists;
}

/**
 * Selects well-spaced label anchors along the longest laser segments so
 * elevation badges (+110,0 cm) stay readable around the room without crowding.
 */
export function pickBadgeAnchors(
  segments: Vec3[][],
  minSegLen = 1.1,
  maxBadges = 4,
): Array<{ point: Vec3; length: number }> {
  const candidates: Array<{ point: Vec3; length: number }> = [];
  for (const seg of segments) {
    let total = 0;
    for (let i = 1; i < seg.length; i++) {
      total += dist3(seg[i - 1], seg[i]);
    }
    if (total < minSegLen) continue;
    let accum = 0;
    const half = total * 0.5;
    let mid = seg[Math.floor(seg.length / 2)];
    for (let i = 1; i < seg.length; i++) {
      const step = dist3(seg[i - 1], seg[i]);
      if (accum + step >= half && step > 1e-6) {
        const t = (half - accum) / step;
        mid = [
          seg[i - 1][0] + (seg[i][0] - seg[i - 1][0]) * t,
          seg[i - 1][1] + (seg[i][1] - seg[i - 1][1]) * t,
          seg[i - 1][2] + (seg[i][2] - seg[i - 1][2]) * t,
        ];
        break;
      }
      accum += step;
    }
    candidates.push({ point: mid, length: total });
  }

  candidates.sort((a, b) => b.length - a.length);
  const chosen: Array<{ point: Vec3; length: number }> = [];
  for (const c of candidates) {
    if (chosen.length >= maxBadges) break;
    if (chosen.every((other) => dist3(other.point, c.point) >= 1.35)) {
      chosen.push(c);
    }
  }
  return chosen;
}

export function createEmptyStore(): SoloLaserStore {
  return { schema: "selvi-laser-v1", items: [] };
}

export function nextItemCode(
  items: SoloLaserItem[],
  kind: SoloItemKind,
  category?: NoteCategory,
): string {
  const prefix =
    kind === "measure"
      ? "Ö"
      : kind === "kot"
        ? "KOT"
        : kind === "draw"
          ? "Ç"
          : kind === "laser-pin"
            ? "L"
            : NOTE_CATEGORIES[category ?? "note"].prefix;
  let index = 1;
  while (items.some((item) => item.code === `${prefix}-${String(index).padStart(2, "0")}`)) {
    index++;
  }
  return `${prefix}-${String(index).padStart(2, "0")}`;
}

export function parseSoloStore(raw: string | null): SoloLaserStore {
  if (!raw) return createEmptyStore();
  try {
    const parsed = JSON.parse(raw) as Partial<SoloLaserStore>;
    if (parsed?.schema !== "selvi-laser-v1" || !Array.isArray(parsed.items)) {
      return createEmptyStore();
    }
    const items = parsed.items.filter(
      (it): it is SoloLaserItem =>
        !!it &&
        typeof it.id === "string" &&
        typeof it.code === "string" &&
        Array.isArray(it.world) &&
        it.world.length === 3 &&
        Array.isArray(it.normal) &&
        it.normal.length === 3,
    );
    return { schema: "selvi-laser-v1", items };
  } catch {
    return createEmptyStore();
  }
}

export function serializeSoloStore(store: SoloLaserStore): string {
  return JSON.stringify(store);
}

export function wallTextScaleMultiplier(scale?: WallTextScale): number {
  if (scale === "sm") return 0.76;
  if (scale === "lg") return 1.32;
  return 1;
}

export type RelocateTarget = {
  world: Vec3;
  normal: Vec3;
  surface: SurfaceKind;
  floorZ: number;
  roomId: number;
  unit: number;
  roomLabel: string;
  objectId?: string;
  objectLabel?: string;
};

/**
 * Relocates a pin, wall note, or surface drawing cleanly onto a new surface pick.
 * Drawings preserve their local 2D shape while re-orienting flush with the target surface normal.
 */
export function relocateSoloItem(
  item: SoloLaserItem,
  target: RelocateTarget,
): SoloLaserItem {
  const elev = computeElevation(target.world, target.floorZ);
  const nextBase: SoloLaserItem = {
    ...item,
    world: target.world,
    normal: target.normal,
    surface: target.surface,
    floorZ: target.floorZ,
    elevationCm: elev.heightCm,
    roomId: target.roomId,
    unit: target.unit,
    roomLabel: target.roomLabel,
    objectId: target.objectId,
    objectLabel: target.objectLabel,
  };

  if (item.kind === "draw" && item.points && item.points.length >= 2) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of item.points) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    const centroid: Vec3 = [
      cx / item.points.length,
      cy / item.points.length,
      cz / item.points.length,
    ];
    const oldBasis = basisForNormal(item.normal);
    const newBasis = basisForNormal(target.normal);
    const movedPoints: Vec3[] = item.points.map((p) => {
      const rel = sub3(p, centroid);
      const du = dot3(rel, oldBasis.u);
      const dv = dot3(rel, oldBasis.v);
      return add3(
        target.world,
        add3(scale3(newBasis.u, du), scale3(newBasis.v, dv)),
      );
    });
    return {
      ...nextBase,
      world: movedPoints[0],
      points: movedPoints,
    };
  }

  return nextBase;
}

/**
 * Computes minimum distance from a 3D ray (origin + t * dir, t >= 0) to a point,
 * returning both the perpendicular distance and forward ray distance `t`.
 */
export function rayDistanceToPoint(
  origin: Vec3,
  dir: Vec3,
  point: Vec3,
): { dist: number; t: number } {
  const rel = sub3(point, origin);
  const t = Math.max(0, dot3(rel, dir));
  const closest = add3(origin, scale3(dir, t));
  return { dist: dist3(closest, point), t };
}

/**
 * Computes minimum distance from a 3D ray (origin + t * dir, t >= 0) to segment AB.
 */
export function rayDistanceToSegment(
  origin: Vec3,
  dir: Vec3,
  a: Vec3,
  b: Vec3,
): { dist: number; t: number } {
  const seg = sub3(b, a);
  const w0 = sub3(origin, a);
  const aDot = dot3(dir, dir);
  const bDot = dot3(dir, seg);
  const cDot = dot3(seg, seg);
  const dDot = dot3(dir, w0);
  const eDot = dot3(seg, w0);
  const denom = aDot * cDot - bDot * bDot;

  let sc: number;
  let tc: number;

  if (cDot < 1e-10) {
    return rayDistanceToPoint(origin, dir, a);
  }
  if (denom < 1e-8) {
    tc = Math.max(0, Math.min(1, eDot / cDot));
    sc = Math.max(0, (bDot * tc - dDot) / aDot);
  } else {
    sc = (bDot * eDot - cDot * dDot) / denom;
    tc = (aDot * eDot - bDot * dDot) / denom;
    if (sc < 0) {
      sc = 0;
      tc = Math.max(0, Math.min(1, eDot / cDot));
    }
    if (tc < 0) {
      tc = 0;
      sc = Math.max(0, -dDot / aDot);
    } else if (tc > 1) {
      tc = 1;
      sc = Math.max(0, (bDot - dDot) / aDot);
    }
  }

  const pRay = add3(origin, scale3(dir, sc));
  const pSeg = add3(a, scale3(seg, tc));
  return { dist: dist3(pRay, pSeg), t: sc };
}

/**
 * Finds the closest visible SoloLaserItem hit by a camera ray within a forgiving angular tolerance,
 * optionally rejecting items hidden behind a closer architectural surface (`maxRayDist`).
 */
export function pickItemAlongRay(
  items: SoloLaserItem[],
  activeUnit: number,
  origin: Vec3,
  rawDir: Vec3,
  maxRayDist = Infinity,
): { id: string; t: number } | null {
  const dir = normalize3(rawDir);
  let bestId: string | null = null;
  let bestScore = Infinity;
  let bestT = Infinity;

  for (const item of items) {
    if (item.unit !== activeUnit) continue;

    let hitDist = Infinity;
    let hitT = Infinity;
    let radiusFactor = 0.036;
    let minRadius = 0.085;

    if (item.kind === "draw" && item.points && item.points.length >= 2) {
      minRadius = 0.075;
      radiusFactor = 0.03;
      for (let i = 1; i < item.points.length; i++) {
        const res = rayDistanceToSegment(origin, dir, item.points[i - 1], item.points[i]);
        if (res.dist < hitDist) {
          hitDist = res.dist;
          hitT = res.t;
        }
      }
    } else if (item.kind === "measure" && item.points && item.points.length >= 2) {
      minRadius = 0.095;
      radiusFactor = 0.036;
      const segRes = rayDistanceToSegment(
        origin,
        dir,
        item.points[0],
        item.points[item.points.length - 1],
      );
      hitDist = segRes.dist;
      hitT = segRes.t;
      const midPt: Vec3 = [
        item.world[0] + item.normal[0] * 0.16,
        item.world[1] + item.normal[1] * 0.16,
        Math.min(2.72, item.world[2] + item.normal[2] * 0.16 + 0.08),
      ];
      const midRes = rayDistanceToPoint(origin, dir, midPt);
      if (midRes.dist < hitDist) {
        hitDist = midRes.dist;
        hitT = midRes.t;
      }
    } else if (item.text.trim().length > 0) {
      const scaleMul = wallTextScaleMultiplier(item.textScale);
      minRadius = 0.16 * scaleMul;
      radiusFactor = 0.055 * scaleMul;
      const res = rayDistanceToPoint(origin, dir, item.world);
      hitDist = res.dist;
      hitT = res.t;
    } else {
      const res = rayDistanceToPoint(origin, dir, item.world);
      hitDist = res.dist;
      hitT = res.t;
    }

    if (hitT < 0.05 || hitT > maxRayDist + 0.22) continue;
    const tol = Math.max(minRadius, hitT * radiusFactor);
    if (hitDist <= tol) {
      // Score normalizes perpendicular error by tolerance so direct hits beat grazing ones
      const score = hitDist / tol + hitT * 0.002;
      if (score < bestScore) {
        bestScore = score;
        bestId = item.id;
        bestT = hitT;
      }
    }
  }

  return bestId ? { id: bestId, t: bestT } : null;
}

export function pushUndoSnapshot<T>(
  stack: T[],
  snapshot: T,
  maxDepth = 30,
): T[] {
  const next = [...stack, snapshot];
  if (next.length > maxDepth) {
    next.splice(0, next.length - maxDepth);
  }
  return next;
}

