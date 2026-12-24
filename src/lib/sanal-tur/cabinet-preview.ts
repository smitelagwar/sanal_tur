import {
  APPLIANCE_FINISHES,
  CABINET_FINISHES,
  getPreset,
  type ApplianceFinishId,
  type CabinetFinishId,
  type DoorStyle,
  type FinishId,
} from "./cabinet-catalog";
import { computeCabinetPlan, type BoxPart, type PartRole } from "./cabinet-parametric";

export interface PreviewInput {
  presetId: string;
  widthCm?: number;
  depthCm?: number;
  heightCm?: number;
  finish?: FinishId;
  doorStyle?: DoorStyle;
}

export interface PreviewPolygon {
  points: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity?: number;
}

export interface CabinetPreviewRender {
  viewBox: string;
  width: number;
  height: number;
  shadow: { cx: number; cy: number; rx: number; ry: number } | null;
  polygons: PreviewPolygon[];
}

type Vec3 = readonly [number, number, number];

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, "0").slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [200, 200, 200];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const nr = clampByte(r * factor);
  const ng = clampByte(g * factor);
  const nb = clampByte(b * factor);
  return `#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`;
}

function resolveRoleColor(
  role: PartRole,
  finishId: FinishId,
  isAppliance: boolean,
): { base: string; stroke: string; opacity?: number } {
  const cab =
    CABINET_FINISHES.find((f) => f.id === (finishId as CabinetFinishId)) ??
    CABINET_FINISHES[0];
  const app =
    APPLIANCE_FINISHES.find((f) => f.id === (finishId as ApplianceFinishId)) ??
    APPLIANCE_FINISHES[0];

  switch (role) {
    case "carcass":
      return { base: cab.hex, stroke: shadeHex(cab.hex, 0.7) };
    case "interior":
      return { base: cab.interiorHex, stroke: shadeHex(cab.interiorHex, 0.72) };
    case "door":
      return { base: shadeHex(cab.hex, 1.03), stroke: shadeHex(cab.hex, 0.64) };
    case "drawer":
      return { base: shadeHex(cab.hex, 0.99), stroke: shadeHex(cab.hex, 0.62) };
    case "counter":
      return { base: cab.counterHex, stroke: shadeHex(cab.counterHex, 0.66) };
    case "plinth":
      return { base: "#2f343b", stroke: "#1c2026" };
    case "handle":
      return {
        base: finishId === "anthracite" ? "#dfc286" : "#3a4048",
        stroke: finishId === "anthracite" ? "#a68c55" : "#22262b",
      };
    case "rod":
      return { base: "#d6dce4", stroke: "#8f98a6" };
    case "cushion":
      return { base: "#c2b6a6", stroke: "#8e8273" };
    case "slat":
      return { base: "#c9a57b", stroke: "#8d6b46" };
    case "metal":
      if (isAppliance) {
        return { base: app.hex, stroke: shadeHex(app.hex, 0.66) };
      }
      return { base: "#b7bec7", stroke: "#7a828d" };
    case "dark-trim":
      return {
        base: isAppliance ? app.trimHex : "#2c3138",
        stroke: "#15181d",
      };
    case "glass":
      return { base: "#27374a", stroke: "#131c27", opacity: 0.96 };
    case "display":
      return { base: "#38bdf8", stroke: "#0284c7" };
  }
}

/**
 * Projects a cabinet local coordinate (x = viewerLeft, y = front, z = up)
 * into a crisp 3/4 isometric studio view showing the front face prominently
 * alongside the top and right-hand depth side.
 */
function projectIso(x: number, y: number, z: number): [number, number] {
  // Camera sits front-left-above looking toward the cabinet front (+y) and viewer-left (+x)
  // Screen X increases to the right: viewer-right is -x, so negate x to keep viewer-left on left!
  const sx = -x * 0.88 + y * 0.56;
  const sy = -z * 0.92 + y * 0.3 + x * 0.14;
  return [sx, sy];
}

function isoDepth(x: number, y: number, z: number): number {
  // Larger depth = closer to camera (drawn later in painter's order)
  return y * 1.15 - x * 0.52 + z * 0.24;
}

interface RawFace {
  verts: readonly Vec3[];
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity?: number;
  depth: number;
  layerBias: number;
}

const ROLE_LAYER_BIAS: Record<PartRole, number> = {
  plinth: 0,
  carcass: 0.01,
  interior: 0.02,
  rod: 0.03,
  slat: 0.04,
  cushion: 0.05,
  counter: 0.06,
  metal: 0.06,
  door: 0.09,
  drawer: 0.09,
  "dark-trim": 0.11,
  glass: 0.12,
  handle: 0.14,
  display: 0.15,
};

function addPartFaces(
  faces: RawFace[],
  part: BoxPart,
  finishId: FinishId,
  isAppliance: boolean,
) {
  const { base, stroke, opacity } = resolveRoleColor(
    part.role,
    finishId,
    isAppliance,
  );
  const hx = part.w * 0.5;
  const hy = part.d * 0.5;
  const hz = part.h * 0.5;
  const x0 = part.x - hx;
  const x1 = part.x + hx;
  const y0 = part.y - hy;
  const y1 = part.y + hy;
  const z0 = part.z - hz;
  const z1 = part.z + hz;

  const isDetail =
    part.role === "handle" ||
    part.role === "display" ||
    part.role === "rod" ||
    part.role === "dark-trim";
  const strokeWidth = isDetail ? 0.55 : 0.85;
  const layerBias = ROLE_LAYER_BIAS[part.role] ?? 0;

  // 1. Top face (+z) — brightest studio key light
  const topVerts: Vec3[] = [
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  faces.push({
    verts: topVerts,
    fill: shadeHex(base, 1.12),
    stroke,
    strokeWidth,
    opacity,
    depth: isoDepth(part.x, part.y, z1),
    layerBias,
  });

  // 2. Visible depth side face (-x, which projects to the right side of the thumbnail)
  const sideVerts: Vec3[] = [
    [x0, y0, z0],
    [x0, y1, z0],
    [x0, y1, z1],
    [x0, y0, z1],
  ];
  faces.push({
    verts: sideVerts,
    fill: shadeHex(base, 0.8),
    stroke,
    strokeWidth,
    opacity,
    depth: isoDepth(x0, part.y, part.z),
    layerBias,
  });

  // 3. Front face (+y) — main facade facing user
  const frontVerts: Vec3[] = [
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y1, z1],
    [x1, y1, z1],
  ];
  faces.push({
    verts: frontVerts,
    fill: shadeHex(base, 0.96),
    stroke,
    strokeWidth,
    opacity,
    depth: isoDepth(part.x, y1, part.z),
    layerBias,
  });

  // Specular diagonal highlight stripe on glass doors/ovens/washer drums so they read instantly as glass
  if (part.role === "glass" && part.w >= 0.18 && part.h >= 0.16) {
    const gx0 = x0 + part.w * 0.16;
    const gx1 = x0 + part.w * 0.36;
    const gz0 = z0 + part.h * 0.2;
    const gz1 = z0 + part.h * 0.82;
    faces.push({
      verts: [
        [gx1, y1 + 0.004, gz0],
        [gx0, y1 + 0.004, gz0],
        [gx0 + part.w * 0.14, y1 + 0.004, gz1],
        [gx1 + part.w * 0.14, y1 + 0.004, gz1],
      ],
      fill: "#93c5fd",
      stroke: "none",
      strokeWidth: 0,
      opacity: 0.28,
      depth: isoDepth(part.x, y1 + 0.01, part.z),
      layerBias: layerBias + 0.01,
    });
  }
}

/**
 * Generates a pure deterministic 3/4 isometric SVG product render directly
 * from any Turkish cabinet or appliance preset (or custom placed cabinet).
 */
export function buildCabinetPreview(
  input: PreviewInput,
  svgWidth = 148,
  svgHeight = 104,
): CabinetPreviewRender {
  const preset = getPreset(input.presetId);
  const widthCm = input.widthCm ?? preset.widthCm;
  const depthCm = input.depthCm ?? preset.depthCm;
  const heightCm = input.heightCm ?? preset.heightCm;
  const finish = input.finish ?? preset.defaultFinish;
  const doorStyle = input.doorStyle ?? preset.defaultDoorStyle ?? "hinged";
  const isAppliance = preset.category !== "cabinet";

  const plan = computeCabinetPlan({
    presetId: preset.id,
    widthCm,
    depthCm,
    heightCm,
    doorStyle,
  });

  const faces: RawFace[] = [];
  for (const part of plan.parts) {
    addPartFaces(faces, part, finish, isAppliance);
  }

  // Painter's algorithm sort: farthest back -> closest front
  faces.sort((a, b) => {
    const diff = a.depth - b.depth;
    if (Math.abs(diff) > 0.012) return diff;
    return a.layerBias - b.layerBias;
  });

  // Compute projected 2D bounding box across all vertices
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const projectedFaces = faces.map((f) => {
    const pts = f.verts.map(([vx, vy, vz]) => {
      const [px, py] = projectIso(vx, vy, vz);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      return [px, py] as const;
    });
    return { face: f, pts };
  });

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return {
      viewBox: `0 0 ${svgWidth} ${svgHeight}`,
      width: svgWidth,
      height: svgHeight,
      shadow: null,
      polygons: [],
    };
  }

  const spanX = Math.max(0.08, maxX - minX);
  const spanY = Math.max(0.08, maxY - minY);
  const padX = svgWidth * 0.11;
  const padTop = svgHeight * 0.1;
  const padBottom = svgHeight * 0.14;
  const availW = svgWidth - padX * 2;
  const availH = svgHeight - padTop - padBottom;
  const scale = Math.min(availW / spanX, availH / spanY);

  const offsetX = padX + (availW - spanX * scale) * 0.5 - minX * scale;
  const offsetY = padTop + (availH - spanY * scale) * 0.5 - minY * scale;

  const polygons: PreviewPolygon[] = projectedFaces.map(({ face, pts }) => ({
    points: pts
      .map(
        ([px, py]) =>
          `${(px * scale + offsetX).toFixed(1)},${(py * scale + offsetY).toFixed(1)}`,
      )
      .join(" "),
    fill: face.fill,
    stroke: face.stroke,
    strokeWidth: face.strokeWidth,
    opacity: face.opacity,
  }));

  const [scx, scy] = projectIso(0, (depthCm / 100) * 0.5, 0);
  const shadow = {
    cx: Number((scx * scale + offsetX).toFixed(1)),
    cy: Number((Math.min(svgHeight - 6, maxY * scale + offsetY + 2)).toFixed(1)),
    rx: Number(Math.max(16, Math.min(svgWidth * 0.42, spanX * scale * 0.48)).toFixed(1)),
    ry: Number(Math.max(4, Math.min(11, spanX * scale * 0.11)).toFixed(1)),
  };

  return {
    viewBox: `0 0 ${svgWidth} ${svgHeight}`,
    width: svgWidth,
    height: svgHeight,
    shadow,
    polygons,
  };
}
