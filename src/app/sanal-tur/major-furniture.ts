"use client";

import * as T from "three/src/Three.js";
import { items, radians, sourceId, type Piece } from "./layout-data";
import mountsData from "./mounts.json";
import type { Tour } from "./tour";
import type { MeshBufferData } from "@/lib/sanal-tur/sofa-geometry";
import {
  buildBathroomVanityBundle,
  buildDishwasherBundle,
  buildDiningTableBundle,
  buildFridgeBundle,
  buildKitchenCounterOverlayBundle,
  buildNightstandBundle,
  buildOledTvBundle,
  buildSculptedBedBundle,
  buildSculptedCurtainBundle,
  buildStudyDeskBundle,
  buildTallCabinetOverlayBundle,
  buildTvUnitBundle,
  buildVanityTableBundle,
  buildWardrobeBundle,
  classifyMajorFurnitureLabel,
  isOverlayMajorCategory,
  type CounterLegRect,
  type MajorCategory,
  type MajorGeometryBundle,
} from "@/lib/sanal-tur/major-furniture-geometry";
import type { SharedSceneUniforms } from "./sofa-materials";
import {
  createHeroMaterialSet,
  type HeroMaterialSet,
  type MajorMaterialSlot,
} from "./hero-furniture-materials";

type FacingDir = "+X" | "-X" | "+Y" | "-Y";

type MountsFile = {
  parents: Record<string, string>;
  tops: Record<string, [number, number, number, number, number][]>;
};

const MOUNTS = mountsData as unknown as MountsFile;

function facingToYaw(dir: FacingDir): number {
  switch (dir) {
    case "+Y":
      return 0;
    case "-Y":
      return Math.PI;
    case "+X":
      return -Math.PI / 2;
    case "-X":
      return Math.PI / 2;
  }
}

function polarDegToFacing(deg: number): FacingDir {
  const norm = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (norm === 90) return "+Y";
  if (norm === 180) return "-X";
  if (norm === 270) return "-Y";
  return "+X";
}

function toBufferGeometry(data: MeshBufferData): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(data.positions, 3));
  g.setAttribute("normal", new T.BufferAttribute(data.normals, 3));
  g.setAttribute("uv", new T.BufferAttribute(data.uvs, 2));
  g.setAttribute("ao", new T.BufferAttribute(data.ao, 1));
  g.setIndex(new T.BufferAttribute(data.indices, 1));
  g.computeBoundingSphere();
  return g;
}

type BuiltMajorPart = {
  material: MajorMaterialSlot;
  geometry: T.BufferGeometry;
};

type BuiltMajorTemplate = {
  parts: BuiltMajorPart[];
  materials: HeroMaterialSet;
  baseYaw: number;
  baseMinZ: number;
  localOffsetX: number;
  localOffsetY: number;
  isOverlay: boolean;
  makeGroup: (piece: Piece) => T.Group;
};

type IndexRangeBackup = {
  start: number;
  backup: Uint32Array;
};

type MountedMajorPiece = {
  piece: Piece;
  zone: T.Group;
  zoneMesh: T.Mesh;
  group: T.Group;
  baseYaw: number;
  baseMinZ: number;
  sentinelVertex: number;
  sentinelBaseZ: number;
  indexBackups: IndexRangeBackup[];
  isOverlay: boolean;
  lastKey: string;
};

export type MajorFurnitureEnhancerOptions = {
  onEnhanced?: () => void;
};

export type MajorFurnitureEnhancerHandle = {
  scan: () => void;
  dispose: () => void;
};

// Pre-index all major items, unit centroids, faucets, kitchen tables & beds for deterministic orientation
const ALL_MAJOR_ITEMS = items.filter((it) => classifyMajorFurnitureLabel(it.label) !== null);
const MAJOR_BY_UNIT = new Map<number, Piece[]>();
const ITEM_BY_ID = new Map<string, Piece>();
const UNIT_CENTERS = new Map<number, [number, number]>();
const KITCHEN_ANCHOR_BY_UNIT = new Map<number, [number, number]>();
const BEDS_BY_UNIT = new Map<number, Piece[]>();
const FAUCET_BY_VANITY = new Map<string, Piece>();

{
  const unitAcc = new Map<number, [number, number, number]>();
  for (const it of items) {
    ITEM_BY_ID.set(it.id, it);
    const acc = unitAcc.get(it.unit) ?? [0, 0, 0];
    acc[0] += it.center[0];
    acc[1] += it.center[1];
    acc[2] += 1;
    unitAcc.set(it.unit, acc);

    if (it.label === "Mutfak masası") {
      KITCHEN_ANCHOR_BY_UNIT.set(it.unit, [it.center[0], it.center[1]]);
    } else if (it.label === "Çift kişilik yatak" || it.label === "Tek kişilik yatak") {
      const list = BEDS_BY_UNIT.get(it.unit) ?? [];
      list.push(it);
      BEDS_BY_UNIT.set(it.unit, list);
    }
  }
  for (const [u, [sx, sy, n]] of unitAcc) {
    UNIT_CENTERS.set(u, [sx / Math.max(1, n), sy / Math.max(1, n)]);
  }
  for (const item of ALL_MAJOR_ITEMS) {
    const list = MAJOR_BY_UNIT.get(item.unit) ?? [];
    list.push(item);
    MAJOR_BY_UNIT.set(item.unit, list);
  }
  for (const [childId, parentId] of Object.entries(MOUNTS.parents)) {
    const child = ITEM_BY_ID.get(childId);
    if (child && child.label === "Lavabo bataryası") {
      FAUCET_BY_VANITY.set(parentId, child);
    }
  }
}

function extractSharedUniforms(mesh: T.Mesh): SharedSceneUniforms | null {
  const mat = mesh.material as T.ShaderMaterial | undefined;
  const u = mat?.uniforms;
  if (!u?.dusk || !u?.mirrorPlane || !u?.reflecting || !u?.roomMap || !u?.hasRoom) {
    return null;
  }
  return {
    dusk: u.dusk,
    roomMap: u.roomMap,
    hasRoom: u.hasRoom,
    mirrorPlane: u.mirrorPlane,
    reflecting: u.reflecting,
  };
}

function identifyZoneUnit(group: T.Group, knownUnits: Set<number>, app: Tour): number | null {
  const mesh = group.children[0] as T.Mesh | undefined;
  if (!mesh?.isMesh || !mesh.geometry?.index) return null;
  const pos = mesh.geometry.attributes.position as T.BufferAttribute | undefined;
  if (!pos) return null;
  const idx = mesh.geometry.index.array;

  for (const [unit, unitItems] of MAJOR_BY_UNIT) {
    if (knownUnits.has(unit)) continue;
    let hits = 0;
    let checked = 0;
    for (const probe of unitItems) {
      const range = probe.ranges[0];
      if (!range || range[0] !== 0) continue;
      const end = (range[1] + range[2]) * 3;
      if (idx.length < end) {
        hits = 0;
        break;
      }
      const v = idx[range[1] * 3];
      if (v >= pos.count) {
        hits = 0;
        break;
      }
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const vz = pos.getZ(v);
      if (vz < -10) continue;
      checked++;
      const m = app.editor.position(probe);
      if (
        Math.hypot(vx - probe.center[0], vy - probe.center[1]) < 1.25 ||
        Math.hypot(vx - m[0], vy - m[1]) < 1.25
      ) {
        hits++;
        if (hits >= 3) return unit;
      }
      if (checked >= 8 && hits === 0) break;
    }
    if (checked > 0 && hits >= Math.min(2, checked)) {
      return unit;
    }
  }
  return null;
}

function quant(v: number, step = 0.01): string {
  return (Math.round(v / step) * step).toFixed(3);
}

/**
 * Picks facing along the thin axis (perpendicular to the long wall edge) toward a target point.
 */
function faceThinAxisToward(
  cx: number,
  cy: number,
  spanX: number,
  spanY: number,
  targetX: number,
  targetY: number,
): FacingDir {
  if (spanX >= spanY) {
    return targetY >= cy ? "+Y" : "-Y";
  }
  return targetX >= cx ? "+X" : "-X";
}

function dimsForFacing(facing: FacingDir, spanX: number, spanY: number): { width: number; depth: number } {
  if (facing === "+X" || facing === "-X") {
    return { width: spanY, depth: spanX };
  }
  return { width: spanX, depth: spanY };
}

/**
 * Detects back-wall direction from high live CAD vertices (headboard, wall panel, desk shelf, mirror).
 * Returns FacingDir pointing AWAY from the high-vertex cluster, or null if ambiguous.
 */
function detectFacingFromHighVertices(
  pos: T.BufferAttribute,
  verts: Set<number>,
  zThreshold: number,
  liveCx: number,
  liveCy: number,
  preferThinAxis: boolean,
  spanX: number,
  spanY: number,
): FacingDir | null {
  let hiX = 0;
  let hiY = 0;
  let hiN = 0;
  for (const v of verts) {
    if (pos.getZ(v) > zThreshold) {
      hiX += pos.getX(v);
      hiY += pos.getY(v);
      hiN++;
    }
  }
  if (hiN < 4) return null;
  const dx = hiX / hiN - liveCx;
  const dy = hiY / hiN - liveCy;

  if (preferThinAxis) {
    if (spanX >= spanY && Math.abs(dy) > 0.02) {
      return dy > 0 ? "-Y" : "+Y";
    }
    if (spanY > spanX && Math.abs(dx) > 0.02) {
      return dx > 0 ? "-X" : "+X";
    }
  }

  if (Math.abs(dx) > 0.03 || Math.abs(dy) > 0.03) {
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? "-X" : "+X";
    }
    return dy > 0 ? "-Y" : "+Y";
  }
  return null;
}

/**
 * Mounts sculpted major architectural furniture (~150 large silhouettes across D10–D15):
 *  - Upholstered beds with draped duvets & layered pillows, Ripplefold curtains,
 *    Calacatta marble dining tables, honed oak study desks, backlit vanity tables,
 *    brushed dark-inox fridges & dishwashers, floating TV walls & OLED TVs,
 *    fluted oak bathroom vanities, nightstands, wardrobes, and non-destructive
 *    kitchen counter/cabinet precision trim & warm under-cabinet LED strips.
 *  - Zero edits to protected Selvi files; 100% locked to `mounts.json` top heights;
 *    zero idle rAF (synced via degenerate pre-render sentinel).
 */
export function createMajorFurnitureEnhancer(
  app: Tour,
  options?: MajorFurnitureEnhancerOptions,
): MajorFurnitureEnhancerHandle {
  const { scene } = app.projection();
  const processedUnits = new Set<number>();
  const processedZones = new WeakSet<T.Group>();
  const zoneByUnit = new Map<number, T.Group>();
  const mountedPieces = new Map<string, MountedMajorPiece>();
  const templateBySourceId = new Map<string, BuiltMajorTemplate>();
  const enhancedClones = new WeakSet<T.Object3D>();

  const materialPools = new Map<string, HeroMaterialSet>();
  const geometryCache = new Map<string, BuiltMajorPart[]>();

  let disposed = false;

  function getOrCreateMaterialSet(
    unit: number,
    shared: SharedSceneUniforms,
    roomLight: [number, number, number],
  ): HeroMaterialSet {
    const q0 = Math.round(roomLight[0] * 4) / 4;
    const q1 = Math.round(roomLight[1] * 4) / 4;
    const q2 = Math.round(roomLight[2] * 4) / 4;
    const key = `${unit}|${q0.toFixed(2)}|${q1.toFixed(2)}|${q2.toFixed(2)}`;
    let set = materialPools.get(key);
    if (!set) {
      set = createHeroMaterialSet(shared, [q0, q1, q2]);
      materialPools.set(key, set);
    }
    return set;
  }

  function getOrBuildParts(cacheKey: string, factory: () => MajorGeometryBundle): BuiltMajorPart[] {
    let parts = geometryCache.get(cacheKey);
    if (!parts) {
      const bundle = factory();
      parts = bundle.parts.map((p) => ({
        material: p.material,
        geometry: toBufferGeometry(p.mesh),
      }));
      geometryCache.set(cacheKey, parts);
    }
    return parts;
  }

  function buildTemplateForPiece(
    piece: Piece,
    category: MajorCategory,
    unit: number,
    shared: SharedSceneUniforms,
    pos: T.BufferAttribute,
    lightAttr: T.BufferAttribute | undefined,
    idxArr: Uint32Array,
  ): {
    template: BuiltMajorTemplate;
    sentinelVertex: number;
    sentinelBaseZ: number;
    indexBackups: IndexRangeBackup[];
  } | null {
    const opaqueRanges = piece.ranges.filter((r) => r[0] === 0);
    if (opaqueRanges.length === 0) return null;

    const verts = new Set<number>();
    const indexBackups: IndexRangeBackup[] = [];
    let sentinelVertex = -1;

    for (const r of opaqueRanges) {
      const start = r[1] * 3;
      const len = r[2] * 3;
      if (start + len > idxArr.length) continue;
      if (sentinelVertex < 0) sentinelVertex = idxArr[start];
      for (let j = start; j < start + len; j++) verts.add(idxArr[j]);
      indexBackups.push({ start, backup: idxArr.slice(start, start + len) });
    }
    if (sentinelVertex < 0 || verts.size === 0) return null;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    let aoSum = 0, glowSum = 0, skySum = 0;

    for (const v of verts) {
      const x = pos.getX(v);
      const y = pos.getY(v);
      const z = pos.getZ(v);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      if (lightAttr) {
        aoSum += lightAttr.getX(v);
        glowSum += lightAttr.getY(v);
        skySum += lightAttr.getZ(v);
      }
    }

    const nVerts = Math.max(1, verts.size);
    const roomLight: [number, number, number] = lightAttr
      ? [aoSum / nVerts, glowSum / nVerts, skySum / nVerts]
      : [0.58, 0.12, 0.18];

    const currentMove = app.editor.position(piece);
    const atRest =
      minZ > -1 &&
      Number.isFinite(minX) &&
      Math.abs(currentMove[0] - piece.center[0]) < 0.01 &&
      Math.abs(currentMove[1] - piece.center[1]) < 0.01 &&
      currentMove[3] === 0;

    const clampDim = (measured: number, ref: number, minVal: number) =>
      Math.max(minVal, Math.min(ref * 1.15, Math.max(ref * 0.72, measured)));
    const spanX = atRest ? clampDim(maxX - minX, piece.size[0], 0.04) : piece.size[0];
    const spanY = atRest ? clampDim(maxY - minY, piece.size[1], 0.04) : piece.size[1];
    const height = atRest ? clampDim(maxZ - minZ, piece.size[2], 0.25) : piece.size[2];
    const baseMinZ = atRest
      ? minZ
      : Math.max(0, piece.center[2] - piece.size[2] * 0.5);
    const liveCx = atRest ? (minX + maxX) * 0.5 : piece.center[0];
    const liveCy = atRest ? (minY + maxY) * 0.5 : piece.center[1];

    const mountTops = MOUNTS.tops[piece.id];
    const mountTopZ = mountTops && mountTops.length > 0 ? mountTops[0][4] : null;
    const unitCenter = UNIT_CENTERS.get(unit) ?? [liveCx, liveCy];
    const kitchenAnchor = KITCHEN_ANCHOR_BY_UNIT.get(unit) ?? unitCenter;

    const isOverlay = isOverlayMajorCategory(category);
    let baseYaw = 0;
    let useLiveCentroidOffset = true;
    let parts: BuiltMajorPart[];

    if (category === "doubleBed" || category === "singleBed") {
      const isDouble = category === "doubleBed";
      let facing: FacingDir | null = atRest
        ? detectFacingFromHighVertices(
            pos,
            verts,
            baseMinZ + height * 0.65,
            liveCx,
            liveCy,
            false,
            spanX,
            spanY,
          )
        : null;
      if (!facing) {
        // Fallback: bed length is the longer axis; foot faces toward apartment center
        if (spanX > spanY) {
          facing = unitCenter[0] >= liveCx ? "+X" : "-X";
        } else {
          facing = unitCenter[1] >= liveCy ? "+Y" : "-Y";
        }
      }
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `${category}|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildSculptedBedBundle({ width, depth, height, isDouble }),
      );
    } else if (category === "curtain") {
      const facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `curtain|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildSculptedCurtainBundle({ width, depth, height }),
      );
    } else if (category === "diningTable") {
      const rotated = spanY > spanX;
      baseYaw = rotated ? Math.PI / 2 : 0;
      const width = rotated ? spanY : spanX;
      const depth = rotated ? spanX : spanY;
      // Lock strictly to mounts.tops height (~0.77 m), never raw CAD height (1.37 m)!
      const topHeight = mountTopZ !== null ? Math.max(0.68, mountTopZ - baseMinZ) : Math.min(height, 0.78);
      const cacheKey = `diningTable|${quant(width)}|${quant(depth)}|${quant(topHeight)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildDiningTableBundle({ width, depth, topHeight }),
      );
    } else if (category === "studyDesk") {
      const topHeight = mountTopZ !== null ? Math.max(0.66, mountTopZ - baseMinZ) : 0.75;
      let facing: FacingDir | null = atRest
        ? detectFacingFromHighVertices(
            pos,
            verts,
            baseMinZ + topHeight + 0.08,
            liveCx,
            liveCy,
            true,
            spanX,
            spanY,
          )
        : null;
      if (!facing) {
        facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      }
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `studyDesk|${quant(width)}|${quant(depth)}|${quant(topHeight)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildStudyDeskBundle({ width, depth, topHeight, totalHeight: height }),
      );
    } else if (category === "vanityTable") {
      let facing: FacingDir | null = atRest
        ? detectFacingFromHighVertices(
            pos,
            verts,
            baseMinZ + 0.90,
            liveCx,
            liveCy,
            true,
            spanX,
            spanY,
          )
        : null;
      if (!facing) {
        facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      }
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `vanityTable|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildVanityTableBundle({ width, depth, totalHeight: height }),
      );
    } else if (category === "fridge") {
      const facing =
        piece.facing !== 0
          ? polarDegToFacing(piece.facing)
          : faceThinAxisToward(liveCx, liveCy, spanX, spanY, kitchenAnchor[0], kitchenAnchor[1]);
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `fridge|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildFridgeBundle({ width, depth, height }),
      );
    } else if (category === "dishwasher") {
      const dx = kitchenAnchor[0] - liveCx;
      const dy = kitchenAnchor[1] - liveCy;
      const facing: FacingDir =
        Math.abs(dx) > Math.abs(dy) ? (dx >= 0 ? "+X" : "-X") : dy >= 0 ? "+Y" : "-Y";
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `dishwasher|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildDishwasherBundle({ width, depth, height }),
      );
    } else if (category === "kitchenCounter") {
      useLiveCentroidOffset = false;
      baseYaw = 0;
      const legs: CounterLegRect[] = (mountTops ?? []).map((r) => ({
        minX: r[0] - piece.center[0],
        minY: r[1] - piece.center[1],
        maxX: r[2] - piece.center[0],
        maxY: r[3] - piece.center[1],
      }));
      if (legs.length === 0) return null;
      const topZ = (mountTopZ ?? 0.90) - baseMinZ;
      const upperCabZ = 1.44 - baseMinZ;
      const cacheKey =
        `kitchenCounter|${quant(topZ)}|` +
        legs.map((l) => `${quant(l.minX)},${quant(l.minY)},${quant(l.maxX)},${quant(l.maxY)}`).join(";");
      parts = getOrBuildParts(cacheKey, () =>
        buildKitchenCounterOverlayBundle({ legs, topZ, upperCabZ }),
      );
    } else if (category === "ovenCabinet" || category === "boilerCabinet") {
      const dx = kitchenAnchor[0] - liveCx;
      const dy = kitchenAnchor[1] - liveCy;
      const facing: FacingDir =
        Math.abs(dx) > Math.abs(dy) ? (dx >= 0 ? "+X" : "-X") : dy >= 0 ? "+Y" : "-Y";
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const isBoiler = category === "boilerCabinet";
      const cacheKey = `${category}|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildTallCabinetOverlayBundle({ width, depth, height, isBoiler }),
      );
    } else if (category === "tvUnit") {
      const topHeight = mountTopZ !== null ? Math.max(0.36, mountTopZ - baseMinZ) : 0.525;
      let facing: FacingDir | null = atRest
        ? detectFacingFromHighVertices(
            pos,
            verts,
            baseMinZ + topHeight + 0.35,
            liveCx,
            liveCy,
            true,
            spanX,
            spanY,
          )
        : null;
      if (!facing) {
        facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      }
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `tvUnit|${quant(width)}|${quant(depth)}|${quant(topHeight)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildTvUnitBundle({ width, depth, topHeight, totalHeight: height }),
      );
    } else if (category === "oledTv") {
      const facing =
        piece.facing !== 0
          ? polarDegToFacing(piece.facing)
          : faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `oledTv|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildOledTvBundle({ width, depth, height }),
      );
    } else if (category === "bathroomVanity") {
      let facing: FacingDir | null = null;
      const faucet = FAUCET_BY_VANITY.get(piece.id);
      if (faucet) {
        const dx = faucet.center[0] - piece.center[0];
        const dy = faucet.center[1] - piece.center[1];
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 0.02) {
          facing = dx > 0 ? "-X" : "+X";
        } else if (Math.abs(dy) > 0.02) {
          facing = dy > 0 ? "-Y" : "+Y";
        }
      }
      if (!facing) {
        facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      }
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const topHeight = mountTopZ !== null ? Math.max(0.36, mountTopZ - baseMinZ) : height;
      const isFloorStanding = baseMinZ < 0.14 && topHeight > 0.70;
      const cacheKey = `vanity|${isFloorStanding ? 1 : 0}|${quant(width)}|${quant(depth)}|${quant(topHeight)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildBathroomVanityBundle({ width, depth, topHeight, isFloorStanding }),
      );
    } else if (category === "nightstand") {
      const topHeight = mountTopZ !== null ? Math.max(0.34, mountTopZ - baseMinZ) : Math.min(height, 0.46);
      let facing: FacingDir | null = atRest
        ? detectFacingFromHighVertices(
            pos,
            verts,
            baseMinZ + topHeight + 0.10,
            liveCx,
            liveCy,
            true,
            spanX,
            spanY,
          )
        : null;
      if (!facing) {
        facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, unitCenter[0], unitCenter[1]);
      }
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `nightstand|${quant(width)}|${quant(depth)}|${quant(topHeight)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildNightstandBundle({ width, depth, topHeight, totalHeight: height }),
      );
    } else {
      // wardrobe
      const unitBeds = BEDS_BY_UNIT.get(unit) ?? [];
      let targetX = unitCenter[0];
      let targetY = unitCenter[1];
      let bestDist = Infinity;
      for (const b of unitBeds) {
        const dBed = Math.hypot(b.center[0] - liveCx, b.center[1] - liveCy);
        if (dBed < bestDist) {
          bestDist = dBed;
          targetX = b.center[0];
          targetY = b.center[1];
        }
      }
      const facing = faceThinAxisToward(liveCx, liveCy, spanX, spanY, targetX, targetY);
      const { width, depth } = dimsForFacing(facing, spanX, spanY);
      baseYaw = facingToYaw(facing);
      const cacheKey = `wardrobe|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildWardrobeBundle({ width, depth, height }),
      );
    }

    let localOffsetX = 0;
    let localOffsetY = 0;
    if (useLiveCentroidOffset && atRest) {
      const dWorldX = liveCx - piece.center[0];
      const dWorldY = liveCy - piece.center[1];
      const cos = Math.cos(-baseYaw);
      const sin = Math.sin(-baseYaw);
      localOffsetX = dWorldX * cos - dWorldY * sin;
      localOffsetY = dWorldX * sin + dWorldY * cos;
    }

    const materials = getOrCreateMaterialSet(unit, shared, roomLight);

    const makeGroup = (targetPiece: Piece): T.Group => {
      const group = new T.Group();
      group.name = `major-furniture-${targetPiece.id}`;
      group.userData.majorFurniture = targetPiece.id;

      for (const p of parts) {
        const mesh = new T.Mesh(p.geometry, materials.get(p.material));
        if (Math.abs(localOffsetX) > 1e-4 || Math.abs(localOffsetY) > 1e-4) {
          mesh.position.set(localOffsetX, localOffsetY, 0);
        }
        if (isOverlay) {
          // Overlay trim never blocks original CAD raycast / mount picking!
          mesh.raycast = () => {};
        } else {
          mesh.userData.piece = targetPiece;
        }
        group.add(mesh);
      }

      return group;
    };

    const sentinelBaseZ = pos.getZ(sentinelVertex);

    return {
      template: {
        parts,
        materials,
        baseYaw,
        baseMinZ,
        localOffsetX,
        localOffsetY,
        isOverlay,
        makeGroup,
      },
      sentinelVertex,
      sentinelBaseZ,
      indexBackups,
    };
  }

  function enhanceUnit(unit: number, zone: T.Group): boolean {
    const mesh = zone.children[0] as T.Mesh | undefined;
    if (!mesh?.isMesh || !mesh.geometry.index) return false;
    const shared = extractSharedUniforms(mesh);
    if (!shared) return false;

    const geo = mesh.geometry;
    const pos = geo.attributes.position as T.BufferAttribute;
    const lightAttr = geo.attributes.light as T.BufferAttribute | undefined;
    const idxAttr = geo.index;
    if (!idxAttr) return false;
    const idxArr = idxAttr.array as Uint32Array;
    const unitItems = MAJOR_BY_UNIT.get(unit) ?? [];

    let indexDirty = false;
    let mountedCount = 0;

    for (const piece of unitItems) {
      const category = classifyMajorFurnitureLabel(piece.label);
      if (!category) continue;

      const built = buildTemplateForPiece(piece, category, unit, shared, pos, lightAttr, idxArr);
      if (!built) continue;

      templateBySourceId.set(piece.id, built.template);

      const group = built.template.makeGroup(piece);
      group.position.set(piece.center[0], piece.center[1], built.template.baseMinZ);
      group.rotation.z = built.template.baseYaw;
      zone.add(group);

      // Collapse original pass=0 triangles ONLY for full replacements (never overlays!)
      if (!built.template.isOverlay) {
        for (const b of built.indexBackups) {
          idxArr.fill(built.sentinelVertex, b.start, b.start + b.backup.length);
        }
        indexDirty = true;
      }
      mountedCount++;

      mountedPieces.set(piece.id, {
        piece,
        zone,
        zoneMesh: mesh,
        group,
        baseYaw: built.template.baseYaw,
        baseMinZ: built.template.baseMinZ,
        sentinelVertex: built.sentinelVertex,
        sentinelBaseZ: built.sentinelBaseZ,
        indexBackups: built.template.isOverlay ? [] : built.indexBackups,
        isOverlay: built.template.isOverlay,
        lastKey: "",
      });
    }

    if (indexDirty) {
      idxAttr.needsUpdate = true;
      app.redraw();
    }

    if (mountedCount > 0) {
      queueMicrotask(() => {
        if (!disposed) options?.onEnhanced?.();
      });
      return true;
    }
    return false;
  }

  function syncClones(): boolean {
    let added = false;
    for (const zone of zoneByUnit.values()) {
      for (const child of zone.children) {
        if (
          enhancedClones.has(child) ||
          child.userData.majorFurniture ||
          child.userData.heroFurniture ||
          child.userData.ultraSofa
        ) {
          continue;
        }
        if (!(child instanceof T.Group) || !child.children.length) continue;
        const firstMesh = child.children[0] as T.Mesh | undefined;
        const clonePiece = firstMesh?.userData?.piece as Piece | undefined;
        if (!clonePiece) continue;
        const cat = classifyMajorFurnitureLabel(clonePiece.label);
        if (!cat || isOverlayMajorCategory(cat)) continue;

        const tpl = templateBySourceId.get(sourceId(clonePiece));
        if (!tpl) continue;

        for (const oldMesh of child.children) {
          oldMesh.visible = false;
          oldMesh.raycast = () => {};
        }

        const enhanced = tpl.makeGroup(clonePiece);
        enhanced.position.z = tpl.baseMinZ - clonePiece.center[2];
        enhanced.rotation.z = tpl.baseYaw;
        child.add(enhanced);
        enhancedClones.add(child);
        added = true;
      }
    }
    if (added) {
      options?.onEnhanced?.();
      app.redraw();
    }
    return added;
  }

  function scanUnits(): boolean {
    let changed = false;
    if (processedUnits.size < MAJOR_BY_UNIT.size) {
      for (const child of scene.children) {
        if (!(child instanceof T.Group) || processedZones.has(child)) continue;
        const unit = identifyZoneUnit(child, processedUnits, app);
        if (unit !== null) {
          processedUnits.add(unit);
          processedZones.add(child);
          zoneByUnit.set(unit, child);
          if (enhanceUnit(unit, child)) changed = true;
        }
      }
    }
    if (syncClones()) changed = true;
    return changed;
  }

  function syncTransforms() {
    if (disposed) return;

    scanUnits();

    for (const entry of mountedPieces.values()) {
      if (!entry.zone.visible) continue;
      const m = app.editor.position(entry.piece);
      const posAttr = entry.zoneMesh.geometry.attributes.position as T.BufferAttribute;
      const rawZ = posAttr.getZ(entry.sentinelVertex);
      const isHidden = rawZ < -10;
      const zDelta = !isHidden && entry.sentinelBaseZ > -10 ? rawZ - entry.sentinelBaseZ : 0;
      const z = entry.baseMinZ + zDelta;
      const rot = entry.baseYaw + radians(m[3]);
      const key = `${isHidden ? 0 : 1}|${m[0].toFixed(4)}|${m[1].toFixed(4)}|${z.toFixed(4)}|${m[3]}`;
      if (key !== entry.lastKey) {
        entry.lastKey = key;
        entry.group.visible = !isHidden;
        entry.group.position.set(m[0], m[1], isHidden ? -500 : z);
        entry.group.rotation.z = rot;
      }
    }
  }

  // Zero-idle-CPU pre-render sync hook
  const syncGeo = new T.BufferGeometry();
  syncGeo.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]), 3),
  );
  const syncMat = new T.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
  });
  const syncSentinel = new T.Mesh(syncGeo, syncMat);
  syncSentinel.name = "major-furniture-sync";
  syncSentinel.frustumCulled = false;
  syncSentinel.renderOrder = -997;
  syncSentinel.raycast = () => {};
  syncSentinel.onBeforeRender = () => {
    syncTransforms();
  };
  scene.add(syncSentinel);

  syncTransforms();
  app.redraw();
  const warmTimer = window.setTimeout(() => {
    if (!disposed) {
      syncTransforms();
      app.redraw();
    }
  }, 480);

  return {
    scan() {
      syncTransforms();
      app.redraw();
    },
    dispose() {
      disposed = true;
      window.clearTimeout(warmTimer);

      scene.remove(syncSentinel);
      syncGeo.dispose();
      syncMat.dispose();

      for (const entry of mountedPieces.values()) {
        entry.zone.remove(entry.group);
        if (entry.indexBackups.length > 0) {
          const idxAttr = entry.zoneMesh.geometry.index;
          if (idxAttr) {
            const arr = idxAttr.array as Uint32Array;
            for (const b of entry.indexBackups) {
              arr.set(b.backup, b.start);
            }
            idxAttr.needsUpdate = true;
          }
        }
      }
      mountedPieces.clear();
      templateBySourceId.clear();

      for (const parts of geometryCache.values()) {
        for (const p of parts) p.geometry.dispose();
      }
      geometryCache.clear();

      for (const matSet of materialPools.values()) {
        matSet.dispose();
      }
      materialPools.clear();

      processedUnits.clear();
      zoneByUnit.clear();
      app.redraw();
    },
  };
}
