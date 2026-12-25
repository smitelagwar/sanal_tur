/**
 * Pure architectural mathematics for 3D Dollhouse (Kuşbakışı Maket) framing,
 * cutaway heights, room-pin projection, and Cinematic Guided Presentation Routes
 * across ALL TourPack drivers (selvi-kat-bin-v1 and glb-scene-v1).
 *
 * Strictly zero DOM / Three.js imports so every calculation is deterministically
 * verified with node:test.
 */

import type { CatalogRoom } from "./catalog";
import { formatTourUnitName } from "./tour-pack";

export type DollhouseScope = "unit" | "floor";
export type DollhousePreset = "isometric" | "top" | "showcase";
export type CinemaSpeed = 0.75 | 1 | 1.5;

export type Bounds3D = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  spanX: number;
  spanY: number;
  spanZ: number;
  radius: number;
};

export type DollhouseOrbitState = {
  targetX: number;
  targetY: number;
  targetZ: number;
  /** Horizontal azimuth angle around the vertical axis (radians) */
  azimuth: number;
  /** Polar angle from vertical zenith (radians): ~0.08 = top-down, ~0.82 = isometric, ~1.18 = low showcase */
  polar: number;
  /** Orbit distance from target (meters) */
  distance: number;
};

export type CinemaStop = {
  index: number;
  room: CatalogRoom;
  unitLabel: string;
  title: string;
  subtitle: string;
  caption: string;
  /** Base dwell duration in seconds at 1x speed */
  dwellSeconds: number;
  /** Gentle horizontal pan sweep around room.yaw (radians, half-amplitude) */
  panHalfRad: number;
  /** Subtle horizontal dolly distance along/across sightline (meters) */
  dollyMeters: number;
  /** Subtle start/end pitch (radians) */
  pitchStart: number;
  pitchEnd: number;
};

export type CinemaPoseSample = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** 0..1 progress inside this stop */
  progress: number;
  /** 0..1 fade curtain alpha (0 = fully clear scene, 1 = brief transition veil) */
  veilAlpha: number;
};

export type UnitSummaryPin = {
  unit: number;
  label: string;
  shortLabel: string;
  roomCount: number;
  totalArea: number;
  x: number;
  y: number;
  z: number;
  primaryRoom: CatalogRoom;
};

export const DOLLHOUSE_DEFAULT_CUT_HEIGHT = 2.28;
export const DOLLHOUSE_MIN_CUT_HEIGHT = 1.05;
export const DOLLHOUSE_MAX_CUT_HEIGHT = 3.1;
export const DOLLHOUSE_MIN_POLAR = 0.08;
export const DOLLHOUSE_MAX_POLAR = 1.28;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Architectural storytelling order for Turkish & English room labels so an
 * automatic presentation feels like an architect guiding a guest naturally
 * from entrance -> living room -> kitchen -> balcony -> bedrooms -> wet rooms.
 */
export function getRoomStoryPriority(label: string, area: number): number {
  const l = label.toLocaleLowerCase("tr-TR").trim();
  if (/antre|giriş|giris|hol|lobi|foyer|entry/.test(l)) return 10;
  if (/salon|living|yaşam|yasam/.test(l)) return 20;
  if (/mutfak|kitchen/.test(l)) return 30;
  if (/balkon|teras|balcony|terrace|veranda/.test(l)) return 40;
  if (/oturma|aile|family|lounge/.test(l)) return 50;
  if (/ebeveyn.*yatak|ana.*yatak|master/.test(l)) return 60;
  if (/yatak|bedroom/.test(l)) return 65;
  if (/giyinme|dressing/.test(l)) return 70;
  if (/genç|genc|çocuk|cocuk|çalışma|calisma|ofis|study|office/.test(l)) return 75;
  if (/ebeveyn.*duş|ebeveyn.*dus|duş|dus|banyo|bath/.test(l)) return 82;
  if (/lavabo|wc|tuvalet|toilet/.test(l)) return 88;
  if (/kiler|çamaşır|camasir|depo|pantry|laundry/.test(l)) return 94;
  if (/asansör|asansor|merdiven|koridor/.test(l)) return 96;
  // Fallback: larger rooms appear earlier
  return 55 + clamp(30 - area, 0, 30) * 0.2;
}

/**
 * Generates a calm, human, domain-authentic 1-line architectural caption for
 * any room without gimmicky hype or technical jargon.
 */
export function buildRoomCinemaCaption(room: CatalogRoom): string {
  const l = room.label.toLocaleLowerCase("tr-TR").trim();
  if (/salon|living/.test(l)) {
    return room.area >= 22
      ? "Ferah oturma düzeni ve geniş gün ışığı aksı"
      : "Dengeli yaşam alanı ve oturma düzeni";
  }
  if (/mutfak|kitchen/.test(l)) {
    return "Çalışma üçgeni, tezgâh yerleşimi ve yemek bölümü";
  }
  if (/antre|giriş|giris/.test(l)) {
    return "Karşılama alanı ve odalara dağılım aksı";
  }
  if (/hol|koridor|lobi/.test(l)) {
    return "Ortak kat dolaşımı ve daire girişleri";
  }
  if (/balkon|teras|balcony|terrace/.test(l)) {
    return "Açık hava kullanımı ve cephe bağlantısı";
  }
  if (/oturma/.test(l)) {
    return "Günlük dinlenme ve çok amaçlı yaşam odası";
  }
  if (/yatak|bedroom/.test(l)) {
    return "Sakin dinlenme alanı ve depolama yerleşimi";
  }
  if (/genç|genc|çocuk|cocuk|çalışma|calisma/.test(l)) {
    return "Çalışma, dinlenme ve kişisel yaşam bölümü";
  }
  if (/banyo|duş|dus|bath/.test(l)) {
    return "Islak hacim yerleşimi ve vitrifiye detayı";
  }
  if (/lavabo|wc|tuvalet/.test(l)) {
    return "Kompakt servis hacmi ve armatür yerleşimi";
  }
  if (/kiler|çamaşır|camasir|depo/.test(l)) {
    return "Yardımcı depolama ve cihaz yerleşim alanı";
  }
  return "İç mekân yerleşimi ve hacim görünümü";
}

function getStopBaseDwell(room: CatalogRoom): number {
  const l = room.label.toLocaleLowerCase("tr-TR");
  if (/salon|living/.test(l)) return 6.8;
  if (/mutfak|kitchen|oturma|yatak/.test(l)) return 5.8;
  if (/antre|balkon|teras|genç|genc|çalışma|calisma/.test(l)) return 5.2;
  if (room.area < 5.5) return 4.2;
  return 4.9;
}

function getStopBasePitch(room: CatalogRoom): number {
  const l = room.label.toLocaleLowerCase("tr-TR");
  if (room.unit === 0) return -0.05;
  if (l === "wc") return -0.62;
  if (/kiler/.test(l)) return -0.14;
  if (room.area < 7) return -0.26;
  return -0.11;
}

/**
 * Builds a complete ordered cinematic presentation route for any TourProject.
 * - scope="unit": showcases all rooms of `activeUnit` in natural architectural order.
 * - scope="floor": showcases `activeUnit` first, then each remaining unit's primary rooms
 *   (or all rooms if total <= 18) so a full-floor tour stays concise and watchable.
 */
export function buildPresentationRoute(params: {
  rooms: readonly CatalogRoom[];
  activeUnit: number;
  unitLabels?: Record<string, string>;
  scope: DollhouseScope;
}): CinemaStop[] {
  const { rooms, activeUnit, unitLabels, scope } = params;
  if (rooms.length === 0) return [];

  let chosenRooms: CatalogRoom[];

  if (scope === "unit") {
    const unitRooms = rooms.filter((r) => r.unit === activeUnit);
    const pool = unitRooms.length > 0 ? unitRooms : [...rooms];
    chosenRooms = [...pool].sort((a, b) => {
      const pa = getRoomStoryPriority(a.label, a.area);
      const pb = getRoomStoryPriority(b.label, b.area);
      if (pa !== pb) return pa - pb;
      return b.area - a.area || a.id - b.id;
    });
  } else {
    // Full-floor showcase: active unit's main highlights first, then other units in order
    const distinctUnits = Array.from(new Set(rooms.map((r) => r.unit)));
    const orderedUnits = [
      ...distinctUnits.filter((u) => u === activeUnit),
      ...distinctUnits
        .filter((u) => u !== activeUnit && u !== 0)
        .sort((a, b) => a - b),
      ...distinctUnits.filter((u) => u !== activeUnit && u === 0),
    ];

    if (rooms.length <= 16) {
      chosenRooms = orderedUnits.flatMap((u) =>
        rooms
          .filter((r) => r.unit === u)
          .sort(
            (a, b) =>
              getRoomStoryPriority(a.label, a.area) -
                getRoomStoryPriority(b.label, b.area) || b.area - a.area,
          ),
      );
    } else {
      // For large multi-apartment floors (e.g. 77 rooms), curate 2–3 hero rooms per unit
      // (Salon, Mutfak, Yatak Odası / Antre) so the full-floor film stays an engaging ~90s reel
      chosenRooms = [];
      for (const u of orderedUnits) {
        const uRooms = rooms
          .filter((r) => r.unit === u)
          .sort(
            (a, b) =>
              getRoomStoryPriority(a.label, a.area) -
                getRoomStoryPriority(b.label, b.area) || b.area - a.area,
          );
        if (u === 0) {
          if (uRooms[0]) chosenRooms.push(uRooms[0]);
          continue;
        }
        const heroes = uRooms.filter((r) =>
          /salon|mutfak|yatak|oturma|living|kitchen|bedroom/i.test(r.label),
        );
        const picks = (heroes.length >= 2 ? heroes : uRooms).slice(0, 3);
        chosenRooms.push(...picks);
      }
    }
  }

  return chosenRooms.map((room, index) => {
    const unitLabel = formatTourUnitName(room.unit, unitLabels);
    const areaText = `${room.area.toLocaleString("tr-TR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} m²`;
    const isTight = room.area < 7;
    const basePitch = getStopBasePitch(room);

    return {
      index,
      room,
      unitLabel,
      title: room.label,
      subtitle: `${unitLabel} · ${areaText}`,
      caption: buildRoomCinemaCaption(room),
      dwellSeconds: getStopBaseDwell(room),
      panHalfRad: isTight ? 0.16 : 0.3,
      dollyMeters: isTight ? 0.12 : 0.32,
      pitchStart: clamp(basePitch - 0.04, -0.85, 0.25),
      pitchEnd: clamp(basePitch + 0.03, -0.85, 0.25),
    };
  });
}

/**
 * Evaluates the smooth cinematic camera pose at `elapsedSeconds` inside a stop.
 * Uses calm S-curve pan + subtle forward/lateral breathing glide so the camera
 * never jerks and stays comfortably within the room's safe interior space.
 */
export function evaluateCinematicStopPose(params: {
  stop: CinemaStop;
  elapsedSeconds: number;
  speed: CinemaSpeed;
  eyeHeight?: number;
  reducedMotion?: boolean;
}): CinemaPoseSample {
  const {
    stop,
    elapsedSeconds,
    speed,
    eyeHeight = 1.54,
    reducedMotion = false,
  } = params;
  const duration = Math.max(1.5, stop.dwellSeconds / speed);
  const progress = clamp(elapsedSeconds / duration, 0, 1);

  // Brief soft transition veil during the first 10% and last 10% of each stop
  const fadeIn = 1 - smootherstep(0, 0.11, progress);
  const fadeOut = smootherstep(0.89, 1, progress);
  const veilAlpha = clamp(Math.max(fadeIn, fadeOut), 0, 1);

  const eased = smootherstep(0, 1, progress);
  const motionScale = reducedMotion ? 0.15 : 1;

  // Sweep gently from -panHalf to +panHalf around the room's architectural hero yaw
  const yawOffset = (eased * 2 - 1) * stop.panHalfRad * motionScale;
  const yaw = stop.room.yaw + yawOffset;
  const pitch =
    stop.pitchStart + (stop.pitchEnd - stop.pitchStart) * eased * motionScale;

  // Subtle lateral/forward breathing glide centered on room start point
  const dolly = (eased - 0.5) * stop.dollyMeters * motionScale;
  const dirX = Math.sin(stop.room.yaw);
  const dirY = Math.cos(stop.room.yaw);
  const x = stop.room.x + dirX * dolly;
  const y = stop.room.y + dirY * dolly;
  const z = (stop.room.eye ?? eyeHeight) + Math.sin(progress * Math.PI) * 0.02 * motionScale;

  return { x, y, z, yaw, pitch, progress, veilAlpha };
}

/**
 * Computes total route duration in seconds for progress display.
 */
export function computeRouteTotalDuration(
  stops: readonly CinemaStop[],
  speed: CinemaSpeed,
): number {
  return stops.reduce((sum, s) => sum + Math.max(1.5, s.dwellSeconds / speed), 0);
}

/**
 * Computes architectural bounding box for a set of rooms (with generous room
 * radius padding derived from each room's area so the entire unit/floor fits
 * comfortably in frame).
 */
export function computeDollhouseBounds(
  rooms: readonly CatalogRoom[],
  defaultHeight = 2.9,
): Bounds3D {
  if (rooms.length === 0) {
    return {
      minX: -5,
      maxX: 5,
      minY: -5,
      maxY: 5,
      minZ: 0,
      maxZ: defaultHeight,
      centerX: 0,
      centerY: 0,
      centerZ: defaultHeight * 0.4,
      spanX: 10,
      spanY: 10,
      spanZ: defaultHeight,
      radius: 7.2,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const r of rooms) {
    const pad = clamp(Math.sqrt(Math.max(4, r.area)) * 0.52, 1.4, 3.6);
    if (r.x - pad < minX) minX = r.x - pad;
    if (r.x + pad > maxX) maxX = r.x + pad;
    if (r.y - pad < minY) minY = r.y - pad;
    if (r.y + pad > maxY) maxY = r.y + pad;
  }

  const spanX = Math.max(4, maxX - minX);
  const spanY = Math.max(4, maxY - minY);
  const spanZ = Math.max(2.4, defaultHeight);
  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const centerZ = Math.min(1.1, spanZ * 0.36);
  const radius = Math.hypot(spanX * 0.5, spanY * 0.5);

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ: 0,
    maxZ: spanZ,
    centerX,
    centerY,
    centerZ,
    spanX,
    spanY,
    spanZ,
    radius,
  };
}

/**
 * Returns a clean, beginner-friendly Dollhouse orbit preset fitted to the
 * active bounding box and viewport aspect ratio so the model fills ~68% of the screen.
 */
export function getDollhouseViewPreset(
  bounds: Bounds3D,
  preset: DollhousePreset,
  aspect = 16 / 9,
  fovDeg = 46,
): DollhouseOrbitState {
  const safeAspect = clamp(aspect, 0.45, 2.6);
  const halfFovRad = ((fovDeg * 0.5) * Math.PI) / 180;
  const fitRadius =
    safeAspect < 1 ? bounds.radius / Math.max(0.52, safeAspect) : bounds.radius;
  const baseDist = (fitRadius / Math.tan(halfFovRad)) * 1.18;

  if (preset === "top") {
    return {
      targetX: bounds.centerX,
      targetY: bounds.centerY,
      targetZ: bounds.centerZ * 0.4,
      azimuth: 0,
      polar: 0.1,
      distance: clamp(baseDist * 1.12, 6.5, 68),
    };
  }
  if (preset === "showcase") {
    return {
      targetX: bounds.centerX,
      targetY: bounds.centerY,
      targetZ: bounds.centerZ,
      azimuth: 0.62,
      polar: 1.06,
      distance: clamp(baseDist * 0.94, 5.5, 60),
    };
  }
  // Classic 3B Maket (Isometric architectural cutaway angle)
  return {
    targetX: bounds.centerX,
    targetY: bounds.centerY,
    targetZ: bounds.centerZ,
    azimuth: -0.68,
    polar: 0.78,
    distance: clamp(baseDist * 1.02, 6, 64),
  };
}

/**
 * Converts a DollhouseOrbitState into a 3D camera position in either:
 * - upAxis="z" (Mustafa Selvi CAD coordinates: X east, Y north, Z up)
 * - upAxis="y" (glTF standard: X right, Y up, Z depth)
 */
export function computeDollhouseCameraPosition(
  orbit: DollhouseOrbitState,
  upAxis: "y" | "z",
): [number, number, number] {
  const polar = clamp(orbit.polar, DOLLHOUSE_MIN_POLAR, DOLLHOUSE_MAX_POLAR);
  const sinP = Math.sin(polar);
  const cosP = Math.cos(polar);
  const sinA = Math.sin(orbit.azimuth);
  const cosA = Math.cos(orbit.azimuth);

  if (upAxis === "z") {
    return [
      orbit.targetX + orbit.distance * sinP * sinA,
      orbit.targetY - orbit.distance * sinP * cosA,
      orbit.targetZ + orbit.distance * cosP,
    ];
  }

  return [
    orbit.targetX + orbit.distance * sinP * sinA,
    orbit.targetZ + orbit.distance * cosP,
    orbit.targetY + orbit.distance * sinP * cosA,
  ];
}

/**
 * Builds clean unit-level pins for "Tüm Kat" (full floor) dollhouse mode so
 * users see 6–7 clear clickable unit markers instead of 70+ overlapping room tags.
 */
export function buildDollhouseUnitPins(
  rooms: readonly CatalogRoom[],
  unitLabels?: Record<string, string>,
): UnitSummaryPin[] {
  const byUnit = new Map<number, CatalogRoom[]>();
  for (const r of rooms) {
    const list = byUnit.get(r.unit);
    if (list) list.push(r);
    else byUnit.set(r.unit, [r]);
  }

  const pins: UnitSummaryPin[] = [];
  for (const [unit, list] of byUnit.entries()) {
    if (list.length === 0) continue;
    let sumX = 0;
    let sumY = 0;
    let sumW = 0;
    let totalArea = 0;
    for (const r of list) {
      const w = Math.max(1, r.area);
      sumX += r.x * w;
      sumY += r.y * w;
      sumW += w;
      totalArea += r.area;
    }
    const primaryRoom =
      [...list].sort(
        (a, b) =>
          getRoomStoryPriority(a.label, a.area) -
            getRoomStoryPriority(b.label, b.area) || b.area - a.area,
      )[0] ?? list[0];

    pins.push({
      unit,
      label: formatTourUnitName(unit, unitLabels, "full"),
      shortLabel: formatTourUnitName(unit, unitLabels, "short"),
      roomCount: list.length,
      totalArea: Math.round(totalArea * 10) / 10,
      x: sumX / sumW,
      y: sumY / sumW,
      z: 1.4,
      primaryRoom,
    });
  }

  return pins.sort((a, b) => a.unit - b.unit);
}

/**
 * Finds the nearest room to a 3D world floor click point (x, y) inside the
 * active room list, enforcing a reasonable max click radius so clicks in the
 * outer void don't accidentally jump to an unrelated room.
 */
export function pickDollhouseRoomAtPoint(
  rooms: readonly CatalogRoom[],
  x: number,
  y: number,
  maxDistanceMeters = 4.2,
): CatalogRoom | null {
  let best: CatalogRoom | null = null;
  let bestDist = maxDistanceMeters;
  for (const r of rooms) {
    const d = Math.hypot(r.x - x, r.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}

/**
 * Formats seconds as clean M:SS (e.g. "0:48").
 */
export function formatCinemaTime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
