import type { TourPackRoom } from "./tour-pack";

export type AutoPlanUnitZone = {
  unit: number;
  path: string;
  cx: number;
  cy: number;
};

export type AutoPlanRoomShape = {
  id: number;
  unit: number;
  label: string;
  path: string;
  cx: number;
  cy: number;
};

export type AutoRoomPlan = {
  width: number;
  height: number;
  viewBox: string;
  units: AutoPlanUnitZone[];
  rooms: AutoPlanRoomShape[];
  projectPoint: (x: number, y: number) => [number, number];
};

function rectPath(x0: number, y0: number, x1: number, y1: number): string {
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}H${x1.toFixed(1)}V${y1.toFixed(1)}H${x0.toFixed(1)}Z`;
}

/**
 * Generates an architectural wireframe SVG floor plan directly from any
 * TourPack's rooms.json coordinates and room areas.
 */
export function buildAutoRoomPlan(
  rooms: readonly Pick<TourPackRoom, "id" | "unit" | "label" | "area" | "x" | "y">[],
  padding = 80,
): AutoRoomPlan {
  const width = 1000;
  const height = 660;
  if (rooms.length === 0) {
    return {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      units: [],
      rooms: [],
      projectPoint: () => [width / 2, height / 2],
    };
  }

  const roomBoxes = rooms.map((r) => {
    const half = Math.max(1.0, Math.min(3.4, Math.sqrt(Math.max(4, r.area)) * 0.44));
    return {
      room: r,
      minX: r.x - half * 1.15,
      maxX: r.x + half * 1.15,
      minY: r.y - half * 0.88,
      maxY: r.y + half * 0.88,
    };
  });

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of roomBoxes) {
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  const spanX = Math.max(2, maxX - minX);
  const spanY = Math.max(2, maxY - minY);
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;

  const projectPoint = (x: number, y: number): [number, number] => {
    const px = offsetX + (x - minX) * scale;
    const py = height - (offsetY + (y - minY) * scale);
    return [px, py];
  };

  const planRooms: AutoPlanRoomShape[] = roomBoxes.map((b) => {
    const [x0, yBottom] = projectPoint(b.minX, b.minY);
    const [x1, yTop] = projectPoint(b.maxX, b.maxY);
    const [cx, cy] = projectPoint(b.room.x, b.room.y);
    return {
      id: b.room.id,
      unit: b.room.unit,
      label: b.room.label,
      path: rectPath(x0, yTop, x1, yBottom),
      cx,
      cy,
    };
  });

  const byUnit = new Map<
    number,
    { minX: number; maxX: number; minY: number; maxY: number }
  >();
  for (const b of roomBoxes) {
    const cur = byUnit.get(b.room.unit) ?? {
      minX: Infinity,
      maxX: -Infinity,
      minY: Infinity,
      maxY: -Infinity,
    };
    if (b.minX < cur.minX) cur.minX = b.minX;
    if (b.maxX > cur.maxX) cur.maxX = b.maxX;
    if (b.minY < cur.minY) cur.minY = b.minY;
    if (b.maxY > cur.maxY) cur.maxY = b.maxY;
    byUnit.set(b.room.unit, cur);
  }

  const planUnits: AutoPlanUnitZone[] = [...byUnit.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([unit, bounds]) => {
      const [x0, yBottom] = projectPoint(bounds.minX, bounds.minY);
      const [x1, yTop] = projectPoint(bounds.maxX, bounds.maxY);
      const pad = 10;
      return {
        unit,
        path: rectPath(x0 - pad, yTop - pad, x1 + pad, yBottom + pad),
        cx: (x0 + x1) / 2,
        cy: (yTop + yBottom) / 2,
      };
    });

  return {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    units: planUnits,
    rooms: planRooms,
    projectPoint,
  };
}
