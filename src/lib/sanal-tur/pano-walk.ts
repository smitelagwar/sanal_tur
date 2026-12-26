/**
 * Pure architectural mathematics for 360° Panoramic Room Walkthrough (360° Gez),
 * real physical doorway portal discovery (nav-grid, explicit pano links, or
 * proximity fallback), viewport projection with anti-overlap, architectural
 * Render-Look presets, Mini Kat Planı normalization, and 3B Maket studio
 * room-focus framing.
 *
 * Zero DOM / Three.js dependencies so every rule is deterministically verified
 * via `node:test`.
 */

import type { CatalogRoom } from "./catalog";
import type { TourPackGalleryItem, TourPackPanoLink } from "./tour-pack";
import {
  clamp,
  getRoomStoryPriority,
  type DollhouseOrbitState,
} from "./dollhouse-cinema";

export type RenderLookPreset = "render" | "daylight" | "golden" | "original";

export type RenderLookConfig = {
  id: RenderLookPreset;
  label: string;
  shortLabel: string;
  description: string;
  /** Non-invasive photographic color grade applied to the 3D canvas */
  canvasFilter: string;
  /** Subtle architectural optical vignette alpha (0..0.4) */
  vignetteOpacity: number;
  /** Optional warm photographic tone wash (CSS gradient / color) */
  toneOverlay: string;
  /** Three.js toneMappingExposure multiplier for GLB / Pano drivers */
  glbExposureMult: number;
  /** Subtle sun color hex for GLB driver */
  glbSunHex: number;
};

export const RENDER_LOOK_ORDER: readonly RenderLookPreset[] = [
  "render",
  "daylight",
  "golden",
  "original",
] as const;

export const RENDER_LOOK_PRESETS: Record<RenderLookPreset, RenderLookConfig> = {
  render: {
    id: "render",
    label: "Mimari Render",
    shortLabel: "Render",
    description: "V-Ray / Corona tonu: sıcak beyaz dengesi, derin kontrast ve yumuşak gölge geçişi",
    canvasFilter: "contrast(1.09) saturate(1.07) brightness(1.04) sepia(0.05)",
    vignetteOpacity: 0.24,
    toneOverlay:
      "radial-gradient(ellipse at 50% 38%, rgba(255, 244, 226, 0.06) 0%, rgba(28, 22, 16, 0.14) 100%)",
    glbExposureMult: 1.12,
    glbSunHex: 0xfff3df,
  },
  daylight: {
    id: "daylight",
    label: "Doğal Gün Işığı",
    shortLabel: "Gün Işığı",
    description: "Nötr stüdyo beyazı, berrak iç mekân detayı ve doğal malzeme renkleri",
    canvasFilter: "contrast(1.06) saturate(1.03) brightness(1.07)",
    vignetteOpacity: 0.14,
    toneOverlay:
      "radial-gradient(ellipse at 50% 42%, rgba(244, 249, 255, 0.05) 0%, rgba(16, 20, 26, 0.08) 100%)",
    glbExposureMult: 1.18,
    glbSunHex: 0xfffbf4,
  },
  golden: {
    id: "golden",
    label: "Altın Saat",
    shortLabel: "Altın Saat",
    description: "Sıcak ikindi güneşinin ahşap ve taş yüzeyleri öne çıkaran dergi çekimi tonu",
    canvasFilter: "contrast(1.12) saturate(1.14) brightness(1.02) sepia(0.11)",
    vignetteOpacity: 0.3,
    toneOverlay:
      "radial-gradient(ellipse at 48% 35%, rgba(255, 214, 152, 0.09) 0%, rgba(36, 22, 12, 0.2) 100%)",
    glbExposureMult: 1.08,
    glbSunHex: 0xffd7a3,
  },
  original: {
    id: "original",
    label: "Orijinal Sahne",
    shortLabel: "Orijinal",
    description: "Ham 3B motor görüntüsü — filtre ve renk derecelendirmesi olmadan",
    canvasFilter: "none",
    vignetteOpacity: 0,
    toneOverlay: "none",
    glbExposureMult: 1.0,
    glbSunHex: 0xfff4e0,
  },
};

export function nextRenderLookPreset(
  current: RenderLookPreset,
): RenderLookPreset {
  const idx = RENDER_LOOK_ORDER.indexOf(current);
  if (idx < 0) return "render";
  return RENDER_LOOK_ORDER[(idx + 1) % RENDER_LOOK_ORDER.length];
}

export type NavGridLike = {
  width: number;
  height: number;
  scale: number;
  grid: Uint8Array;
};

export type DoorwayPortal = {
  toRoom: CatalogRoom;
  /** World X coordinate (meters, CAD X east) */
  x: number;
  /** World Y coordinate (meters, CAD Y north) */
  y: number;
  /** World Z elevation (meters, doorway eye-chest height ~1.28..1.42m) */
  z: number;
  /** Horizontal bearing from current room to portal (radians, 0 = +Y, PI/2 = +X) */
  yawRad: number;
  /** Distance from current room center to portal (meters) */
  distanceMeters: number;
  source: "explicit" | "nav-grid" | "nearest";
  label: string;
};

/**
 * Extracts real connected-room doorway portals from:
 * 1. Explicit `TourPackPanoLink[]` (when the TourPack defines hand-tuned 360° links),
 * 2. Real physical room-to-room border cells in `map.bin` (`navGrid`), finding exact
 *    doorway openings between rooms in the same unit (and unit <-> entrance hallway),
 * 3. Geometric nearest-neighbor fallback for `.glb` scenes without a floor grid.
 */
export function computeRoomDoorwayPortals(params: {
  rooms: readonly CatalogRoom[];
  currentRoom: CatalogRoom;
  navGrid?: NavGridLike | null;
  explicitLinks?: readonly TourPackPanoLink[] | null;
  maxPortals?: number;
}): DoorwayPortal[] {
  const { rooms, currentRoom, navGrid, explicitLinks, maxPortals = 6 } = params;
  if (rooms.length <= 1) return [];

  const roomById = new Map<number, CatalogRoom>();
  for (const r of rooms) roomById.set(r.id, r);

  // 1. Explicit TourPack 360° links
  if (explicitLinks && explicitLinks.length > 0) {
    const portals: DoorwayPortal[] = [];
    for (const link of explicitLinks) {
      const target = roomById.get(link.toRoomId);
      if (!target || target.id === currentRoom.id) continue;
      const yawRad = (link.yawDeg * Math.PI) / 180;
      const pitchRad = ((link.pitchDeg ?? -4) * Math.PI) / 180;
      const radius = 3.2;
      const horiz = Math.cos(pitchRad) * radius;
      portals.push({
        toRoom: target,
        x: currentRoom.x + Math.sin(yawRad) * horiz,
        y: currentRoom.y + Math.cos(yawRad) * horiz,
        z: (currentRoom.eye ?? 1.54) + Math.sin(pitchRad) * radius,
        yawRad,
        distanceMeters: radius,
        source: "explicit",
        label: link.label ?? target.label,
      });
    }
    if (portals.length > 0) return portals.slice(0, maxPortals);
  }

  // 2. Physical doorway openings from map.bin navigation grid
  if (navGrid && navGrid.grid.length >= navGrid.width * navGrid.height) {
    const { width, height, scale, grid } = navGrid;
    const curId = currentRoom.id;
    const isCurrentEntrance = /antre|giriş|giris|hol/i.test(currentRoom.label);

    type BorderAcc = {
      sumX: number;
      sumY: number;
      count: number;
    };
    const borders = new Map<number, BorderAcc>();

    const recordBorder = (otherId: number, col: number, row: number) => {
      if (otherId <= 0 || otherId === curId) return;
      const target = roomById.get(otherId);
      if (!target) return;
      // Keep transitions inside the same unit (plus hallway <-> entrance doorway)
      const sameUnit = target.unit === currentRoom.unit;
      const unitEntranceLink =
        (currentRoom.unit === 0 && /antre|giriş|giris/i.test(target.label)) ||
        (target.unit === 0 && isCurrentEntrance);
      if (!sameUnit && !unitEntranceLink) return;

      let acc = borders.get(otherId);
      if (!acc) {
        acc = { sumX: 0, sumY: 0, count: 0 };
        borders.set(otherId, acc);
      }
      acc.sumX += col;
      acc.sumY += row;
      acc.count += 1;
    };

    // Scan orthogonal adjacencies (stride 1 for exact doorway detection)
    for (let row = 0; row < height; row++) {
      const rowOff = row * width;
      for (let col = 0; col < width; col++) {
        const rid = grid[rowOff + col] & 127;
        if (rid !== curId) continue;

        if (col + 1 < width) {
          const right = grid[rowOff + col + 1] & 127;
          if (right !== curId && right > 0) {
            recordBorder(right, col + 0.5, row);
          }
        }
        if (col > 0) {
          const left = grid[rowOff + col - 1] & 127;
          if (left !== curId && left > 0) {
            recordBorder(left, col - 0.5, row);
          }
        }
        if (row + 1 < height) {
          const down = grid[rowOff + width + col] & 127;
          if (down !== curId && down > 0) {
            recordBorder(down, col, row + 0.5);
          }
        }
        if (row > 0) {
          const up = grid[rowOff - width + col] & 127;
          if (up !== curId && up > 0) {
            recordBorder(up, col, row - 0.5);
          }
        }
      }
    }

    const detected: Array<DoorwayPortal & { borderCells: number }> = [];
    for (const [otherId, acc] of borders.entries()) {
      // Ignore 1-2 cell diagonal leakage
      if (acc.count < 4) continue;
      const target = roomById.get(otherId);
      if (!target) continue;
      const rawX = (acc.sumX / acc.count + 0.5) / scale;
      const rawY = (acc.sumY / acc.count + 0.5) / scale;

      // Nudge slightly from doorway plane toward the room center so the floating
      // badge is cleanly visible inside the doorway arch rather than buried in trim
      const dx = rawX - currentRoom.x;
      const dy = rawY - currentRoom.y;
      const dist = Math.hypot(dx, dy);
      const safeDist = Math.max(0.75, dist);
      const pull = dist > 1.1 ? 0.92 : 1.0;
      const px = currentRoom.x + dx * pull;
      const py = currentRoom.y + dy * pull;
      const yawRad = Math.atan2(dx, dy);

      detected.push({
        toRoom: target,
        x: px,
        y: py,
        z: clamp((currentRoom.eye ?? 1.54) - 0.22, 1.15, 1.48),
        yawRad,
        distanceMeters: safeDist,
        source: "nav-grid",
        label: target.label,
        borderCells: acc.count,
      });
    }

    if (detected.length > 0) {
      detected.sort((a, b) => {
        // Same-unit rooms first, then wider doorways & nearer portals
        const sameA = a.toRoom.unit === currentRoom.unit ? 0 : 1;
        const sameB = b.toRoom.unit === currentRoom.unit ? 0 : 1;
        if (sameA !== sameB) return sameA - sameB;
        return b.borderCells - a.borderCells || a.distanceMeters - b.distanceMeters;
      });
      return detected.slice(0, maxPortals).map((p) => ({
        toRoom: p.toRoom,
        x: p.x,
        y: p.y,
        z: p.z,
        yawRad: p.yawRad,
        distanceMeters: p.distanceMeters,
        source: p.source,
        label: p.label,
      }));
    }
  }

  // 3. Geometric nearest-neighbor fallback (GLB scenes & isolated rooms)
  const sameUnit = rooms.filter(
    (r) => r.id !== currentRoom.id && r.unit === currentRoom.unit,
  );
  const candidates = (sameUnit.length > 0 ? sameUnit : rooms.filter((r) => r.id !== currentRoom.id))
    .map((r) => {
      const dx = r.x - currentRoom.x;
      const dy = r.y - currentRoom.y;
      return {
        room: r,
        dx,
        dy,
        dist: Math.hypot(dx, dy),
        yawRad: Math.atan2(dx, dy),
      };
    })
    .filter((c) => c.dist > 0.35)
    .sort((a, b) => a.dist - b.dist);

  const picked: DoorwayPortal[] = [];
  for (const c of candidates) {
    if (picked.length >= Math.min(maxPortals, 4)) break;
    // Avoid stacking two portals in almost the same direction (< 22 deg apart)
    const crowded = picked.some((p) => {
      const diff = Math.abs(Math.atan2(Math.sin(p.yawRad - c.yawRad), Math.cos(p.yawRad - c.yawRad)));
      return diff < 0.38;
    });
    if (crowded) continue;

    const placeDist = clamp(c.dist * 0.52, 1.6, 3.2);
    const inv = 1 / Math.max(0.001, c.dist);
    picked.push({
      toRoom: c.room,
      x: currentRoom.x + c.dx * inv * placeDist,
      y: currentRoom.y + c.dy * inv * placeDist,
      z: clamp((currentRoom.eye ?? 1.54) - 0.22, 1.18, 1.46),
      yawRad: c.yawRad,
      distanceMeters: c.dist,
      source: "nearest",
      label: c.room.label,
    });
  }

  return picked;
}

export type ProjectedPortal = {
  portal: DoorwayPortal;
  /** Screen X in pixels */
  leftPx: number;
  /** Screen Y in pixels */
  topPx: number;
  /** Forward depth along camera view axis (meters) */
  depth: number;
  /** Visual scale hint (0.85..1.08) based on proximity */
  scale: number;
  /** Direction arrow character matching horizontal offset */
  arrow: "↗" | "↖" | "↑";
};

/**
 * Projects 3D doorway portals onto the 2D viewport matching the camera's
 * `(camX, camY, camZ, yaw, pitch, fovDeg)` orientation and gently separates
 * any badges that would overlap in screen space.
 */
export function projectPortalsToViewport(params: {
  portals: readonly DoorwayPortal[];
  camX: number;
  camY: number;
  camZ: number;
  /** Camera horizontal yaw in radians (0 = +Y north, +PI/2 = +X east) */
  yaw: number;
  /** Camera vertical pitch in radians (0 = level, positive = up) */
  pitch: number;
  fovDeg: number;
  width: number;
  height: number;
}): ProjectedPortal[] {
  const { portals, camX, camY, camZ, yaw, pitch, fovDeg, width, height } = params;
  if (portals.length === 0 || width <= 0 || height <= 0) return [];

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);

  // Camera basis in Z-up world (X east, Y north, Z up)
  const fx = sy * cp;
  const fy = cy * cp;
  const fz = sp;

  const rx = cy;
  const ry = -sy;
  const rz = 0;

  // up = right x forward (or perpendicular in vertical plane)
  const ux = -sy * sp;
  const uy = -cy * sp;
  const uz = cp;

  const tanHalfV = Math.tan(((clamp(fovDeg, 25, 115) * 0.5) * Math.PI) / 180);
  const aspect = width / Math.max(1, height);
  const tanHalfH = tanHalfV * aspect;

  const padX = Math.min(84, width * 0.14);
  const padTop = Math.min(92, height * 0.16);
  const padBottom = Math.min(126, height * 0.22);

  const visible: ProjectedPortal[] = [];

  for (const portal of portals) {
    const vx = portal.x - camX;
    const vy = portal.y - camY;
    const vz = portal.z - camZ;

    const depth = vx * fx + vy * fy + vz * fz;
    if (depth <= 0.35) continue;

    const rightCoord = vx * rx + vy * ry + vz * rz;
    const upCoord = vx * ux + vy * uy + vz * uz;

    const ndcX = rightCoord / (depth * tanHalfH);
    const ndcY = upCoord / (depth * tanHalfV);

    if (Math.abs(ndcX) > 0.96 || Math.abs(ndcY) > 0.92) continue;

    const leftPx = clamp((ndcX * 0.5 + 0.5) * width, padX, width - padX);
    const topPx = clamp((0.5 - ndcY * 0.5) * height, padTop, height - padBottom);
    const scale = clamp(1.08 - depth * 0.035, 0.86, 1.06);
    const arrow: "↗" | "↖" | "↑" =
      ndcX < -0.22 ? "↖" : ndcX > 0.22 ? "↗" : "↑";

    visible.push({
      portal,
      leftPx,
      topPx,
      depth,
      scale,
      arrow,
    });
  }

  // Sort nearest first and de-overlap any tightly clustered doorway pills
  visible.sort((a, b) => a.depth - b.depth);
  const minDx = 118;
  const minDy = 46;
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const a = visible[i];
      const b = visible[j];
      const dx = b.leftPx - a.leftPx;
      const dy = b.topPx - a.topPx;
      if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
        const pushY = dy >= 0 ? minDy - dy : -(minDy + dy);
        b.topPx = clamp(b.topPx + pushY, padTop, height - padBottom);
      }
    }
  }

  return visible;
}

export type MiniPlanRoomNode = {
  room: CatalogRoom;
  /** Normalized 0..100 X coordinate inside Mini Kat Planı SVG */
  nx: number;
  /** Normalized 0..100 Y coordinate inside Mini Kat Planı SVG (top-down) */
  ny: number;
  /** Approximate visual footprint radius (SVG units) proportional to room area */
  radius: number;
};

export type MiniPlanData = {
  nodes: MiniPlanRoomNode[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Converts any world (x, y) into Mini Kat Planı SVG (nx, ny) in 0..100 */
  toSvg: (x: number, y: number) => { nx: number; ny: number };
};

/**
 * Builds an aspect-preserving normalized 100×100 Mini Kat Planı layout for
 * any unit's rooms across all TourPack drivers.
 */
export function buildMiniPlanData(
  rooms: readonly CatalogRoom[],
  activeUnit: number,
): MiniPlanData {
  const unitRooms = rooms.filter((r) => r.unit === activeUnit);
  const pool = unitRooms.length > 0 ? unitRooms : [...rooms];

  if (pool.length === 0) {
    return {
      nodes: [],
      minX: 0,
      maxX: 1,
      minY: 0,
      maxY: 1,
      toSvg: () => ({ nx: 50, ny: 50 }),
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of pool) {
    if (r.x < minX) minX = r.x;
    if (r.x > maxX) maxX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.y > maxY) maxY = r.y;
  }

  const spanX = Math.max(2.5, maxX - minX);
  const spanY = Math.max(2.5, maxY - minY);
  const maxSpan = Math.max(spanX, spanY);
  const usable = 72; // 14..86 margin inside 100x100
  const offsetX = 14 + ((maxSpan - spanX) * 0.5 * usable) / maxSpan;
  const offsetY = 14 + ((maxSpan - spanY) * 0.5 * usable) / maxSpan;

  const toSvg = (x: number, y: number) => ({
    nx: clamp(offsetX + ((x - minX) / maxSpan) * usable, 8, 92),
    ny: clamp(100 - (offsetY + ((y - minY) / maxSpan) * usable), 8, 92),
  });

  const nodes: MiniPlanRoomNode[] = pool.map((room) => {
    const { nx, ny } = toSvg(room.x, room.y);
    const radius = clamp(Math.sqrt(Math.max(2, room.area)) * 2.1, 4.8, 12.5);
    return { room, nx, ny, radius };
  });

  return { nodes, minX, maxX, minY, maxY, toSvg };
}

/**
 * Orders a unit's rooms cleanly for the bottom quick-room pill strip
 * (Antre -> Salon -> Mutfak -> Balkon -> Oturma -> Yatak -> Banyo -> WC).
 */
export function orderUnitRoomsForStrip(
  rooms: readonly CatalogRoom[],
  activeUnit: number,
): CatalogRoom[] {
  const unitRooms = rooms.filter((r) => r.unit === activeUnit);
  const pool = unitRooms.length > 0 ? unitRooms : [...rooms];
  return [...pool].sort((a, b) => {
    const pa = getRoomStoryPriority(a.label, a.area);
    const pb = getRoomStoryPriority(b.label, b.area);
    if (pa !== pb) return pa - pb;
    return b.area - a.area || a.id - b.id;
  });
}

/**
 * Finds the best matching gallery architectural render photo for a given room
 * (matching unit + room label, preferring current lighting mode if available).
 */
export function findRoomRenderPhoto(params: {
  gallery: readonly TourPackGalleryItem[];
  room: CatalogRoom;
  night?: boolean;
}): TourPackGalleryItem | null {
  const { gallery, room, night = false } = params;
  if (gallery.length === 0) return null;

  const targetLabel = room.label.toLocaleLowerCase("tr-TR").trim();
  const desiredLight = night ? "night" : "day";

  const scored = gallery
    .map((item) => {
      let score = 0;
      if (item.unit === room.unit) score += 3;
      const itemLabel = (item.roomLabel ?? item.title).toLocaleLowerCase("tr-TR");
      if (itemLabel === targetLabel) score += 8;
      else if (itemLabel.includes(targetLabel) || targetLabel.includes(itemLabel)) {
        score += 5;
      } else {
        // Keyword category match (e.g. "salon", "mutfak", "yatak", "banyo")
        const tokens = targetLabel.split(/\s+/).filter((t) => t.length >= 3);
        for (const t of tokens) {
          if (itemLabel.includes(t)) score += 3;
        }
      }
      if (item.lighting === desiredLight) score += 2;
      return { item, score };
    })
    .filter((entry) => entry.score >= 5)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.item ?? null;
}

/**
 * Formats any azimuth radian value into a crisp 3-digit architectural heading
 * string (e.g. `022°`, `180°`, `359°`).
 */
export function formatAzimuthDegrees(azimuthRad: number): string {
  if (!Number.isFinite(azimuthRad)) return "000°";
  const raw = Math.round(((azimuthRad * 180) / Math.PI) % 360);
  const norm = ((raw % 360) + 360) % 360;
  return `${String(norm).padStart(3, "0")}°`;
}

/**
 * Computes a studio cutaway focus orbit tightly centered on a single room
 * when the user clicks a room chip along the bottom of 3B Maket.
 */
export function computeSingleRoomFocusOrbit(
  room: CatalogRoom,
  aspect = 16 / 9,
  fovDeg = 46,
  currentAzimuth = -0.62,
): DollhouseOrbitState {
  const safeAspect = clamp(aspect, 0.45, 2.6);
  const halfFovRad = ((fovDeg * 0.5) * Math.PI) / 180;
  const approxRoomRadius = clamp(Math.sqrt(Math.max(4, room.area)) * 0.78, 2.2, 5.4);
  const fitRadius =
    safeAspect < 1 ? approxRoomRadius / Math.max(0.55, safeAspect) : approxRoomRadius;
  const distance = clamp((fitRadius / Math.tan(halfFovRad)) * 1.15, 4.6, 15.5);

  return {
    targetX: room.x,
    targetY: room.y,
    targetZ: 1.05,
    azimuth: Number.isFinite(currentAzimuth) ? currentAzimuth : -0.62,
    polar: 0.72,
    distance,
  };
}
