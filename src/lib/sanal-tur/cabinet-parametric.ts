/**
 * Pure parametric carpentry layout engine, engineering fit-check math,
 * and localStorage persistence for custom cabinets & Turkish appliances.
 *
 * Coordinate convention in local cabinet space (meters, Z-up):
 * - X: width  [-W/2 .. +W/2] (left to right when facing the cabinet front)
 * - Y: depth  [0 .. +D]      (Y=0 is the back flush against the wall; Y=+D is the front face)
 * - Z: height [0 .. +H]      (Z=0 is the bottom of the cabinet; Z=+H is the top)
 */

import {
  getPreset,
  type CabinetPresetKind,
  type DoorStyle,
  type FinishId,
} from "./cabinet-catalog";

export type PartRole =
  | "carcass"
  | "interior"
  | "door"
  | "drawer"
  | "counter"
  | "plinth"
  | "handle"
  | "rod"
  | "cushion"
  | "glass"
  | "metal"
  | "dark-trim"
  | "display"
  | "slat";

export type BoxPart = {
  role: PartRole;
  /** Center position in local meters (X: width, Y: depth from back wall, Z: height from bottom) */
  x: number;
  y: number;
  z: number;
  /** Dimensions in local meters */
  w: number;
  d: number;
  h: number;
  /** Optional cylinder flag (e.g. hanging rod, drum window ring) */
  shape?: "box" | "cylinder-x" | "cylinder-y";
};

export type ParametricSummary = {
  bayCount: number;
  doorCount: number;
  shelfCount: number;
  drawerCount: number;
  hasYukluk: boolean;
  hasBench: boolean;
  hasCoatRod: boolean;
  hasApplianceNiche: boolean;
  /** Concise Turkish engineering summary shown live as dimensions change */
  label: string;
};

export type ParametricPlan = {
  parts: BoxPart[];
  summary: ParametricSummary;
  effectiveDoorSwingCm: number;
};

export type PlacedCabinet = {
  id: string;
  presetId: string;
  label: string;
  unit: number;
  roomId: number;
  roomLabel: string;
  /** Anchor point on the back wall (or floor for rotated freestanding) in world meters (Z-up) */
  anchor: [number, number, number];
  /** Outward facing unit normal in XY plane (direction the front faces) */
  normal: [number, number];
  /** Floor Z height under this cabinet in world meters */
  floorZ: number;
  /** Dimensions in cm */
  widthCm: number;
  depthCm: number;
  heightCm: number;
  /** Elevation of cabinet bottom above floorZ in cm (0 for floor units) */
  elevationCm: number;
  finish: FinishId;
  doorStyle: DoorStyle;
  createdAt: string;
};

export type ClearanceProbe = {
  /** Free space in cm to nearest obstacle on the left (negative = overlapping) */
  leftCm: number | null;
  /** Free space in cm to nearest obstacle on the right (negative = overlapping) */
  rightCm: number | null;
  /** Free space in cm above the cabinet top to ceiling/beam (negative = collides!) */
  topCm: number | null;
  /** Free space in cm in front of the cabinet face */
  frontCm: number | null;
  /** True if the ceiling obstacle above is lower than standard ceiling (a structural beam) */
  beamAbove?: boolean;
  /** True if the cabinet body overlaps an existing room furniture piece (sofa, table, bed, etc.) */
  furnitureOverlap?: boolean;
  /** Turkish label of the overlapping furniture piece when furnitureOverlap is true */
  blockingFurniture?: string | null;
};

export type FitStatus = "ok" | "tight" | "collision";

export type FitEvaluation = {
  status: FitStatus;
  headline: string;
  warnings: string[];
  requiredFrontCm: number;
};

export type CabinetStore = {
  schema: "selvi-cabinets-v1";
  items: PlacedCabinet[];
};

const PANEL_T = 0.018; // Standard 18mm MDFLAM / Suntalam panel thickness
const BACK_T = 0.008; // 8mm grooved back panel
const DOOR_T = 0.019; // 19mm door / drawer front
const DOOR_GAP = 0.003; // 3mm realistic reveal gap between adjacent doors

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function addBox(
  parts: BoxPart[],
  role: PartRole,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  shape: BoxPart["shape"] = "box",
) {
  if (w <= 0.002 || d <= 0.002 || h <= 0.002) return;
  parts.push({ role, x, y, z, w, d, h, shape });
}

function addVerticalHandle(
  parts: BoxPart[],
  x: number,
  frontY: number,
  z: number,
  len = 0.16,
) {
  addBox(parts, "handle", x, frontY + 0.012, z, 0.012, 0.022, len);
}

function addHorizontalHandle(
  parts: BoxPart[],
  x: number,
  frontY: number,
  z: number,
  len = 0.16,
) {
  addBox(parts, "handle", x, frontY + 0.012, z, len, 0.022, 0.012);
}

/**
 * Computes optimal bay count for a cabinet width using real Turkish carpentry module ranges.
 */
function computeBayCount(
  widthCm: number,
  minBayCm: number,
  idealBayCm: number,
  maxBayCm: number,
): number {
  const raw = Math.round(widthCm / idealBayCm);
  let bays = Math.max(1, raw);
  while (bays > 1 && widthCm / bays < minBayCm) bays--;
  while (widthCm / bays > maxBayCm) bays++;
  return bays;
}

/**
 * Adds a standard cabinet carcass (left/right sides, top, bottom, back, recessed plinth).
 */
function addCarcass(
  parts: BoxPart[],
  W: number,
  D: number,
  H: number,
  plinthH: number,
  bodyD: number,
) {
  const bodyH = H - plinthH;
  const bodyZ0 = plinthH;

  if (plinthH > 0.005) {
    // Recessed plinth / toe-kick (4 cm setback from front)
    const plinthD = Math.max(0.08, bodyD - 0.045);
    addBox(parts, "plinth", 0, plinthD / 2, plinthH / 2, W - 0.004, plinthD, plinthH);
  }

  // Left & right side panels
  addBox(parts, "carcass", -W / 2 + PANEL_T / 2, bodyD / 2, bodyZ0 + bodyH / 2, PANEL_T, bodyD, bodyH);
  addBox(parts, "carcass", W / 2 - PANEL_T / 2, bodyD / 2, bodyZ0 + bodyH / 2, PANEL_T, bodyD, bodyH);

  // Bottom & top horizontal boards
  const innerW = W - PANEL_T * 2;
  addBox(parts, "carcass", 0, bodyD / 2, bodyZ0 + PANEL_T / 2, innerW, bodyD, PANEL_T);
  addBox(parts, "carcass", 0, bodyD / 2, H - PANEL_T / 2, innerW, bodyD, PANEL_T);

  // Back panel
  addBox(parts, "interior", 0, BACK_T / 2, bodyZ0 + bodyH / 2, innerW, BACK_T, bodyH - PANEL_T * 2);
}

/**
 * Adds equally spaced shelves inside a vertical bay zone [zMin, zMax].
 */
function addShelvesInZone(
  parts: BoxPart[],
  bayCenterX: number,
  bayInnerW: number,
  bodyD: number,
  zMin: number,
  zMax: number,
  targetSpacingM: number,
): number {
  const span = zMax - zMin;
  if (span < targetSpacingM * 1.45) return 0;
  const count = Math.max(1, Math.min(8, Math.floor(span / targetSpacingM) - 1));
  const step = span / (count + 1);
  const shelfD = Math.max(0.08, bodyD - BACK_T - 0.025);
  const shelfY = BACK_T + shelfD / 2;
  for (let i = 1; i <= count; i++) {
    addBox(parts, "interior", bayCenterX, shelfY, zMin + step * i, bayInnerW, shelfD, PANEL_T);
  }
  return count;
}

/**
 * Adds hinged or sliding doors covering a horizontal span [x0, x1] and vertical span [z0, z1].
 */
function addDoorsForSpan(
  parts: BoxPart[],
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  bodyD: number,
  doorCount: number,
  doorStyle: DoorStyle,
  handleZRatio = 0.48,
) {
  const spanW = x1 - x0;
  const spanH = z1 - z0;
  if (spanW <= 0.05 || spanH <= 0.05 || doorCount <= 0) return;

  if (doorStyle === "sliding" && doorCount >= 2) {
    const overlap = 0.018;
    const panelW = (spanW + overlap * (doorCount - 1)) / doorCount;
    for (let i = 0; i < doorCount; i++) {
      const cx = x0 + panelW / 2 + i * (panelW - overlap);
      const trackOffset = i % 2 === 0 ? 0 : DOOR_T + 0.006;
      const cy = bodyD + DOOR_T / 2 + trackOffset;
      addBox(parts, "door", cx, cy, z0 + spanH / 2, panelW - 0.002, DOOR_T, spanH - DOOR_GAP);
      // Recessed slim vertical aluminum grip on sliding door edge
      const gripX = i === 0 ? cx - panelW / 2 + 0.03 : cx + panelW / 2 - 0.03;
      addBox(parts, "handle", gripX, cy + DOOR_T / 2 + 0.004, z0 + spanH * 0.5, 0.014, 0.008, Math.min(0.45, spanH * 0.35));
    }
    return;
  }

  const singleW = (spanW - DOOR_GAP * (doorCount + 1)) / doorCount;
  const doorY = bodyD + DOOR_T / 2;
  const handleZ = z0 + clamp(spanH * handleZRatio, 0.12, spanH - 0.12);
  for (let i = 0; i < doorCount; i++) {
    const cx = x0 + DOOR_GAP + singleW / 2 + i * (singleW + DOOR_GAP);
    addBox(parts, "door", cx, doorY, z0 + spanH / 2, singleW, DOOR_T, spanH - DOOR_GAP);
    // Pair handles nicely toward center seam
    const onRight = doorCount === 1 ? true : i % 2 === 0;
    const hx = onRight ? cx + singleW / 2 - 0.045 : cx - singleW / 2 + 0.045;
    addVerticalHandle(parts, hx, bodyD + DOOR_T, handleZ, Math.min(0.22, spanH * 0.25));
  }
}

/**
 * Adds a stack of drawers inside a bay [bayCenterX, bayInnerW] from z0 to z1.
 */
function addDrawerStack(
  parts: BoxPart[],
  bayCenterX: number,
  bayW: number,
  bodyD: number,
  z0: number,
  z1: number,
  drawerCount: number,
  isExternal = true,
) {
  const totalH = z1 - z0;
  if (drawerCount <= 0 || totalH < 0.12) return;
  const faceH = (totalH - DOOR_GAP * (drawerCount + 1)) / drawerCount;
  const faceW = bayW - DOOR_GAP * 2;
  const boxD = Math.max(0.12, bodyD - BACK_T - 0.04);
  const frontY = isExternal ? bodyD + DOOR_T / 2 : bodyD - 0.03;

  for (let i = 0; i < drawerCount; i++) {
    const cz = z0 + DOOR_GAP + faceH / 2 + i * (faceH + DOOR_GAP);
    // Drawer front
    addBox(parts, "drawer", bayCenterX, frontY, cz, faceW, DOOR_T, faceH);
    // Drawer inner box
    addBox(
      parts,
      "interior",
      bayCenterX,
      BACK_T + boxD / 2,
      cz - faceH * 0.08,
      Math.max(0.08, faceW - 0.03),
      boxD,
      Math.max(0.06, faceH * 0.7),
    );
    // Handle centered horizontally
    if (isExternal) {
      addHorizontalHandle(
        parts,
        bayCenterX,
        bodyD + DOOR_T,
        cz + faceH * 0.15,
        Math.min(0.18, faceW * 0.35),
      );
    }
  }
}

// =========================================================================
// PARAMETRIC BUILDERS PER CABINET / APPLIANCE KIND
// =========================================================================

function buildGardirop(
  W: number,
  D: number,
  H: number,
  doorStyle: DoorStyle,
): ParametricPlan {
  const parts: BoxPart[] = [];
  const plinthH = 0.08;
  const trackReserve = doorStyle === "sliding" ? 0.055 : DOOR_T;
  const bodyD = Math.max(0.32, D - trackReserve);
  addCarcass(parts, W, D, H, plinthH, bodyD);

  const widthCm = W * 100;
  const heightCm = H * 100;
  const hasYukluk = heightCm >= 230;
  const yuklukH = hasYukluk ? clamp((H - 1.95) * 0.9, 0.34, 0.52) : 0;
  const mainTopZ = H - PANEL_T - yuklukH;
  const mainBotZ = plinthH + PANEL_T;

  // Compute realistic module bays (~70-95 cm each)
  const bayCount = computeBayCount(widthCm, 55, 80, 105);
  const innerW = W - PANEL_T * 2;
  const bayW = (innerW - PANEL_T * (bayCount - 1)) / bayCount;

  // Horizontal shelf separating main wardrobe and top yüklük
  if (hasYukluk) {
    addBox(parts, "carcass", 0, bodyD / 2, mainTopZ, innerW, bodyD, PANEL_T);
  }

  let shelfCount = 0;
  let drawerCount = 0;
  let hasCoatRod = false;

  for (let i = 0; i < bayCount; i++) {
    const bx0 = -W / 2 + PANEL_T + i * (bayW + PANEL_T);
    const bcx = bx0 + bayW / 2;

    // Vertical divider between bays
    if (i > 0) {
      addBox(
        parts,
        "carcass",
        bx0 - PANEL_T / 2,
        bodyD / 2,
        plinthH + (H - plinthH) / 2,
        PANEL_T,
        bodyD,
        H - plinthH - PANEL_T * 2,
      );
    }

    // Real-life interior composition by bay role:
    // - 1 bay: hanging rod + 2 bottom drawers + 1 upper shelf
    // - 2 bays: bay 0 = hanging + 2 drawers, bay 1 = full shelf tower + 3 drawers
    // - 3+ bays: alternate long-coat hanging, shelf+drawer tower, double-short hanging!
    const role =
      bayCount === 1
        ? "combo"
        : bayCount === 2
          ? i === 0
            ? "hang"
            : "shelves"
          : i % 3 === 1
            ? "shelves"
            : i % 3 === 2
              ? "double-hang"
              : "hang";

    const rodY = bodyD * 0.52;

    if (role === "combo" || role === "hang") {
      hasCoatRod = true;
      const drawers = heightCm >= 210 ? 2 : 1;
      const drawerZoneH = drawers * 0.19;
      addDrawerStack(parts, bcx, bayW - 0.02, bodyD, mainBotZ, mainBotZ + drawerZoneH, drawers, false);
      drawerCount += drawers;
      // Top shelf above drawers
      const hangBotZ = mainBotZ + drawerZoneH + PANEL_T;
      addBox(parts, "interior", bcx, bodyD / 2, hangBotZ, bayW, bodyD - 0.03, PANEL_T);
      shelfCount += 1;
      // Upper folded-clothes shelf + hanging rod below it
      const upperShelfZ = mainTopZ - 0.34;
      if (upperShelfZ - hangBotZ > 1.05) {
        addBox(parts, "interior", bcx, bodyD / 2, upperShelfZ, bayW, bodyD - 0.03, PANEL_T);
        shelfCount += 1;
        addBox(parts, "rod", bcx, rodY, upperShelfZ - 0.08, bayW - 0.02, 0.024, 0.024, "cylinder-x");
      } else {
        addBox(parts, "rod", bcx, rodY, mainTopZ - 0.1, bayW - 0.02, 0.024, 0.024, "cylinder-x");
      }
    } else if (role === "double-hang") {
      hasCoatRod = true;
      const midZ = (mainBotZ + mainTopZ) / 2;
      addBox(parts, "interior", bcx, bodyD / 2, midZ, bayW, bodyD - 0.03, PANEL_T);
      shelfCount += 1;
      addBox(parts, "rod", bcx, rodY, mainTopZ - 0.09, bayW - 0.02, 0.024, 0.024, "cylinder-x");
      addBox(parts, "rod", bcx, rodY, midZ - 0.09, bayW - 0.02, 0.024, 0.024, "cylinder-x");
    } else {
      // Full shelf & drawer tower
      const drawers = heightCm >= 220 ? 3 : 2;
      const drawerZoneH = drawers * 0.185;
      addDrawerStack(parts, bcx, bayW - 0.02, bodyD, mainBotZ, mainBotZ + drawerZoneH, drawers, false);
      drawerCount += drawers;
      const shelfStartZ = mainBotZ + drawerZoneH + PANEL_T;
      addBox(parts, "interior", bcx, bodyD / 2, shelfStartZ, bayW, bodyD - 0.03, PANEL_T);
      shelfCount += 1;
      shelfCount += addShelvesInZone(parts, bcx, bayW, bodyD, shelfStartZ, mainTopZ, 0.34);
    }

    // Upper yüklük gets a shelf per bay
    if (hasYukluk) {
      shelfCount += 1;
    }
  }

  // Doors: hinged (~40-52 cm per door) vs sliding (~75-115 cm per door)
  const doorCount =
    doorStyle === "sliding"
      ? clamp(Math.round(widthCm / 95), 2, 4)
      : clamp(Math.round(widthCm / 46), 2, 9);

  if (doorStyle === "sliding") {
    addDoorsForSpan(parts, -W / 2, W / 2, plinthH, H, bodyD, doorCount, "sliding");
  } else if (hasYukluk) {
    // Lower main doors + separate upper yüklük doors (classic Turkish ceiling-high wardrobe!)
    addDoorsForSpan(parts, -W / 2, W / 2, plinthH, mainTopZ, bodyD, doorCount, "hinged", 0.52);
    addDoorsForSpan(parts, -W / 2, W / 2, mainTopZ, H, bodyD, doorCount, "hinged", 0.28);
  } else {
    addDoorsForSpan(parts, -W / 2, W / 2, plinthH, H, bodyD, doorCount, "hinged", 0.48);
  }

  const singleDoorWidthCm = Math.round(widthCm / doorCount);
  const effectiveDoorSwingCm = doorStyle === "sliding" ? 0 : Math.min(58, singleDoorWidthCm + 5);

  const bits = [
    `${bayCount} modül`,
    `${doorCount} ${doorStyle === "sliding" ? "sürgülü kapak" : "kapak"}`,
    `${shelfCount} raf`,
    drawerCount > 0 ? `${drawerCount} çekmece` : "",
    hasYukluk ? "üst yüklük" : "",
  ].filter(Boolean);

  return {
    parts,
    effectiveDoorSwingCm,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount,
      hasYukluk,
      hasBench: false,
      hasCoatRod,
      hasApplianceNiche: false,
      label: bits.join(" · "),
    },
  };
}

function buildVestiyer(
  W: number,
  D: number,
  H: number,
  doorStyle: DoorStyle,
): ParametricPlan {
  const parts: BoxPart[] = [];
  const widthCm = W * 100;
  const depthCm = D * 100;
  const heightCm = H * 100;
  const plinthH = 0.08;
  const trackReserve = doorStyle === "sliding" ? 0.05 : DOOR_T;
  const bodyD = Math.max(0.28, D - trackReserve);
  const hasYukluk = heightCm >= 228;
  const yuklukH = hasYukluk ? clamp((H - 1.92) * 0.9, 0.34, 0.48) : 0;
  const mainTopZ = H - PANEL_T - yuklukH;
  const mainBotZ = plinthH + PANEL_T;
  const hasBench = widthCm >= 115 && (doorStyle !== "sliding" || widthCm >= 165);
  const hasCoatRod = depthCm >= 48;

  addCarcass(parts, W, D, H, plinthH, bodyD);

  const innerW = W - PANEL_T * 2;
  if (hasYukluk) {
    addBox(parts, "carcass", 0, bodyD / 2, mainTopZ, innerW, bodyD, PANEL_T);
  }

  let shelfCount = 0;
  let drawerCount = 0;
  let doorCount = 0;
  let bayCount = 1;

  if (!hasBench) {
    // Compact single/double-door hallway cabinet (70-114 cm)
    bayCount = widthCm >= 95 ? 2 : 1;
    const bayW = (innerW - PANEL_T * (bayCount - 1)) / bayCount;
    for (let i = 0; i < bayCount; i++) {
      const bx0 = -W / 2 + PANEL_T + i * (bayW + PANEL_T);
      const bcx = bx0 + bayW / 2;
      if (i > 0) {
        addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, plinthH + (H - plinthH) / 2, PANEL_T, bodyD, H - plinthH - PANEL_T * 2);
      }
      if (i === 0) {
        // Shoe shelves at bottom + coat hanging above
        const shoeTopZ = mainBotZ + 0.44;
        addBox(parts, "interior", bcx, bodyD / 2, shoeTopZ, bayW, bodyD - 0.03, PANEL_T);
        addBox(parts, "interior", bcx, bodyD / 2, mainBotZ + 0.21, bayW, bodyD - 0.03, PANEL_T);
        shelfCount += 2;
        if (hasCoatRod) {
          addBox(parts, "rod", bcx, bodyD * 0.52, mainTopZ - 0.1, bayW - 0.02, 0.024, 0.024, "cylinder-x");
        } else {
          // Wall coat hooks for slim (<48 cm) vestiyer
          for (const fx of [-0.25, 0, 0.25]) {
            addBox(parts, "handle", bcx + bayW * fx, BACK_T + 0.035, mainTopZ - 0.22, 0.022, 0.055, 0.065);
          }
        }
      } else {
        shelfCount += addShelvesInZone(parts, bcx, bayW, bodyD, mainBotZ, mainTopZ, 0.26);
      }
    }
    doorCount = doorStyle === "sliding" ? (widthCm >= 165 ? 3 : 2) : widthCm >= 85 ? 2 : 1;
    addDoorsForSpan(
      parts,
      -W / 2,
      W / 2,
      plinthH,
      hasYukluk && doorStyle === "hinged" ? mainTopZ : H,
      bodyD,
      doorCount,
      doorStyle,
      0.48,
    );
    if (hasYukluk && doorStyle === "hinged") {
      addDoorsForSpan(parts, -W / 2, W / 2, mainTopZ, H, bodyD, doorCount, "hinged", 0.3);
    }
  } else {
    // Classic Turkish Vestiyer with open seating bench + slatted coat niche + closed tall cabinet bays!
    const benchW = clamp(W * 0.36, 0.56, 1.05);
    const closedTotalW = innerW - benchW - PANEL_T;
    const closedBays = computeBayCount(closedTotalW * 100, 44, 68, 95);
    bayCount = 1 + closedBays;

    const benchX0 = -W / 2 + PANEL_T;
    const benchCx = benchX0 + benchW / 2;
    const benchSeatZ = 0.45; // Real Turkish seating height 45 cm

    // Bench deck + cushion
    addBox(parts, "carcass", benchCx, bodyD / 2, benchSeatZ - PANEL_T / 2, benchW, bodyD, PANEL_T);
    addBox(parts, "cushion", benchCx, bodyD * 0.52, benchSeatZ + 0.032, benchW - 0.02, bodyD - 0.03, 0.064);

    // Shoe rack shelf under bench
    addBox(parts, "interior", benchCx, bodyD / 2, plinthH + (benchSeatZ - plinthH) * 0.5, benchW, bodyD - 0.04, PANEL_T);
    shelfCount += 2;
    // Lower shoe cabinet flap door under bench
    addDoorsForSpan(parts, benchX0 - PANEL_T, benchX0 + benchW, plinthH, benchSeatZ - 0.01, bodyD, benchW >= 0.8 ? 2 : 1, "hinged", 0.72);

    // Decorative vertical wood slats + metal coat hooks behind bench niche!
    const nicheTopZ = mainTopZ;
    const slatCount = Math.max(4, Math.floor(benchW / 0.065));
    const slatStep = benchW / slatCount;
    for (let s = 0; s < slatCount; s++) {
      const sx = benchX0 + slatStep * (s + 0.5);
      addBox(
        parts,
        "slat",
        sx,
        BACK_T + 0.012,
        (benchSeatZ + 0.065 + nicheTopZ) / 2,
        0.024,
        0.02,
        nicheTopZ - (benchSeatZ + 0.07),
      );
    }
    const hookCount = clamp(Math.floor(benchW / 0.18), 3, 5);
    for (let k = 0; k < hookCount; k++) {
      const hx = benchX0 + (benchW / (hookCount + 1)) * (k + 1);
      addBox(parts, "handle", hx, BACK_T + 0.04, clamp(1.58, benchSeatZ + 0.65, nicheTopZ - 0.16), 0.02, 0.055, 0.06);
    }

    // Upper cabinet doors above the bench niche (if yüklük exists)
    if (hasYukluk) {
      addDoorsForSpan(parts, benchX0 - PANEL_T, benchX0 + benchW + PANEL_T / 2, mainTopZ, H, bodyD, benchW >= 0.8 ? 2 : 1, "hinged", 0.3);
      shelfCount += 1;
    }

    // Divider between bench niche and tall closed cabinets
    const closedStartX = benchX0 + benchW + PANEL_T;
    addBox(
      parts,
      "carcass",
      closedStartX - PANEL_T / 2,
      bodyD / 2,
      plinthH + (H - plinthH) / 2,
      PANEL_T,
      bodyD,
      H - plinthH - PANEL_T * 2,
    );

    const closedBayW = (closedTotalW - PANEL_T * (closedBays - 1)) / closedBays;
    for (let i = 0; i < closedBays; i++) {
      const bx0 = closedStartX + i * (closedBayW + PANEL_T);
      const bcx = bx0 + closedBayW / 2;
      if (i > 0) {
        addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, plinthH + (H - plinthH) / 2, PANEL_T, bodyD, H - plinthH - PANEL_T * 2);
      }

      if (i === 0) {
        // Full-height coat bay (long coats + lower boot space)
        const bootShelfZ = mainBotZ + 0.38;
        addBox(parts, "interior", bcx, bodyD / 2, bootShelfZ, closedBayW, bodyD - 0.03, PANEL_T);
        shelfCount += 1;
        if (hasCoatRod) {
          addBox(parts, "rod", bcx, bodyD * 0.52, mainTopZ - 0.1, closedBayW - 0.02, 0.024, 0.024, "cylinder-x");
        } else {
          for (const fx of [-0.22, 0.22]) {
            addBox(parts, "handle", bcx + closedBayW * fx, BACK_T + 0.035, mainTopZ - 0.2, 0.022, 0.055, 0.065);
          }
        }
      } else if (i === closedBays - 1) {
        // Multi-tier shoe & bag rack tower (18-22 cm realistic shoe spacing!)
        shelfCount += addShelvesInZone(parts, bcx, closedBayW, bodyD, mainBotZ, mainTopZ, 0.24);
      } else {
        // Middle bay: 2 drawers + coat hanging / shelves
        addDrawerStack(parts, bcx, closedBayW - 0.02, bodyD, mainBotZ, mainBotZ + 0.36, 2, false);
        drawerCount += 2;
        addBox(parts, "interior", bcx, bodyD / 2, mainBotZ + 0.37, closedBayW, bodyD - 0.03, PANEL_T);
        shelfCount += 1;
        if (hasCoatRod) {
          addBox(parts, "rod", bcx, bodyD * 0.52, mainTopZ - 0.1, closedBayW - 0.02, 0.024, 0.024, "cylinder-x");
        } else {
          shelfCount += addShelvesInZone(parts, bcx, closedBayW, bodyD, mainBotZ + 0.38, mainTopZ, 0.3);
        }
      }
      if (hasYukluk) shelfCount += 1;
    }

    const closedDoorCount =
      doorStyle === "sliding"
        ? clamp(Math.round((closedTotalW * 100) / 80), 2, 4)
        : clamp(Math.round((closedTotalW * 100) / 46), 1, 7);
    doorCount = closedDoorCount + (benchW >= 0.8 ? 2 : 1);

    addDoorsForSpan(
      parts,
      closedStartX - PANEL_T / 2,
      W / 2,
      plinthH,
      hasYukluk && doorStyle === "hinged" ? mainTopZ : H,
      bodyD,
      closedDoorCount,
      doorStyle,
      0.48,
    );
    if (hasYukluk && doorStyle === "hinged") {
      addDoorsForSpan(parts, closedStartX - PANEL_T / 2, W / 2, mainTopZ, H, bodyD, closedDoorCount, "hinged", 0.3);
    }
  }

  const effectiveDoorSwingCm = doorStyle === "sliding" ? 0 : 48;
  const bits = [
    hasBench ? "oturma bankı" : "",
    `${bayCount} bölüm`,
    `${doorCount} kapak`,
    `${shelfCount} raf`,
    hasCoatRod ? "askı borulu" : "dar kancalı",
    hasYukluk ? "üst yüklük" : "",
  ].filter(Boolean);

  return {
    parts,
    effectiveDoorSwingCm,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount,
      hasYukluk,
      hasBench,
      hasCoatRod,
      hasApplianceNiche: false,
      label: bits.join(" · "),
    },
  };
}

function buildMutfakAlt(W: number, D: number, H: number): ParametricPlan {
  const parts: BoxPart[] = [];
  const widthCm = W * 100;
  const counterT = 0.04; // 4 cm quartz/granite countertop
  const plinthH = clamp(H * 0.133, 0.1, 0.14); // ~12 cm standard baza
  const bodyD = Math.max(0.42, D - 0.025); // Counter overhangs 2.5 cm at front
  const carcassH = H - counterT;

  addCarcass(parts, W, bodyD, carcassH, plinthH, bodyD);
  // Countertop slab overhanging cleanly in front
  addBox(parts, "counter", 0, D / 2, H - counterT / 2, W + 0.008, D, counterT);
  // Subtle 4 cm backsplash strip at rear wall
  addBox(parts, "counter", 0, 0.01, H + 0.02, W + 0.008, 0.02, 0.04);

  // Module count based on real 60 cm Turkish kitchen grid (40-75 cm modules)
  const bayCount = computeBayCount(widthCm, 40, 60, 75);
  const innerW = W - PANEL_T * 2;
  const bayW = (innerW - PANEL_T * (bayCount - 1)) / bayCount;
  const botZ = plinthH + PANEL_T;
  const topZ = carcassH - PANEL_T;

  let doorCount = 0;
  let drawerCount = 0;
  let shelfCount = 0;

  for (let i = 0; i < bayCount; i++) {
    const bx0 = -W / 2 + PANEL_T + i * (bayW + PANEL_T);
    const bcx = bx0 + bayW / 2;
    if (i > 0) {
      addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, plinthH + (carcassH - plinthH) / 2, PANEL_T, bodyD, carcassH - plinthH - PANEL_T * 2);
    }

    const spanX0 = i === 0 ? -W / 2 : bx0 - PANEL_T / 2;
    const spanX1 = i === bayCount - 1 ? W / 2 : bx0 + bayW + PANEL_T / 2;

    // Place a 3-drawer cutlery/pot stack on every 2nd module when >= 2 modules
    const isDrawerBay = bayCount >= 2 && i % 2 === 1;
    if (isDrawerBay) {
      // Top shallow cutlery drawer (16 cm) + 2 deep pot drawers
      const cutH = 0.16;
      const remH = carcassH - plinthH - cutH;
      const potH = (remH - DOOR_GAP * 4) / 2;
      const frontY = bodyD + DOOR_T / 2;
      const fw = spanX1 - spanX0 - DOOR_GAP * 2;
      const fcx = (spanX0 + spanX1) / 2;

      const zTop = carcassH - DOOR_GAP - cutH / 2;
      const zMid = carcassH - cutH - DOOR_GAP * 2 - potH / 2;
      const zBot = plinthH + DOOR_GAP + potH / 2;
      for (const [cz, fh] of [
        [zTop, cutH - DOOR_GAP],
        [zMid, potH],
        [zBot, potH],
      ]) {
        addBox(parts, "drawer", fcx, frontY, cz, fw, DOOR_T, fh);
        addBox(parts, "interior", bcx, bodyD * 0.48, cz - fh * 0.06, Math.max(0.1, bayW - 0.03), bodyD - 0.08, Math.max(0.08, fh * 0.65));
        addHorizontalHandle(parts, fcx, bodyD + DOOR_T, cz + fh * 0.22, Math.min(0.18, fw * 0.35));
      }
      drawerCount += 3;
    } else {
      // Standard base cabinet with 1 adjustable shelf + door(s)
      addBox(parts, "interior", bcx, bodyD / 2, (botZ + topZ) / 2, bayW, bodyD - 0.04, PANEL_T);
      shelfCount += 1;
      const doorsInBay = bayW >= 0.68 ? 2 : 1;
      addDoorsForSpan(parts, spanX0, spanX1, plinthH, carcassH, bodyD, doorsInBay, "hinged", 0.8);
      doorCount += doorsInBay;
    }
  }

  const bits = [
    `${bayCount} alt modül`,
    doorCount > 0 ? `${doorCount} kapak` : "",
    drawerCount > 0 ? `${drawerCount} çekmece` : "",
    `${shelfCount} raf`,
    "tezgahlı",
  ].filter(Boolean);

  return {
    parts,
    effectiveDoorSwingCm: 55,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount,
      hasYukluk: false,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: false,
      label: bits.join(" · "),
    },
  };
}

function buildMutfakUst(W: number, D: number, H: number): ParametricPlan {
  const parts: BoxPart[] = [];
  const widthCm = W * 100;
  const bodyD = Math.max(0.22, D - DOOR_T);
  addCarcass(parts, W, D, H, 0, bodyD);

  const bayCount = computeBayCount(widthCm, 40, 60, 80);
  const innerW = W - PANEL_T * 2;
  const bayW = (innerW - PANEL_T * (bayCount - 1)) / bayCount;

  let doorCount = 0;
  let shelfCount = 0;

  for (let i = 0; i < bayCount; i++) {
    const bx0 = -W / 2 + PANEL_T + i * (bayW + PANEL_T);
    const bcx = bx0 + bayW / 2;
    if (i > 0) {
      addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, H / 2, PANEL_T, bodyD, H - PANEL_T * 2);
    }
    const spanX0 = i === 0 ? -W / 2 : bx0 - PANEL_T / 2;
    const spanX1 = i === bayCount - 1 ? W / 2 : bx0 + bayW + PANEL_T / 2;
    shelfCount += addShelvesInZone(parts, bcx, bayW, bodyD, PANEL_T, H - PANEL_T, 0.27);
    const doorsInBay = bayW >= 0.68 ? 2 : 1;
    addDoorsForSpan(parts, spanX0, spanX1, 0, H, bodyD, doorsInBay, "hinged", 0.16);
    doorCount += doorsInBay;
  }

  const bits = [`${bayCount} üst modül`, `${doorCount} kapak`, `${shelfCount} raf`];
  return {
    parts,
    effectiveDoorSwingCm: 40,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount: 0,
      hasYukluk: false,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: false,
      label: bits.join(" · "),
    },
  };
}

function buildMutfakBoy(W: number, D: number, H: number): ParametricPlan {
  const parts: BoxPart[] = [];
  const plinthH = 0.12;
  const bodyD = Math.max(0.48, D - DOOR_T);
  addCarcass(parts, W, D, H, plinthH, bodyD);

  const widthCm = W * 100;
  const hasPantryBay = widthCm >= 102;
  const ovenColW = hasPantryBay ? 0.6 - PANEL_T : W - PANEL_T * 2;
  const ovenX0 = -W / 2 + PANEL_T;
  const ovenCx = ovenX0 + ovenColW / 2;

  let bayCount = 1;
  let doorCount = 1;
  let drawerCount = 2;
  let shelfCount = 0;

  // Lower 2 deep pot drawers below oven (up to z = 0.78m)
  const ovenBotZ = 0.78;
  addDrawerStack(parts, ovenCx, ovenColW + PANEL_T * 0.5, bodyD, plinthH, ovenBotZ, 2, true);
  addBox(parts, "carcass", ovenCx, bodyD / 2, ovenBotZ, ovenColW, bodyD, PANEL_T);

  // Built-in 60x60 Oven fascia (black glass + control strip + metal handle)
  const ovenH = 0.595;
  const ovenTopZ = ovenBotZ + ovenH;
  addBox(parts, "dark-trim", ovenCx, bodyD - 0.01, ovenBotZ + ovenH / 2, ovenColW - 0.006, 0.04, ovenH - 0.008);
  addBox(parts, "glass", ovenCx, bodyD + 0.012, ovenBotZ + ovenH * 0.42, ovenColW - 0.05, 0.016, ovenH * 0.62);
  addBox(parts, "display", ovenCx, bodyD + 0.014, ovenBotZ + ovenH * 0.86, ovenColW * 0.34, 0.012, 0.045);
  addHorizontalHandle(parts, ovenCx, bodyD + 0.015, ovenBotZ + ovenH * 0.73, ovenColW * 0.72);
  addBox(parts, "carcass", ovenCx, bodyD / 2, ovenTopZ, ovenColW, bodyD, PANEL_T);

  // Built-in 45cm Microwave above oven if height permits
  let upperDoorBotZ = ovenTopZ + PANEL_T;
  const hasMicrowave = H - ovenTopZ >= 0.82;
  if (hasMicrowave) {
    const mwH = 0.38;
    addBox(parts, "dark-trim", ovenCx, bodyD - 0.01, ovenTopZ + PANEL_T + mwH / 2, ovenColW - 0.006, 0.04, mwH - 0.008);
    addBox(parts, "glass", ovenCx, bodyD + 0.012, ovenTopZ + PANEL_T + mwH * 0.5, ovenColW * 0.68, 0.014, mwH * 0.68);
    addBox(parts, "display", ovenCx + ovenColW * 0.36, bodyD + 0.014, ovenTopZ + PANEL_T + mwH * 0.55, 0.06, 0.012, 0.05);
    upperDoorBotZ = ovenTopZ + PANEL_T + mwH;
    addBox(parts, "carcass", ovenCx, bodyD / 2, upperDoorBotZ, ovenColW, bodyD, PANEL_T);
  }

  // Top storage cabinet above microwave/oven
  if (H - upperDoorBotZ > 0.25) {
    shelfCount += addShelvesInZone(parts, ovenCx, ovenColW, bodyD, upperDoorBotZ, H - PANEL_T, 0.3);
    addDoorsForSpan(parts, -W / 2, ovenX0 + ovenColW + PANEL_T / 2, upperDoorBotZ, H, bodyD, 1, "hinged", 0.22);
  }

  // Extra Pantry / Kiler tower automatically added when widened >= 102 cm!
  if (hasPantryBay) {
    const pantryStartX = ovenX0 + ovenColW + PANEL_T;
    const pantryTotalW = W / 2 - PANEL_T - pantryStartX;
    const pantryBays = computeBayCount(pantryTotalW * 100, 38, 55, 75);
    bayCount += pantryBays;
    const pBayW = (pantryTotalW - PANEL_T * (pantryBays - 1)) / pantryBays;

    addBox(parts, "carcass", pantryStartX - PANEL_T / 2, bodyD / 2, plinthH + (H - plinthH) / 2, PANEL_T, bodyD, H - plinthH - PANEL_T * 2);

    for (let i = 0; i < pantryBays; i++) {
      const bx0 = pantryStartX + i * (pBayW + PANEL_T);
      const bcx = bx0 + pBayW / 2;
      if (i > 0) {
        addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, plinthH + (H - plinthH) / 2, PANEL_T, bodyD, H - plinthH - PANEL_T * 2);
      }
      shelfCount += addShelvesInZone(parts, bcx, pBayW, bodyD, plinthH + PANEL_T, H - PANEL_T, 0.34);
    }

    const pDoors = clamp(Math.round((pantryTotalW * 100) / 48), 1, 3);
    addDoorsForSpan(parts, pantryStartX - PANEL_T / 2, W / 2, plinthH, H, bodyD, pDoors, "hinged", 0.48);
    doorCount += pDoors;
  }

  const bits = [
    hasMicrowave ? "Fırın + Mikrodalga kulesi" : "Ankastre fırın boy dolabı",
    hasPantryBay ? `+ ${bayCount - 1} kiler bölümü` : "",
    `${drawerCount} çekmece`,
    `${shelfCount} raf`,
  ].filter(Boolean);

  return {
    parts,
    effectiveDoorSwingCm: 55,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount,
      hasYukluk: H >= 2.35,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: true,
      label: bits.join(" · "),
    },
  };
}

function buildKilerCamasir(W: number, D: number, H: number): ParametricPlan {
  const parts: BoxPart[] = [];
  const widthCm = W * 100;
  const bodyD = Math.max(0.54, D - DOOR_T);
  addCarcass(parts, W, D, H, 0, bodyD);

  const hasSideTower = widthCm >= 104;
  const machineColW = hasSideTower ? 0.64 : W - PANEL_T * 2;
  const mX0 = -W / 2 + PANEL_T;
  const mCx = mX0 + machineColW / 2;

  let bayCount = 1;
  let doorCount = 1;
  let shelfCount = 1;

  // Lower Washer (60x84.5)
  addApplianceUnit(parts, "washer", mCx, 0.03, 0.018, Math.min(0.6, machineColW - 0.02), Math.min(0.58, bodyD - 0.04), 0.845);
  // Reinforced intermediate shelf
  const shelf1Z = 0.88;
  addBox(parts, "carcass", mCx, bodyD / 2, shelf1Z, machineColW, bodyD, 0.028);

  // Upper Dryer if height >= 182 cm
  let topCabinetZ = shelf1Z + 0.02;
  if (H >= 1.82) {
    addApplianceUnit(parts, "dryer", mCx, 0.03, shelf1Z + 0.015, Math.min(0.6, machineColW - 0.02), Math.min(0.58, bodyD - 0.04), 0.845);
    topCabinetZ = shelf1Z + 0.875;
    addBox(parts, "carcass", mCx, bodyD / 2, topCabinetZ, machineColW, bodyD, PANEL_T);
    shelfCount += 1;
  }

  // Top detergent cabinet above machines
  if (H - topCabinetZ > 0.25) {
    shelfCount += addShelvesInZone(parts, mCx, machineColW, bodyD, topCabinetZ, H - PANEL_T, 0.3);
    addDoorsForSpan(parts, -W / 2, mX0 + machineColW + PANEL_T / 2, topCabinetZ, H, bodyD, 2, "hinged", 0.25);
    doorCount = 2;
  }

  // Side tall broom / detergent tower automatically opens when width >= 104 cm
  if (hasSideTower) {
    const sideX0 = mX0 + machineColW + PANEL_T;
    const sideW = W / 2 - PANEL_T - sideX0;
    bayCount += 1;
    addBox(parts, "carcass", sideX0 - PANEL_T / 2, bodyD / 2, H / 2, PANEL_T, bodyD, H - PANEL_T * 2);
    const scx = sideX0 + sideW / 2;
    // Lower broom tall space (125 cm) + upper detergent shelves
    const broomTopZ = Math.min(1.28, H * 0.58);
    addBox(parts, "interior", scx, bodyD / 2, broomTopZ, sideW, bodyD - 0.04, PANEL_T);
    shelfCount += 1 + addShelvesInZone(parts, scx, sideW, bodyD, broomTopZ, H - PANEL_T, 0.28);
    const sDoors = sideW >= 0.65 ? 2 : 1;
    addDoorsForSpan(parts, sideX0 - PANEL_T / 2, W / 2, 0, H, bodyD, sDoors, "hinged", 0.48);
    doorCount += sDoors;
  }

  const bits = [
    H >= 1.82 ? "Çamaşır + Kurutma yuvası" : "Çamaşır yuvası",
    hasSideTower ? "+ süpürge/deterjan dolabı" : "",
    `${shelfCount} raf`,
  ].filter(Boolean);

  return {
    parts,
    effectiveDoorSwingCm: 58,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount: 0,
      hasYukluk: H >= 2.2,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: true,
      label: bits.join(" · "),
    },
  };
}

function buildTvUnitesi(W: number, D: number, H: number): ParametricPlan {
  const parts: BoxPart[] = [];
  const widthCm = W * 100;
  const consoleH = Math.min(H, 0.54);
  const plinthH = 0.1;
  const bodyD = Math.max(0.28, D - DOOR_T);

  addCarcass(parts, W, D, consoleH, plinthH, bodyD);

  const bayCount = computeBayCount(widthCm, 45, 62, 82);
  const innerW = W - PANEL_T * 2;
  const bayW = (innerW - PANEL_T * (bayCount - 1)) / bayCount;
  let doorCount = 0;
  let drawerCount = 0;
  let shelfCount = 0;

  for (let i = 0; i < bayCount; i++) {
    const bx0 = -W / 2 + PANEL_T + i * (bayW + PANEL_T);
    const bcx = bx0 + bayW / 2;
    if (i > 0) {
      addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, plinthH + (consoleH - plinthH) / 2, PANEL_T, bodyD, consoleH - plinthH - PANEL_T * 2);
    }
    const spanX0 = i === 0 ? -W / 2 : bx0 - PANEL_T / 2;
    const spanX1 = i === bayCount - 1 ? W / 2 : bx0 + bayW + PANEL_T / 2;
    const isCenterOpen = bayCount >= 3 && i === Math.floor(bayCount / 2);
    if (isCenterOpen) {
      // Open media / decoder shelf in center
      addBox(parts, "interior", bcx, bodyD / 2, plinthH + (consoleH - plinthH) * 0.52, bayW, bodyD - 0.03, PANEL_T);
      shelfCount += 1;
    } else if (i % 2 === 0) {
      addDoorsForSpan(parts, spanX0, spanX1, plinthH, consoleH, bodyD, 1, "hinged", 0.72);
      doorCount += 1;
    } else {
      addDrawerStack(parts, (spanX0 + spanX1) / 2, spanX1 - spanX0, bodyD, plinthH, consoleH, 2, true);
      drawerCount += 2;
    }
  }

  // If height >= 140 cm, add architectural slatted TV backdrop + side bookcase tower!
  if (H >= 1.4) {
    const panelZ0 = consoleH;
    const panelH = H - panelZ0;
    const hasBookcase = widthCm >= 220;
    const bookcaseW = hasBookcase ? 0.52 : 0;
    const tvPanelW = W - bookcaseW;
    const tvPanelX0 = -W / 2;

    // Backing board + vertical acoustic slats
    addBox(parts, "carcass", tvPanelX0 + tvPanelW / 2, 0.015, panelZ0 + panelH / 2, tvPanelW, 0.03, panelH);
    const slats = clamp(Math.floor(tvPanelW / 0.09), 6, 28);
    const step = tvPanelW / slats;
    for (let s = 0; s < slats; s++) {
      addBox(parts, "slat", tvPanelX0 + step * (s + 0.5), 0.038, panelZ0 + panelH / 2, 0.026, 0.02, panelH - 0.04);
    }

    // Floating top shelf above TV
    if (panelH >= 1.1) {
      addBox(parts, "carcass", tvPanelX0 + tvPanelW / 2, 0.13, H - 0.28, tvPanelW * 0.72, 0.24, 0.028);
      shelfCount += 1;
    }

    // Side bookcase tower
    if (hasBookcase) {
      const bCx = W / 2 - bookcaseW / 2;
      const bD = Math.min(0.32, bodyD);
      addBox(parts, "carcass", W / 2 - bookcaseW + PANEL_T / 2, bD / 2, panelZ0 + panelH / 2, PANEL_T, bD, panelH);
      addBox(parts, "carcass", W / 2 - PANEL_T / 2, bD / 2, panelZ0 + panelH / 2, PANEL_T, bD, panelH);
      addBox(parts, "carcass", bCx, bD / 2, H - PANEL_T / 2, bookcaseW - PANEL_T * 2, bD, PANEL_T);
      shelfCount += addShelvesInZone(parts, bCx, bookcaseW - PANEL_T * 2, bD, panelZ0, H - PANEL_T, 0.34);
    }
  }

  const bits = [
    `${bayCount} alt bölme`,
    doorCount > 0 ? `${doorCount} kapak` : "",
    drawerCount > 0 ? `${drawerCount} çekmece` : "",
    H >= 1.4 ? (widthCm >= 220 ? "çıtalı TV paneli + kitaplık" : "çıtalı TV paneli") : "",
  ].filter(Boolean);

  return {
    parts,
    effectiveDoorSwingCm: 42,
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount,
      hasYukluk: false,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: false,
      label: bits.join(" · "),
    },
  };
}

function buildOzelKutu(W: number, D: number, H: number): ParametricPlan {
  const parts: BoxPart[] = [];
  const plinthH = H >= 0.7 ? 0.06 : 0;
  const bodyD = Math.max(0.14, D - DOOR_T);
  addCarcass(parts, W, D, H, plinthH, bodyD);

  const bayCount = computeBayCount(W * 100, 35, 65, 95);
  const innerW = W - PANEL_T * 2;
  const bayW = (innerW - PANEL_T * (bayCount - 1)) / bayCount;
  let shelfCount = 0;

  for (let i = 0; i < bayCount; i++) {
    const bx0 = -W / 2 + PANEL_T + i * (bayW + PANEL_T);
    const bcx = bx0 + bayW / 2;
    if (i > 0) {
      addBox(parts, "carcass", bx0 - PANEL_T / 2, bodyD / 2, plinthH + (H - plinthH) / 2, PANEL_T, bodyD, H - plinthH - PANEL_T * 2);
    }
    shelfCount += addShelvesInZone(parts, bcx, bayW, bodyD, plinthH + PANEL_T, H - PANEL_T, 0.34);
  }

  const doorCount = clamp(Math.round((W * 100) / 48), 1, 9);
  addDoorsForSpan(parts, -W / 2, W / 2, plinthH, H, bodyD, doorCount, "hinged", 0.48);

  return {
    parts,
    effectiveDoorSwingCm: Math.min(55, Math.round((W * 100) / doorCount)),
    summary: {
      bayCount,
      doorCount,
      shelfCount,
      drawerCount: 0,
      hasYukluk: false,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: false,
      label: `${bayCount} bölme · ${doorCount} kapak · ${shelfCount} raf`,
    },
  };
}

/**
 * Reusable realistic Turkish appliance geometry helper (washer / dryer).
 */
function addApplianceUnit(
  parts: BoxPart[],
  kind: "washer" | "dryer",
  cx: number,
  y0: number,
  z0: number,
  W: number,
  D: number,
  H: number,
) {
  // Main enameled steel chassis
  addBox(parts, "metal", cx, y0 + D / 2, z0 + H / 2, W, D - 0.03, H);
  // Top lid
  addBox(parts, "metal", cx, y0 + D / 2, z0 + H - 0.015, W, D - 0.02, 0.03);
  // Control fascia band at top front
  const ctrlH = 0.13;
  addBox(parts, "dark-trim", cx, y0 + D - 0.015, z0 + H - ctrlH / 2 - 0.02, W - 0.012, 0.022, ctrlH);
  // Program dial + digital LED screen
  addBox(parts, "handle", cx, y0 + D + 0.004, z0 + H - ctrlH / 2 - 0.02, 0.048, 0.024, 0.048, "cylinder-y");
  addBox(parts, "display", cx + W * 0.24, y0 + D - 0.002, z0 + H - ctrlH / 2 - 0.02, 0.11, 0.01, 0.042);
  // Detergent/water tank drawer on left
  addBox(parts, "metal", cx - W * 0.3, y0 + D - 0.004, z0 + H - ctrlH / 2 - 0.02, W * 0.26, 0.018, ctrlH * 0.72);
  // Circular porthole drum door
  const drumR = Math.min(W * 0.36, 0.23);
  const drumZ = z0 + H * 0.45;
  addBox(parts, "dark-trim", cx, y0 + D - 0.005, drumZ, drumR * 2, 0.036, drumR * 2, "cylinder-y");
  addBox(
    parts,
    kind === "dryer" ? "dark-trim" : "glass",
    cx,
    y0 + D + 0.008,
    drumZ,
    drumR * 1.56,
    0.024,
    drumR * 1.56,
    "cylinder-y",
  );
  // Bottom service kickplate
  addBox(parts, "plinth", cx, y0 + D - 0.025, z0 + 0.04, W - 0.02, 0.03, 0.07);
}

function buildAppliance(
  kind: CabinetPresetKind,
  W: number,
  D: number,
  H: number,
): ParametricPlan {
  const parts: BoxPart[] = [];
  let label = "";
  let doorCount = 1;
  let effectiveDoorSwingCm = 55;

  if (kind === "fridge-combi") {
    const bodyD = Math.max(0.45, D - 0.06);
    // Main cabinet shell
    addBox(parts, "metal", 0, bodyD / 2, H / 2, W, bodyD, H);
    // Bottom freezer door (~34% height) + upper fridge door (~66% height)
    const freezerH = H * 0.34;
    const fridgeH = H - freezerH - 0.018;
    addBox(parts, "metal", 0, bodyD + 0.028, freezerH / 2 + 0.01, W - 0.006, 0.052, freezerH - 0.012);
    addBox(parts, "metal", 0, bodyD + 0.028, freezerH + 0.014 + fridgeH / 2, W - 0.006, 0.052, fridgeH - 0.008);
    // Recessed horizontal seam & digital temp strip
    addBox(parts, "dark-trim", 0, bodyD + 0.022, freezerH + 0.008, W - 0.01, 0.044, 0.016);
    addBox(parts, "display", 0, bodyD + 0.056, H * 0.74, 0.14, 0.008, 0.045);
    // Vertical brushed bar handles
    addVerticalHandle(parts, -W / 2 + 0.048, bodyD + 0.054, freezerH + 0.24, 0.34);
    addVerticalHandle(parts, -W / 2 + 0.048, bodyD + 0.054, freezerH - 0.12, 0.2);
    // Bottom ventilation plinth
    addBox(parts, "plinth", 0, bodyD / 2, 0.02, W - 0.03, bodyD - 0.04, 0.04);
    doorCount = 2;
    effectiveDoorSwingCm = Math.round(W * 100) + 4;
    label = `Kombi No Frost · ${Math.round(W * 100)}×${Math.round(D * 100)}×${Math.round(H * 100)} cm`;
  } else if (kind === "fridge-french") {
    const bodyD = Math.max(0.45, D - 0.06);
    addBox(parts, "metal", 0, bodyD / 2, H / 2, W, bodyD, H);
    const splitZ = H * 0.38;
    const upperH = H - splitZ - 0.014;
    const halfW = (W - 0.014) / 2;
    // 4 French-door panels
    for (const sx of [-1, 1]) {
      const cx = sx * (halfW / 2 + 0.004);
      addBox(parts, "metal", cx, bodyD + 0.028, splitZ + 0.01 + upperH / 2, halfW, 0.052, upperH - 0.01);
      addBox(parts, "metal", cx, bodyD + 0.028, splitZ / 2 + 0.005, halfW, 0.052, splitZ - 0.014);
      addVerticalHandle(parts, sx * 0.042, bodyD + 0.054, splitZ + 0.28, 0.38);
      addVerticalHandle(parts, sx * 0.042, bodyD + 0.054, splitZ - 0.14, 0.24);
    }
    // Water/ice dispenser recess on left upper door
    addBox(parts, "dark-trim", -halfW * 0.52, bodyD + 0.054, H * 0.68, 0.18, 0.012, 0.3);
    addBox(parts, "display", -halfW * 0.52, bodyD + 0.061, H * 0.78, 0.12, 0.006, 0.04);
    doorCount = 4;
    effectiveDoorSwingCm = Math.round((W * 100) / 2) + 8;
    label = `4 Kapılı Gardırop Tipi · ${Math.round(W * 100)}×${Math.round(D * 100)}×${Math.round(H * 100)} cm`;
  } else if (kind === "built-in-oven") {
    addBox(parts, "dark-trim", 0, D / 2, H / 2, W, D - 0.025, H);
    addBox(parts, "glass", 0, D - 0.006, H * 0.42, W - 0.04, 0.018, H * 0.62);
    addBox(parts, "display", 0, D - 0.004, H * 0.87, W * 0.34, 0.014, 0.046);
    addHorizontalHandle(parts, 0, D, H * 0.74, W * 0.74);
    for (const sx of [-1, 1]) {
      addBox(parts, "handle", sx * W * 0.34, D + 0.006, H * 0.87, 0.032, 0.022, 0.032, "cylinder-y");
    }
    effectiveDoorSwingCm = 52;
    label = `60'lık Ankastre Fırın · Niş 56×55×59 cm`;
  } else if (kind === "built-in-set") {
    // Base oven module (0..90 cm) + glass hob on counter + angled chimney hood (+65 cm above counter)
    const counterH = 0.9;
    addCarcass(parts, W, D, counterH - 0.04, 0.12, D - 0.025);
    addBox(parts, "counter", 0, D / 2, counterH - 0.02, W + 0.008, D, 0.04);
    // Built-in oven inside base cabinet
    addBox(parts, "dark-trim", 0, D - 0.02, 0.52, W - 0.02, 0.04, 0.59);
    addBox(parts, "glass", 0, D - 0.004, 0.48, W - 0.07, 0.016, 0.38);
    addHorizontalHandle(parts, 0, D, 0.69, W * 0.72);
    // 4-burner black glass hob on counter
    addBox(parts, "glass", 0, D * 0.52, counterH + 0.008, W - 0.04, D - 0.09, 0.014);
    for (const [bx, by] of [
      [-0.14, 0.18],
      [0.14, 0.18],
      [-0.14, 0.4],
      [0.14, 0.4],
    ]) {
      addBox(parts, "dark-trim", bx, by, counterH + 0.018, 0.11, 0.11, 0.012);
    }
    // Wall-mounted hood starting 65 cm above hob (z = 1.55m .. H)
    const hoodZ0 = counterH + 0.65;
    const hoodH = Math.max(0.36, Math.min(0.46, H - hoodZ0));
    addBox(parts, "glass", 0, 0.18, hoodZ0 + hoodH * 0.45, W, 0.32, hoodH);
    addBox(parts, "dark-trim", 0, 0.13, hoodZ0 + hoodH + (H - hoodZ0 - hoodH) / 2, 0.24, 0.22, Math.max(0.12, H - hoodZ0 - hoodH));
    effectiveDoorSwingCm = 55;
    label = `3'lü Ankastre Set · Fırın + Ocak + Davlumbaz`;
  } else if (kind === "dishwasher") {
    addBox(parts, "metal", 0, D / 2, H / 2, W, D - 0.02, H);
    addBox(parts, "dark-trim", 0, D - 0.008, H - 0.075, W - 0.01, 0.022, 0.11);
    addBox(parts, "display", 0, D + 0.002, H - 0.075, 0.14, 0.01, 0.036);
    addHorizontalHandle(parts, 0, D, H - 0.14, W * 0.38);
    addBox(parts, "plinth", 0, D - 0.025, 0.055, W - 0.02, 0.04, 0.11);
    effectiveDoorSwingCm = 62;
    label = `${Math.round(W * 100)}'lık Bulaşık Makinesi · Ön kapak payı 62 cm`;
  } else if (kind === "washer" || kind === "dryer") {
    addApplianceUnit(parts, kind, 0, 0, 0, W, D, H);
    effectiveDoorSwingCm = 54;
    label = `${kind === "washer" ? "Çamaşır" : "Kurutma"} Makinesi · ${Math.round(W * 100)}×${Math.round(D * 100)}×${Math.round(H * 100)} cm`;
  } else if (kind === "washer-dryer-tower") {
    const unitH = (H - 0.025) / 2;
    addApplianceUnit(parts, "washer", 0, 0, 0, W, D, unitH);
    addBox(parts, "dark-trim", 0, D / 2, unitH + 0.012, W - 0.01, D - 0.04, 0.024);
    addApplianceUnit(parts, "dryer", 0, 0, unitH + 0.025, W, D, unitH);
    doorCount = 2;
    effectiveDoorSwingCm = 54;
    label = `Üst Üste Çamaşır + Kurutma · ${Math.round(H * 100)} cm toplam boy`;
  } else if (kind === "combi-boiler") {
    addBox(parts, "metal", 0, D / 2, H / 2, W, D, H);
    addBox(parts, "dark-trim", 0, D - 0.006, 0.12, W * 0.72, 0.02, 0.11);
    addBox(parts, "display", 0, D + 0.004, 0.12, 0.09, 0.008, 0.045);
    // Flue pipe on top
    addBox(parts, "metal", 0, D * 0.42, H + 0.08, 0.1, 0.1, 0.16);
    effectiveDoorSwingCm = 35;
    label = `Duvar Tipi Yoğuşmalı Kombi · ${Math.round(W * 100)}×${Math.round(D * 100)}×${Math.round(H * 100)} cm`;
  } else {
    // Wall-mounted split AC indoor unit
    addBox(parts, "metal", 0, D / 2, H / 2, W, D, H);
    addBox(parts, "dark-trim", 0, D - 0.012, 0.042, W - 0.06, 0.03, 0.042);
    addBox(parts, "display", W * 0.28, D + 0.002, H * 0.5, 0.075, 0.006, 0.028);
    effectiveDoorSwingCm = 0;
    label = `Split Klima İç Ünite · ${Math.round(W * 100)}×${Math.round(D * 100)}×${Math.round(H * 100)} cm`;
  }

  return {
    parts,
    effectiveDoorSwingCm,
    summary: {
      bayCount: 1,
      doorCount,
      shelfCount: 0,
      drawerCount: 0,
      hasYukluk: false,
      hasBench: false,
      hasCoatRod: false,
      hasApplianceNiche: false,
      label,
    },
  };
}

/**
 * Generates the complete parametric 3D part list and structural summary for any placed cabinet/appliance.
 */
export function computeCabinetPlan(input: {
  presetId: string;
  widthCm: number;
  depthCm: number;
  heightCm: number;
  doorStyle?: DoorStyle;
}): ParametricPlan {
  const preset = getPreset(input.presetId);
  const W = clamp(input.widthCm, 20, 500) / 100;
  const D = clamp(input.depthCm, 14, 150) / 100;
  const H = clamp(input.heightCm, 20, 320) / 100;
  const doorStyle: DoorStyle = input.doorStyle ?? preset.defaultDoorStyle ?? "hinged";

  switch (preset.kind) {
    case "gardirop":
      return buildGardirop(W, D, H, doorStyle);
    case "vestiyer":
      return buildVestiyer(W, D, H, doorStyle);
    case "mutfak-alt":
      return buildMutfakAlt(W, D, H);
    case "mutfak-ust":
      return buildMutfakUst(W, D, H);
    case "mutfak-boy":
      return buildMutfakBoy(W, D, H);
    case "kiler-camasir":
      return buildKilerCamasir(W, D, H);
    case "tv-unitesi":
      return buildTvUnitesi(W, D, H);
    case "ozel-kutu":
      return buildOzelKutu(W, D, H);
    default:
      return buildAppliance(preset.kind, W, D, H);
  }
}

/**
 * Evaluates real engineering fit status (ceiling/beam collision, side clearance,
 * ventilation gap, and door swing space) in plain Turkish.
 */
export function evaluateFitCheck(
  item: Pick<PlacedCabinet, "presetId" | "widthCm" | "depthCm" | "heightCm" | "doorStyle">,
  probe: ClearanceProbe,
): FitEvaluation {
  const preset = getPreset(item.presetId);
  const plan = computeCabinetPlan(item);
  const warnings: string[] = [];
  let hasCollision = false;
  let hasTight = false;

  if (probe.furnitureOverlap) {
    hasCollision = true;
    const target = probe.blockingFurniture ? `${probe.blockingFurniture} ile` : "Mevcut eşyayla";
    warnings.push(`${target} çakışıyor — başka duvara alın`);
  }

  if (probe.topCm !== null) {
    const surfaceName = probe.beamAbove ? "Kirişe" : "Tavana";
    if (probe.topCm < -0.5) {
      hasCollision = true;
      warnings.push(
        `${surfaceName} ${Math.abs(Math.round(probe.topCm))} cm çarpıyor — yüksekliği düşürün`,
      );
    } else if (probe.topCm < preset.ventTopCm) {
      hasTight = true;
      warnings.push(
        `${surfaceName} boşluğu dar (${Math.round(probe.topCm)} cm · önerilen min ${preset.ventTopCm} cm)`,
      );
    }
  }

  if (probe.leftCm !== null) {
    if (probe.leftCm < -0.5) {
      hasCollision = true;
      warnings.push(`Sol tarafa ${Math.abs(Math.round(probe.leftCm))} cm sığmıyor`);
    } else if (probe.leftCm < preset.ventSideCm) {
      hasTight = true;
      warnings.push(`Sol yan havalandırma/açılım payı dar (${Math.round(probe.leftCm)} cm)`);
    }
  }

  if (probe.rightCm !== null) {
    if (probe.rightCm < -0.5) {
      hasCollision = true;
      warnings.push(`Sağ tarafa ${Math.abs(Math.round(probe.rightCm))} cm sığmıyor`);
    } else if (probe.rightCm < preset.ventSideCm) {
      hasTight = true;
      warnings.push(`Sağ yan havalandırma/açılım payı dar (${Math.round(probe.rightCm)} cm)`);
    }
  }

  const requiredFrontCm = plan.effectiveDoorSwingCm;
  if (probe.frontCm !== null) {
    if (probe.frontCm < -0.5) {
      hasCollision = true;
      warnings.push("Önünde engel var — yerini değiştirin");
    } else if (requiredFrontCm > 0 && probe.frontCm < requiredFrontCm) {
      hasTight = true;
      warnings.push(
        `Ön kapak açılımı dar (${Math.round(probe.frontCm)} cm · gereken ~${requiredFrontCm} cm)`,
      );
    }
  }

  const status: FitStatus = hasCollision ? "collision" : hasTight ? "tight" : "ok";

  const headline =
    status === "collision"
      ? warnings[0] ?? "Bu alana sığmıyor"
      : status === "tight"
        ? warnings[0] ?? "Sığıyor ama pay dar"
        : "Rahatça sığıyor";

  return { status, headline, warnings, requiredFrontCm };
}

export function createEmptyCabinetStore(): CabinetStore {
  return { schema: "selvi-cabinets-v1", items: [] };
}

export function serializeCabinetStore(store: CabinetStore): string {
  return JSON.stringify(store, null, 2);
}

export function parseCabinetStore(raw: string | null): CabinetStore {
  if (!raw) return createEmptyCabinetStore();
  try {
    const parsed = JSON.parse(raw) as Partial<CabinetStore>;
    if (!parsed || !Array.isArray(parsed.items)) return createEmptyCabinetStore();
    const valid = parsed.items.filter(
      (it): it is PlacedCabinet =>
        !!it &&
        typeof it.id === "string" &&
        typeof it.presetId === "string" &&
        typeof it.unit === "number" &&
        typeof it.roomId === "number" &&
        Array.isArray(it.anchor) &&
        it.anchor.length === 3 &&
        Array.isArray(it.normal) &&
        it.normal.length === 2 &&
        typeof it.widthCm === "number" &&
        typeof it.depthCm === "number" &&
        typeof it.heightCm === "number",
    );
    return { schema: "selvi-cabinets-v1", items: valid };
  } catch {
    return createEmptyCabinetStore();
  }
}
