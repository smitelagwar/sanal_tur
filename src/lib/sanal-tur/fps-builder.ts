import mounts from "@/app/sanal-tur/mounts.json";
import {
  dimensions,
  parked,
  positionOf,
  radians,
  relative,
  sourceId,
  standOff,
  validLayout,
  walls,
  type Layout,
  type Move,
  type Piece,
} from "@/app/sanal-tur/layout-data";
import {
  resolvePieceWorldVisualBounds,
  type LivePieceOffset,
} from "./live-piece-bounds";

const COUNTER_PARTS: Record<string, { center: number[]; size: number[] }[]> =
  mounts.parts;

export type FpsTool = "move" | "copy" | "delete";

export type CatalogCategoryId =
  | "all"
  | "seating"
  | "tables"
  | "storage"
  | "bed"
  | "kitchen"
  | "bath"
  | "lighting"
  | "decor"
  | "removed";

export type CatalogCategory = {
  id: CatalogCategoryId;
  label: string;
};

export const CATALOG_CATEGORIES: readonly CatalogCategory[] = [
  { id: "all", label: "Tümü" },
  { id: "seating", label: "Oturma" },
  { id: "tables", label: "Masa" },
  { id: "storage", label: "Dolap" },
  { id: "bed", label: "Yatak" },
  { id: "kitchen", label: "Mutfak" },
  { id: "bath", label: "Banyo" },
  { id: "lighting", label: "Aydınlatma" },
  { id: "decor", label: "Dekor" },
  { id: "removed", label: "Silinenler" },
] as const;

export const GUEST_LAYOUT_STORAGE_KEY = "selvi.guest.v1";

export function foldTr(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("ı", "i");
}

/**
 * Classifies every Mustafa Selvi furniture piece into an intuitive room/purpose category.
 * Matches all 1,168 pieces across all 6 apartments deterministically.
 */
export function classifyCatalogPiece(p: Pick<Piece, "label" | "mode">): Exclude<CatalogCategoryId, "all" | "removed"> {
  const f = foldTr(p.label);

  if (
    p.mode === "ceiling" ||
    /avize|spot|led|abajur|sarkit|aplik|lamba|aydinlatma/.test(f)
  ) {
    return "lighting";
  }

  if (
    /kanepe|koltuk|berjer|sandalye|puf|tabure|bank|oturma/.test(f)
  ) {
    return "seating";
  }

  if (/yatak|baza|komodin|karyola|besik/.test(f)) {
    return "bed";
  }

  if (
    /buzdolabi|firin|ocak|davlumbaz|bulasik|mikrodalga|evye|tezgah|mutfak|kettle|kahve|tost|kombi/.test(
      f,
    )
  ) {
    return "kitchen";
  }

  if (
    /klozet|tuvalet|dus|lavabo|batarya|havlu|klozet|banyo|camasir|kurutma|ayna|sabun|dis firca|sepet|cop|petek|radyator/.test(
      f,
    )
  ) {
    // Wall mirrors in rooms/entries are decor unless paired with bath words
    if (/ayna/.test(f) && !/banyo|lavabo|wc/.test(f)) return "decor";
    return "bath";
  }

  if (
    /dolap|gardiro|vestiyer|portmanto|kitaplik|raf|unite|konsol|sifonyer|vitrin|kiler|ayakkabi|cekmece/.test(
      f,
    )
  ) {
    return "storage";
  }

  if (/masa|sehpa|calisma|yemek/.test(f)) {
    return "tables";
  }

  return "decor";
}

function searchSynonyms(label: string): string {
  const f = foldTr(label);
  const extra: string[] = [];
  if (/kanepe|berjer/.test(f)) extra.push("koltuk oturma salon");
  if (/sandalye|tabure/.test(f)) extra.push("oturma yemek");
  if (/batarya/.test(f)) extra.push("musluk cesme banyo mutfak");
  if (/avize|spot|led|abajur|sarkit/.test(f)) extra.push("lamba aydinlatma isik");
  if (/buzdolabi|camasir|bulasik|firin|ocak|kurutma/.test(f)) extra.push("beyaz esya cihaz ankastre");
  if (/gardiro|vestiyer|portmanto|sifonyer|konsol|unite/.test(f)) extra.push("dolap depolama");
  if (/hali|kilim/.test(f)) extra.push("yer zemin dekor");
  if (/tablo|cerceve|resim/.test(f)) extra.push("duvar dekor sanat");
  if (/televizyon|tv/.test(f)) extra.push("tv ekran salon");
  if (/bitki|saksi|cicek/.test(f)) extra.push("yesil cicek dekor");
  if (/kombi/.test(f)) extra.push("kalorifer isitma mutfak");
  return extra.length ? `${f} ${extra.join(" ")}` : f;
}

export function filterCatalogPieces(
  pieces: readonly Piece[],
  category: CatalogCategoryId,
  query: string,
): Piece[] {
  const tokens = foldTr(query.trim())
    .split(/\s+/)
    .filter(Boolean);

  return pieces.filter((p) => {
    if (category !== "all" && category !== "removed") {
      if (classifyCatalogPiece(p) !== category) return false;
    }
    if (!tokens.length) return true;
    const hay = searchSynonyms(p.label);
    return tokens.every((t) => hay.includes(t));
  });
}

export function formatPieceDimsCm(size: readonly number[]): string {
  const w = Math.round((size[0] ?? 0) * 100);
  const d = Math.round((size[1] ?? 0) * 100);
  const h = Math.round((size[2] ?? 0) * 100);
  return `${w} × ${d} × ${h} cm`;
}

export function mountLabel(mode: Piece["mode"]): string {
  switch (mode) {
    case "floor":
      return "Zemin";
    case "wall":
      return "Duvar";
    case "surface":
      return "Yüzey";
    case "ceiling":
      return "Tavan";
    case "rug":
      return "Halı";
    default:
      return "Zemin";
  }
}

/**
 * Returns the unit horizontal forward vector (+X/+Y/-X/-Y) for a piece rotated by `angleDeg`.
 * By convention, local front faces +Y at 0° (matching furniture orientation & sofas.ts),
 * rotated counterclockwise around +Z by `radians(angleDeg)`.
 */
export function computePieceFrontVector(angleDeg: number): [number, number] {
  const a = radians(angleDeg);
  const fx = -Math.sin(a);
  const fy = Math.cos(a);
  return [
    Math.abs(fx) < 1e-6 ? 0 : fx,
    Math.abs(fy) < 1e-6 ? 0 : fy,
  ];
}

export type WallClearanceRay = {
  dir: "+X" | "-X" | "+Y" | "-Y";
  distanceCm: number;
  start: [number, number, number];
  end: [number, number, number];
};

/**
 * Computes exact orthogonal wall clearances (in cm) from the 4 sides of a piece's
 * rotated axis-aligned bounding footprint to the nearest architectural wall box
 * overlapping the piece's Z span.
 */
export function computeWallClearances(
  center: readonly [number, number, number],
  size: readonly number[],
  angleDeg: number,
  maxDistanceM = 4.5,
  wallBoxes: readonly (readonly number[])[] = walls,
  mode?: Piece["mode"],
): WallClearanceRay[] {
  const rad = radians(angleDeg);
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const sx = size[0] ?? 0;
  const sy = size[1] ?? 0;
  const sz = size[2] ?? 0;

  const halfX = (sx * c + sy * s) * 0.5;
  const halfY = (sx * s + sy * c) * 0.5;
  const halfZ = sz * 0.5;

  const minX = center[0] - halfX;
  const maxX = center[0] + halfX;
  const minY = center[1] - halfY;
  const maxY = center[1] + halfY;
  const minZ = center[2] - halfZ;
  const maxZ = center[2] + halfZ;
  const isCeiling = mode === "ceiling";
  const guideZ = isCeiling
    ? Math.max(0.04, Math.min(maxZ - 0.015, 2.82))
    : Math.max(0.04, Math.min(minZ + 0.04, 2.4));

  let bestPosX = maxDistanceM;
  let bestNegX = maxDistanceM;
  let bestPosY = maxDistanceM;
  let bestNegY = maxDistanceM;

  for (let i = 0; i < wallBoxes.length; i++) {
    const b = wallBoxes[i];
    const bMinX = b[0], bMinY = b[1], bMinZ = b[2];
    const bMaxX = b[3], bMaxY = b[4], bMaxZ = b[5];

    // Ceiling fixtures measure against the room's upper wall enclosure (z=2.1..2.5m),
    // even when LED spots sit flush at the 2.85m exposed-beam slab.
    if (isCeiling) {
      if (bMaxZ < 2.15 || bMinZ > 2.45) continue;
    } else if (bMaxZ <= minZ + 0.02 || bMinZ >= maxZ + 0.25) {
      continue;
    }

    // +X / -X rays require Y overlap with the piece footprint
    if (bMaxY > minY + 0.02 && bMinY < maxY - 0.02) {
      if (bMinX >= maxX - 0.015) {
        const d = Math.max(0, bMinX - maxX);
        if (d < bestPosX) bestPosX = d;
      }
      if (bMaxX <= minX + 0.015) {
        const d = Math.max(0, minX - bMaxX);
        if (d < bestNegX) bestNegX = d;
      }
    }

    // +Y / -Y rays require X overlap with the piece footprint
    if (bMaxX > minX + 0.02 && bMinX < maxX - 0.02) {
      if (bMinY >= maxY - 0.015) {
        const d = Math.max(0, bMinY - maxY);
        if (d < bestPosY) bestPosY = d;
      }
      if (bMaxY <= minY + 0.015) {
        const d = Math.max(0, minY - bMaxY);
        if (d < bestNegY) bestNegY = d;
      }
    }
  }

  const out: WallClearanceRay[] = [];
  if (bestPosX < maxDistanceM) {
    out.push({
      dir: "+X",
      distanceCm: Math.round(bestPosX * 100),
      start: [maxX, center[1], guideZ],
      end: [maxX + bestPosX, center[1], guideZ],
    });
  }
  if (bestNegX < maxDistanceM) {
    out.push({
      dir: "-X",
      distanceCm: Math.round(bestNegX * 100),
      start: [minX, center[1], guideZ],
      end: [minX - bestNegX, center[1], guideZ],
    });
  }
  if (bestPosY < maxDistanceM) {
    out.push({
      dir: "+Y",
      distanceCm: Math.round(bestPosY * 100),
      start: [center[0], maxY, guideZ],
      end: [center[0], maxY + bestPosY, guideZ],
    });
  }
  if (bestNegY < maxDistanceM) {
    out.push({
      dir: "-Y",
      distanceCm: Math.round(bestNegY * 100),
      start: [center[0], minY, guideZ],
      end: [center[0], minY - bestNegY, guideZ],
    });
  }

  return out.sort((a, b) => a.distanceCm - b.distanceCm);
}

/**
 * Formats the closest 2 wall clearances into a concise Turkish readout for the carry HUD.
 */
export function formatRelativeClearanceSummary(
  clearances: readonly WallClearanceRay[],
): string {
  if (!clearances.length) return "";
  const closest = clearances.slice(0, 2);
  return closest
    .map((c) => (c.distanceCm <= 1 ? "Duvara bitişik" : `Duvar ${c.distanceCm} cm`))
    .join(" · ");
}

export type WallEdgeMeasurement = {
  side: "left" | "right";
  shortLabel: "Sol" | "Sağ";
  fullLabel: "Sol kenar" | "Sağ kenar";
  distanceCm: number;
  start: [number, number, number];
  end: [number, number, number];
};

export type WallMountMetrics = {
  normal: [number, number];
  /** Viewer-aligned right unit tangent along the wall face when facing the wall */
  rightTangent: [number, number];
  wallPlane: number;
  /** World Z of finished floor reference (0 m in Mustafa Selvi architectural coordinates) */
  floorZ: number;
  /** Height of the piece's bottom edge above the floor, in cm */
  bottomHeightCm: number;
  /** Height of the piece's vertical center (aks) above the floor, in cm */
  centerHeightCm: number;
  /** Distance from the piece's top edge to the top of the host wall, in cm */
  ceilingClearanceCm: number | null;
  /** True for compact wall fixtures (Priz, Anahtar, Diafon, etc. <= 20 cm tall) where center axis height is standard */
  isCompactFixture: boolean;
  /** Piece horizontal width along the wall (m) and height (m) */
  widthAlongWallM: number;
  heightM: number;
  depthM: number;
  /** Viewer-left and viewer-right edge distances along the continuous host wall segment */
  leftEdge: WallEdgeMeasurement | null;
  rightEdge: WallEdgeMeasurement | null;
  nearestEdge: WallEdgeMeasurement | null;
  oppositeEdge: WallEdgeMeasurement | null;
  /** Vertical laser segment from floor to the bottom edge of the piece on the wall face */
  heightLine: {
    start: [number, number, number];
    end: [number, number, number];
  };
};

/**
 * Computes exact architectural wall-mount measurements for wall pieces (Priz, Anahtar, Tablo,
 * Televizyon, Kombi, Ayna, etc.):
 * - Viewer-aligned Left ("Sol") & Right ("Sağ") distances from the piece's side edges to the
 *   nearest continuous wall boundary (door/window jamb, outside corner, perpendicular wall, or column).
 * - Exact floor-to-bottom height ("Yerden") and center axis height ("Aks") in cm.
 * Returns null if the piece is not wall-mounted or is currently parked on the floor.
 */
export function computeWallMountMetrics(
  piece: Pick<Piece, "mode" | "facing" | "size" | "label" | "unit" | "id" | "center">,
  move: Move,
  wallBoxes: readonly (readonly number[])[] = walls,
): WallMountMetrics | null {
  if (piece.mode !== "wall") return null;
  if (parked(piece as Piece, move)) return null;

  const [x, y, z, angle] = move;
  const dims = dimensions(piece as Piece, move);
  const worldAngle = angle + piece.facing;
  const nx = Math.round(Math.cos(radians(worldAngle)));
  const ny = Math.round(Math.sin(radians(worldAngle)));
  if ((nx === 0 && ny === 0) || (nx !== 0 && ny !== 0)) return null;

  const alongX = ny !== 0; // Wall runs along X when normal is ±Y; runs along Y when normal is ±X
  const halfX = ((angle % 180 ? dims[1] : dims[0]) ?? 0) * 0.5;
  const halfY = ((angle % 180 ? dims[0] : dims[1]) ?? 0) * 0.5;
  const halfU = alongX ? halfX : halfY;
  const depthM = alongX ? halfY * 2 : halfX * 2;
  const heightM = dims[2] ?? 0;
  const halfZ = heightM * 0.5;
  const uCenter = alongX ? x : y;
  const pieceMinU = uCenter - halfU;
  const pieceMaxU = uCenter + halfU;
  const bottomZ = Math.max(0, z - halfZ);
  const topZ = z + halfZ;

  // Locate the architectural wall plane right behind the piece (exact standOff first, then nearest wall behind within 0.45m)
  const expectedPlane = (alongX ? y : x) - (alongX ? ny : nx) * standOff(piece as Piece);
  let wallPlane = expectedPlane;
  let matchedWallTop: number | null = null;

  const faceCoordOf = (b: readonly number[]): number =>
    nx > 0 ? b[3] : nx < 0 ? b[0] : ny > 0 ? b[4] : b[1];

  const collectOnPlane = (plane: number, tol: number): { u0: number; u1: number; topZ: number }[] => {
    const segs: { u0: number; u1: number; topZ: number }[] = [];
    for (let i = 0; i < wallBoxes.length; i++) {
      const b = wallBoxes[i];
      if (z < b[2] - 0.05 || z > b[5] + 0.05) continue;
      if (Math.abs(faceCoordOf(b) - plane) <= tol) {
        segs.push({
          u0: alongX ? b[0] : b[1],
          u1: alongX ? b[3] : b[4],
          topZ: b[5],
        });
      }
    }
    return segs;
  };

  let planeSegs = collectOnPlane(expectedPlane, 0.008);
  const spansCenter = (segs: { u0: number; u1: number }[]) =>
    segs.some((s) => uCenter >= s.u0 - 0.06 && uCenter <= s.u1 + 0.06);

  if (!spansCenter(planeSegs)) {
    // Fallback for original wall pieces slightly recessed into plaster/shaft boxes or mounted proud over wall panels
    const pieceBackCoord = (alongX ? y : x) - (alongX ? ny : nx) * (depthM * 0.5);
    let bestScore = 0.45;
    let bestPlane: number | null = null;
    for (let i = 0; i < wallBoxes.length; i++) {
      const b = wallBoxes[i];
      if (z < b[2] - 0.05 || z > b[5] + 0.05) continue;
      const u0 = alongX ? b[0] : b[1];
      const u1 = alongX ? b[3] : b[4];
      if (uCenter < u0 - 0.06 || uCenter > u1 + 0.06) continue;
      const f = faceCoordOf(b);
      const signed = (pieceBackCoord - f) * (alongX ? ny : nx);
      if (signed < -0.22 || signed > 0.45) continue;
      // Strongly prefer faces behind the piece, while still matching slightly recessed fixtures cleanly
      const score = signed >= -0.025 ? Math.abs(signed) : Math.abs(signed) + 0.05;
      if (score < bestScore) {
        bestScore = score;
        bestPlane = f;
      }
    }
    if (bestPlane !== null) {
      wallPlane = bestPlane;
      planeSegs = collectOnPlane(bestPlane, 0.012);
    }
  }

  // Merge touching segments along the same wall plane (handles 1-5mm Blender box seams)
  planeSegs.sort((a, b) => a.u0 - b.u0);
  const merged: { u0: number; u1: number; topZ: number }[] = [];
  for (const s of planeSegs) {
    const prev = merged[merged.length - 1];
    if (!prev || s.u0 > prev.u1 + 0.012) {
      merged.push({ ...s });
    } else {
      prev.u1 = Math.max(prev.u1, s.u1);
      prev.topZ = Math.min(prev.topZ, s.topZ);
    }
  }

  let hostSpan = merged.find((s) => uCenter >= s.u0 - 0.06 && uCenter <= s.u1 + 0.06) ?? null;

  // Clamp hostSpan against any projecting columns or perpendicular walls protruding into the room on that face
  if (hostSpan) {
    let spanMin = hostSpan.u0;
    let spanMax = hostSpan.u1;
    matchedWallTop = hostSpan.topZ;

    for (let i = 0; i < wallBoxes.length; i++) {
      const b = wallBoxes[i];
      // Must vertically overlap the piece's Z span
      if (b[5] <= bottomZ + 0.01 || b[2] >= topZ - 0.01) continue;

      // Must protrude past wallPlane into the room (perpendicular wall or projecting column)
      // while still starting near or behind the wall plane so opposite-side walls are ignored
      let protrudes = false;
      if (nx > 0) {
        protrudes = b[3] > wallPlane + 0.015 && b[0] <= wallPlane + Math.max(depthM, 0.25);
      } else if (nx < 0) {
        protrudes = b[0] < wallPlane - 0.015 && b[3] >= wallPlane - Math.max(depthM, 0.25);
      } else if (ny > 0) {
        protrudes = b[4] > wallPlane + 0.015 && b[1] <= wallPlane + Math.max(depthM, 0.25);
      } else if (ny < 0) {
        protrudes = b[1] < wallPlane - 0.015 && b[4] >= wallPlane - Math.max(depthM, 0.25);
      }
      if (!protrudes) continue;

      const bMinU = alongX ? b[0] : b[1];
      const bMaxU = alongX ? b[3] : b[4];
      if (bMaxU <= pieceMinU + 0.018 && bMaxU > spanMin) {
        spanMin = bMaxU;
      }
      if (bMinU >= pieceMaxU - 0.018 && bMinU < spanMax) {
        spanMax = bMinU;
      }
    }

    hostSpan = { u0: spanMin, u1: spanMax, topZ: hostSpan.topZ };
  }

  // Guide plane floats 1.4 cm proud of both the wall face and the piece's front face so lines never clip or Z-fight
  const nSign = alongX ? ny : nx;
  const pieceFrontCoord = (alongX ? y : x) + nSign * (depthM * 0.5 + 0.014);
  const wallFrontCoord = wallPlane + nSign * Math.max(depthM + 0.014, 0.022);
  const guideN =
    nSign > 0
      ? Math.max(pieceFrontCoord, wallFrontCoord)
      : Math.min(pieceFrontCoord, wallFrontCoord);
  const makeWallPoint = (uVal: number, zVal: number): [number, number, number] =>
    alongX ? [uVal, guideN, zVal] : [guideN, uVal, zVal];

  // Viewer facing the wall looks along (-nx, -ny, 0):
  // viewer Right = (-ny, nx, 0); viewer Left = (ny, -nx, 0)
  const rightTangent: [number, number] = [-ny, nx];
  const rightSignAlongU = alongX ? rightTangent[0] : rightTangent[1]; // +1 or -1

  let leftEdge: WallEdgeMeasurement | null = null;
  let rightEdge: WallEdgeMeasurement | null = null;

  if (hostSpan) {
    const distNegU = Math.max(0, pieceMinU - hostSpan.u0);
    const distPosU = Math.max(0, hostSpan.u1 - pieceMaxU);

    const negMeasure: WallEdgeMeasurement = {
      side: rightSignAlongU > 0 ? "left" : "right",
      shortLabel: rightSignAlongU > 0 ? "Sol" : "Sağ",
      fullLabel: rightSignAlongU > 0 ? "Sol kenar" : "Sağ kenar",
      distanceCm: Math.round(distNegU * 100),
      start: makeWallPoint(pieceMinU, z),
      end: makeWallPoint(hostSpan.u0, z),
    };
    const posMeasure: WallEdgeMeasurement = {
      side: rightSignAlongU > 0 ? "right" : "left",
      shortLabel: rightSignAlongU > 0 ? "Sağ" : "Sol",
      fullLabel: rightSignAlongU > 0 ? "Sağ kenar" : "Sol kenar",
      distanceCm: Math.round(distPosU * 100),
      start: makeWallPoint(pieceMaxU, z),
      end: makeWallPoint(hostSpan.u1, z),
    };

    if (negMeasure.side === "left") {
      leftEdge = negMeasure;
      rightEdge = posMeasure;
    } else {
      leftEdge = posMeasure;
      rightEdge = negMeasure;
    }
  }

  let nearestEdge: WallEdgeMeasurement | null = null;
  let oppositeEdge: WallEdgeMeasurement | null = null;
  if (leftEdge && rightEdge) {
    if (leftEdge.distanceCm <= rightEdge.distanceCm) {
      nearestEdge = leftEdge;
      oppositeEdge = rightEdge;
    } else {
      nearestEdge = rightEdge;
      oppositeEdge = leftEdge;
    }
  } else {
    nearestEdge = leftEdge ?? rightEdge;
  }

  const floorZ = 0;
  const bottomHeightCm = Math.max(0, Math.round((bottomZ - floorZ) * 100));
  const centerHeightCm = Math.max(0, Math.round((z - floorZ) * 100));
  const ceilingClearanceCm =
    matchedWallTop !== null ? Math.max(0, Math.round((matchedWallTop - topZ) * 100)) : null;

  return {
    normal: [nx, ny],
    rightTangent,
    wallPlane,
    floorZ,
    bottomHeightCm,
    centerHeightCm,
    ceilingClearanceCm,
    isCompactFixture: heightM <= 0.2,
    widthAlongWallM: halfU * 2,
    heightM,
    depthM,
    leftEdge,
    rightEdge,
    nearestEdge,
    oppositeEdge,
    heightLine: {
      start: makeWallPoint(uCenter, Math.max(0.012, floorZ + 0.012)),
      end: makeWallPoint(uCenter, Math.max(0.015, bottomZ)),
    },
  };
}

/**
 * Formats live wall-mount measurements into a clean, tabular Turkish readout for both
 * desktop and mobile HUDs (e.g. "Sol 42 cm · Sağ 118 cm · Yerden 105 cm", or for compact
 * outlets/switches "Sol 42 cm · Yerden 31 cm (aks 35 cm)").
 */
export function formatWallMountSummary(
  metrics: WallMountMetrics,
  opts?: { compact?: boolean },
): string {
  const compact = opts?.compact ?? false;
  const parts: string[] = [];

  if (metrics.nearestEdge) {
    const n = metrics.nearestEdge;
    const edgeText =
      n.distanceCm <= 1
        ? `${n.fullLabel}a bitişik`
        : compact
          ? `${n.shortLabel} ${n.distanceCm} cm`
          : `${n.fullLabel} ${n.distanceCm} cm`;
    parts.push(edgeText);

    if (
      metrics.oppositeEdge &&
      metrics.oppositeEdge.distanceCm <= (compact ? 300 : 420)
    ) {
      parts.push(`${metrics.oppositeEdge.shortLabel} ${metrics.oppositeEdge.distanceCm} cm`);
    }
  }

  if (metrics.isCompactFixture) {
    parts.push(
      compact
        ? `Yükseklik ${metrics.centerHeightCm} cm`
        : `Yerden ${metrics.bottomHeightCm} cm (aks ${metrics.centerHeightCm} cm)`,
    );
  } else {
    parts.push(`Yerden ${metrics.bottomHeightCm} cm`);
  }

  return parts.join(" · ");
}

/**
 * Safe guest local-draft read/write helpers (ZERO network calls).
 */
export function readGuestLayout(raw: string | null | undefined): Layout {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return validLayout(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function serializeGuestLayout(layout: Layout): string {
  return JSON.stringify(layout);
}

export function countLayoutChanges(layout: Layout): number {
  return Object.keys(layout).length;
}

/**
 * Slab-method ray-AABB intersection returning distance >= 0 or Infinity on miss.
 */
export function rayAabbDistance(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): number {
  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return Infinity;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return Infinity;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return Infinity;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }

  if (tmax < 0) return Infinity;
  return tmin >= 0 ? tmin : 0;
}

/**
 * Ray intersection against a Z-axis-rotated Oriented Bounding Box (OBB).
 * Returns hit distance along the normalized ray or Infinity on miss.
 */
export function rayObbDistance(
  originVec: readonly [number, number, number],
  dirVec: readonly [number, number, number],
  center: readonly [number, number, number],
  size: readonly number[],
  angleDeg: number,
  pad: number | readonly [number, number, number] = 0.012,
): number {
  const a = -radians(angleDeg);
  const c = Math.cos(a);
  const s = Math.sin(a);

  const rx = originVec[0] - center[0];
  const ry = originVec[1] - center[1];
  const rz = originVec[2] - center[2];

  const lx = rx * c - ry * s;
  const ly = rx * s + ry * c;

  const ldx = dirVec[0] * c - dirVec[1] * s;
  const ldy = dirVec[0] * s + dirVec[1] * c;

  const padX = typeof pad === "number" ? pad : pad[0];
  const padY = typeof pad === "number" ? pad : pad[1];
  const padZ = typeof pad === "number" ? pad : pad[2];

  const hx = (size[0] ?? 0) * 0.5 + padX;
  const hy = (size[1] ?? 0) * 0.5 + padY;
  const hz = (size[2] ?? 0) * 0.5 + padZ;

  return rayAabbDistance(lx, ly, rz, ldx, ldy, dirVec[2], -hx, -hy, -hz, hx, hy, hz);
}

function pointInsideBoxWithMargin(
  pt: readonly [number, number, number],
  box: readonly number[],
  margin: number,
): boolean {
  return (
    pt[0] >= box[0] - margin &&
    pt[0] <= box[3] + margin &&
    pt[1] >= box[1] - margin &&
    pt[1] <= box[4] + margin &&
    pt[2] >= box[2] - margin &&
    pt[2] <= box[5] + margin
  );
}

/**
 * Ultra-fast (~0.05 ms) pure-math wall-occluded Ray–OBB furniture & fixture picker.
 * - Uses live runtime geometry bounds (`liveBounds`) so ceiling LED spots at 2.85m,
 *   pendants, and furniture always match their actual visible 3D meshes.
 * - Occludes pieces in OTHER rooms behind solid walls, while never falsely occluding
 *   recessed wall fixtures or floor-parked items inside walkable alcove boxes (e.g. WC/Mutfak).
 * - Gives thin ceiling fixtures (`Spot`, `LED panel`), compact wall/parked fixtures
 *   (`Musluk`, `Priz`, `Anahtar`), and tabletop `surface` accessories generous hit boxes
 *   and clean priority over supporting tables, floors, and rugs.
 */
export function pickPieceByRayObb(
  rayOrigin: readonly [number, number, number],
  rayDir: readonly [number, number, number],
  pieces: readonly Piece[],
  getPosition: (p: Piece) => Move,
  maxRange = 12.0,
  wallBoxes: readonly (readonly number[])[] = walls,
  liveBounds?: ReadonlyMap<string, LivePieceOffset>,
): { piece: Piece; distance: number; move: Move } | null {
  // 1. Collect all wall boxes intersected by the ray along [0, maxRange]
  const wallHits: { dist: number; box: readonly number[] }[] = [];
  for (let i = 0; i < wallBoxes.length; i++) {
    const b = wallBoxes[i];
    const d = rayAabbDistance(
      rayOrigin[0],
      rayOrigin[1],
      rayOrigin[2],
      rayDir[0],
      rayDir[1],
      rayDir[2],
      b[0],
      b[1],
      b[2],
      b[3],
      b[4],
      b[5],
    );
    if (d < maxRange) {
      wallHits.push({ dist: d, box: b });
    }
  }

  // 2. Test live OBBs of visible furniture & fixture pieces in the current apartment
  let bestPiece: Piece | null = null;
  let bestMove: Move | null = null;
  let bestDist = Infinity;
  let bestScore = Infinity;

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const move = getPosition(piece);
    if (!move || move[2] < -10) continue;

    const visual = resolvePieceWorldVisualBounds(piece, move, liveBounds);
    const dims = visual.size;
    const maxDim = Math.max(dims[0], dims[1], dims[2]);
    const isThinCeiling = piece.mode === "ceiling" && dims[2] < 0.08;
    const isCompactFixture = maxDim <= 0.28;
    const isParked = parked(piece, move);

    const pad: number | readonly [number, number, number] = isThinCeiling
      ? [0.06, 0.06, 0.05]
      : piece.mode === "ceiling"
        ? [0.035, 0.035, 0.035]
        : isCompactFixture
          ? [0.048, 0.048, 0.048]
          : piece.mode === "surface"
            ? 0.035
            : piece.mode === "wall"
              ? 0.025
              : 0.012;

    // For L-shaped counters (e.g. Mutfak tezgâhı), test the real solid sub-arms
    // instead of the giant hollow bounding box that spans the empty kitchen center.
    const subParts = COUNTER_PARTS[sourceId(piece)];
    let hitDist = Infinity;
    let hitCenter: readonly [number, number, number] = visual.center;

    if (subParts && subParts.length > 0) {
      for (let sp = 0; sp < subParts.length; sp++) {
        const part = subParts[sp];
        const rel = relative(
          [part.center[0], part.center[1], piece.center[2]],
          piece.center,
          move,
        );
        const partCenter: [number, number, number] = [rel[0], rel[1], visual.center[2]];
        const partDims: [number, number, number] = [part.size[0], part.size[1], dims[2]];
        const d = rayObbDistance(
          rayOrigin,
          rayDir,
          partCenter,
          partDims,
          move[3],
          pad,
        );
        if (d > 0.005 && d < hitDist) {
          hitDist = d;
          hitCenter = partCenter;
        }
      }
    } else {
      const d = rayObbDistance(
        rayOrigin,
        rayDir,
        visual.center,
        dims,
        move[3],
        pad,
      );
      // Ignore hitDist <= 0.005 (camera eye strictly inside a surrounding/hollow OBB like
      // an open shelf frame or shower enclosure) so it never blinds rays to items in front.
      if (d > 0.005) {
        hitDist = d;
      }
    }
    if (hitDist === Infinity || hitDist > maxRange) continue;

    // Wall occlusion: ignore walls that contain the piece itself (recessed wall fixtures
    // or floor-parked items in walkable WC/Mutfak alcove zones) or contain the camera eye.
    const wallTol = piece.mode === "wall" || isThinCeiling ? 0.09 : 0.035;
    let occluded = false;
    for (let w = 0; w < wallHits.length; w++) {
      const wh = wallHits[w];
      if (wh.dist >= hitDist - wallTol) continue;
      if (
        pointInsideBoxWithMargin(hitCenter, wh.box, 0.06) ||
        pointInsideBoxWithMargin(rayOrigin, wh.box, 0.04)
      ) {
        continue;
      }
      occluded = true;
      break;
    }
    if (occluded) continue;

    // Small fixtures, ceiling spots, parked items, tabletop accessories, and nested appliances
    // (like Çamaşır/Kurutma makinesi inside an open Kiler rafı) win cleanly over larger frames.
    let score = hitDist;
    if (isParked && isCompactFixture) score -= 0.14;
    else if (isThinCeiling) score -= 0.1;
    else if (piece.mode === "wall" && isCompactFixture) score -= 0.1;
    else if (piece.mode === "surface") score -= 0.08;
    else if (piece.mode === "ceiling") score -= 0.04;
    else if (piece.mode === "rug") score += 0.08;
    else if (piece.label === "Kiler rafı") score += 0.06;

    if (score < bestScore) {
      bestScore = score;
      bestDist = hitDist;
      bestPiece = piece;
      bestMove = move;
    }
  }

  return bestPiece && bestMove
    ? { piece: bestPiece, distance: bestDist, move: bestMove }
    : null;
}

/**
 * Convenience helper for tests/callers using default layout positions.
 */
export function defaultPositionGetter(layout: Layout): (p: Piece) => Move {
  return (p: Piece) => positionOf(p, layout);
}

/**
 * Generates 8 L-bracket line segments (16 vertices = 48 floats) framing the 4 corners
 * of a rotated furniture footprint at height `z`. Makes placement bounds unmistakably crisp
 * on both light parquet and dark marble floors.
 */
export function computeCornerBracketSegments(
  center: readonly [number, number, number],
  dims: readonly number[],
  angleDeg: number,
  z: number,
  margin = 0.03,
): Float32Array {
  const out = new Float32Array(48);
  const hx = (dims[0] ?? 0.4) * 0.5 + margin;
  const hy = (dims[1] ?? 0.4) * 0.5 + margin;
  const arm = Math.max(0.08, Math.min(0.24, Math.min(hx, hy) * 0.42));

  const rad = radians(angleDeg);
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  const corners: readonly [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  let idx = 0;
  for (let i = 0; i < 4; i++) {
    const [sx, sy] = corners[i];
    const cx = sx * hx;
    const cy = sy * hy;
    const ax = cx - sx * arm;
    const ay = cy - sy * arm;

    // Corner world position
    const wx = center[0] + cx * c - cy * s;
    const wy = center[1] + cx * s + cy * c;

    // Arm along local X
    const x1 = center[0] + ax * c - cy * s;
    const y1 = center[1] + ax * s + cy * c;

    // Arm along local Y
    const x2 = center[0] + cx * c - ay * s;
    const y2 = center[1] + cx * s + ay * c;

    out[idx++] = wx; out[idx++] = wy; out[idx++] = z;
    out[idx++] = x1; out[idx++] = y1; out[idx++] = z;

    out[idx++] = wx; out[idx++] = wy; out[idx++] = z;
    out[idx++] = x2; out[idx++] = y2; out[idx++] = z;
  }

  return out;
}

/**
 * Returns true when Shift-placing a copied or newly spawned catalog piece should
 * keep another identical copy in hand for rapid Sims/House Flipper-style stamping.
 */
export function shouldMultiPlace(pendingCopy: boolean, shiftKey: boolean): boolean {
  return pendingCopy && shiftKey;
}

/**
 * Returns true if the piece's current pose differs meaningfully from its
 * original architectural position/rotation (used for "Taşındı" badge & 0-key reset).
 */
export function isPieceMovedFromOrigin(
  piece: Pick<Piece, "center">,
  currentMove: Move,
): boolean {
  const dx = Math.abs(currentMove[0] - piece.center[0]);
  const dy = Math.abs(currentMove[1] - piece.center[1]);
  const dz = Math.abs(currentMove[2] - piece.center[2]);
  const da = ((currentMove[3] % 360) + 360) % 360;
  return dx > 0.015 || dy > 0.015 || dz > 0.015 || da !== 0;
}

/**
 * Returns true when a piece supports 90° rotation in place.
 * Floor furniture, rugs, tabletop accessories, and ceiling fixtures (Avize, Perde,
 * LED panel, Antre sarkıtı) rotate cleanly in place. Wall-mounted fixtures auto-align
 * to whichever wall you aim at when carried, and circular LED Spots are symmetric.
 */
export function canPieceRotateInPlace(
  piece: Pick<Piece, "mode"> & { label?: string; size?: readonly number[] },
  _parkable = false,
  currentMove?: Move,
): boolean {
  void _parkable;
  if (piece.mode === "ceiling") {
    return piece.label !== "Spot";
  }
  if (piece.mode === "wall" && currentMove && piece.size) {
    return parked(piece as Piece, currentMove);
  }
  return (
    piece.mode === "floor" ||
    piece.mode === "rug" ||
    piece.mode === "surface"
  );
}

/**
 * Returns true when pressing Q/R while carrying should NOT call `editor.rotate()`,
 * because `editor.ts` flips `free = true` on carried wall items (disabling wall snapping
 * and dropping them onto the floor). Wall items auto-rotate to any wall face you look at
 * unless the user explicitly pressed T ("Zemine al") to park them on the floor.
 */
export function shouldBlockCarryWallRotate(
  pieceMode: Piece["mode"],
  forcedFloorPark: boolean,
): boolean {
  return pieceMode === "wall" && !forcedFloorPark;
}

/**
 * Computes the desired initial `editor.range` reach (in meters) right after `editor.select()`
 * or `editor.add()` starts carrying a piece (which defaults to `reach = 1.65 m`).
 * - Ceiling fixtures (`Spot`, `LED panel`, `Avize`, `Antre sarkıtı`, `Perde`) use `5.5 m`
 *   so aiming anywhere across the ceiling tracks 1:1 under the crosshair across the room.
 * - Wall and surface pieces return `null` to keep `manual = false` so automatic wall-snapping
 *   and counter/tabletop-snapping work at any distance.
 * - Distant floor/rug pieces (> 2.1 m) keep their natural pickup distance (clamped to 4.2 m)
 *   so they never jump into the player's face.
 */
export function computeInitialCarryReach(
  pieceMode: Piece["mode"],
  horizontalDistanceM?: number,
): number | null {
  if (pieceMode === "ceiling") return 5.5;
  if (pieceMode === "wall" || pieceMode === "surface") return null;
  if (
    typeof horizontalDistanceM === "number" &&
    Number.isFinite(horizontalDistanceM) &&
    horizontalDistanceM > 2.1
  ) {
    return Math.min(4.2, horizontalDistanceM);
  }
  return null;
}

export type HoverActionHint = {
  key: string;
  label: string;
};

/**
 * Computes concise, contextual House Flipper action keycaps for the currently
 * illuminated piece under the crosshair or cursor.
 */
export function getHoverQuickActions(params: {
  tool: FpsTool;
  locked: boolean;
  canRotate: boolean;
  movedFromOrigin: boolean;
  isCopyPiece: boolean;
}): HoverActionHint[] {
  if (params.tool === "delete") {
    return [{ key: params.locked ? "Sol Tık" : "Del", label: "Sil" }];
  }
  if (params.tool === "copy") {
    return [{ key: params.locked ? "Sol Tık" : "C", label: "Kopyala" }];
  }

  const actions: HoverActionHint[] = [
    { key: params.locked ? "Sol Tık" : "E", label: "Taşı" },
  ];
  if (params.canRotate) {
    actions.push({ key: "Q/R", label: "Döndür" });
  }
  actions.push({ key: "C", label: "Kopyala" });
  actions.push({ key: "Del", label: "Sil" });
  if (params.movedFromOrigin && !params.isCopyPiece) {
    actions.push({ key: "0", label: "İlk Yer" });
  }
  return actions;
}


