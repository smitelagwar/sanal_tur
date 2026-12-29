"use client";

import * as T from "three/src/Three.js";
import { items, radians, sourceId, type Piece } from "./layout-data";
import type { Tour } from "./tour";
import type { MeshBufferData } from "@/lib/sanal-tur/sofa-geometry";
import {
  buildArtBookStackBundle,
  buildBedsideLampBundle,
  buildDeskLampBundle,
  buildKitchenTableBundle,
  buildNestingCoffeeTableBundle,
  buildSculptedChairBundle,
  buildSculptedPoufBundle,
  buildSculpturalVaseBundle,
  classifyHeroFurnitureLabel,
  type HeroCategory,
  type HeroGeometryBundle,
  type HeroMaterialSlot,
  type NestingTableSpec,
} from "@/lib/sanal-tur/hero-furniture-geometry";
import type { SharedSceneUniforms } from "./sofa-materials";
import { createHeroMaterialSet, type HeroMaterialSet } from "./hero-furniture-materials";

type FacingDir = "+X" | "-X" | "+Y" | "-Y";

function facingToYaw(dir: FacingDir): number {
  switch (dir) {
    case "+Y": return 0;
    case "-Y": return Math.PI;
    case "+X": return -Math.PI / 2;
    case "-X": return Math.PI / 2;
  }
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

type BuiltHeroPart = {
  material: HeroMaterialSlot;
  geometry: T.BufferGeometry;
};

type BuiltHeroTemplate = {
  parts: BuiltHeroPart[];
  materials: HeroMaterialSet;
  baseYaw: number;
  baseMinZ: number;
  localOffsetX: number;
  localOffsetY: number;
  makeGroup: (piece: Piece) => T.Group;
};

type IndexRangeBackup = {
  start: number;
  backup: Uint32Array;
};

type MountedHeroPiece = {
  piece: Piece;
  zone: T.Group;
  zoneMesh: T.Mesh;
  group: T.Group;
  baseYaw: number;
  baseMinZ: number;
  sentinelVertex: number;
  sentinelBaseZ: number;
  indexBackups: IndexRangeBackup[];
  lastKey: string;
};

export type HeroFurnitureEnhancerOptions = {
  onEnhanced?: () => void;
};

export type HeroFurnitureEnhancerHandle = {
  scan: () => void;
  dispose: () => void;
};

const ALL_HERO_ITEMS = items.filter((it) => classifyHeroFurnitureLabel(it.label) !== null);
const HERO_BY_UNIT = new Map<number, Piece[]>();
for (const item of ALL_HERO_ITEMS) {
  const list = HERO_BY_UNIT.get(item.unit) ?? [];
  list.push(item);
  HERO_BY_UNIT.set(item.unit, list);
}

const TABLES_BY_UNIT = new Map<number, { dining: Piece[]; kitchen: Piece[] }>();
for (const it of items) {
  if (it.label === "Yemek masası" || it.label === "Mutfak masası") {
    const entry = TABLES_BY_UNIT.get(it.unit) ?? { dining: [], kitchen: [] };
    if (it.label === "Yemek masası") entry.dining.push(it);
    else entry.kitchen.push(it);
    TABLES_BY_UNIT.set(it.unit, entry);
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

  for (const [unit, unitItems] of HERO_BY_UNIT) {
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
        Math.hypot(vx - probe.center[0], vy - probe.center[1]) < 0.95 ||
        Math.hypot(vx - m[0], vy - m[1]) < 0.95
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

function fallbackChairFacing(piece: Piece, category: "diningChair" | "kitchenChair"): FacingDir {
  const tables = TABLES_BY_UNIT.get(piece.unit);
  const candidates = category === "diningChair" ? tables?.dining : tables?.kitchen;
  if (candidates && candidates.length > 0) {
    let best = candidates[0];
    let bestD = Infinity;
    for (const t of candidates) {
      const d = Math.hypot(t.center[0] - piece.center[0], t.center[1] - piece.center[1]);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    const dx = best.center[0] - piece.center[0];
    const dy = best.center[1] - piece.center[1];
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx >= 0 ? "+X" : "-X";
    }
    return dy >= 0 ? "+Y" : "-Y";
  }
  return "+Y";
}

type RangeBounds = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cy: number;
  radius: number;
};

function measureRangeBounds(
  pos: T.BufferAttribute,
  idxArr: Uint32Array,
  start: number,
  len: number,
): RangeBounds | null {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let j = start; j < start + len; j++) {
    const v = idxArr[j];
    const x = pos.getX(v);
    const y = pos.getY(v);
    const z = pos.getZ(v);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX) || maxX - minX < 1e-4) return null;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const radius = Math.max(maxX - minX, maxY - minY) * 0.5;
  return { minX, maxX, minY, maxY, minZ, maxZ, cx, cy, radius };
}

/**
 * Clusters multi-range nesting coffee table sub-meshes by XY proximity so material-split
 * tabletop/leg ranges merge into their respective primary & secondary tables cleanly.
 */
function extractNestingSpecs(
  piece: Piece,
  pos: T.BufferAttribute,
  idxArr: Uint32Array,
  baseMinZ: number,
): { primary: NestingTableSpec; secondary: NestingTableSpec | null } {
  const raw: RangeBounds[] = [];
  for (const r of piece.ranges) {
    if (r[0] !== 0) continue;
    const start = r[1] * 3;
    const len = r[2] * 3;
    if (start + len > idxArr.length) continue;
    const b = measureRangeBounds(pos, idxArr, start, len);
    if (b && b.minZ > -1) raw.push(b);
  }

  // Merge sub-ranges that share nearly the same XY center (e.g. tabletop + base of same table)
  const clusters: RangeBounds[] = [];
  for (const b of raw) {
    let merged = false;
    for (const c of clusters) {
      if (Math.hypot(b.cx - c.cx, b.cy - c.cy) < 0.14) {
        c.minX = Math.min(c.minX, b.minX);
        c.maxX = Math.max(c.maxX, b.maxX);
        c.minY = Math.min(c.minY, b.minY);
        c.maxY = Math.max(c.maxY, b.maxY);
        c.minZ = Math.min(c.minZ, b.minZ);
        c.maxZ = Math.max(c.maxZ, b.maxZ);
        c.cx = (c.minX + c.maxX) * 0.5;
        c.cy = (c.minY + c.maxY) * 0.5;
        c.radius = ((c.maxX - c.minX) + (c.maxY - c.minY)) * 0.25;
        merged = true;
        break;
      }
    }
    if (!merged) {
      clusters.push({
        ...b,
        radius: ((b.maxX - b.minX) + (b.maxY - b.minY)) * 0.25,
      });
    }
  }

  clusters.sort((a, b) => b.radius - a.radius);

  if (clusters.length === 0) {
    const r = Math.min(piece.size[0], piece.size[1]) * 0.36;
    return {
      primary: { cx: 0, cy: 0, radius: Math.max(0.28, r), height: Math.max(0.32, piece.size[2]) },
      secondary: null,
    };
  }

  const p0 = clusters[0];
  const primary: NestingTableSpec = {
    cx: Math.max(-0.35, Math.min(0.35, p0.cx - piece.center[0])),
    cy: Math.max(-0.35, Math.min(0.35, p0.cy - piece.center[1])),
    radius: Math.max(0.22, Math.min(0.55, p0.radius)),
    height: Math.max(0.28, Math.min(0.50, p0.maxZ - baseMinZ)),
  };

  let secondary: NestingTableSpec | null = null;
  if (clusters.length >= 2 && clusters[1].radius > 0.09) {
    const p1 = clusters[1];
    secondary = {
      cx: Math.max(-0.55, Math.min(0.55, p1.cx - piece.center[0])),
      cy: Math.max(-0.55, Math.min(0.55, p1.cy - piece.center[1])),
      radius: Math.max(0.11, Math.min(0.38, p1.radius)),
      height: Math.max(0.24, Math.min(0.46, p1.maxZ - baseMinZ)),
    };
  }

  return { primary, secondary };
}

function quant(v: number, step = 0.01): string {
  return (Math.round(v / step) * step).toFixed(3);
}

/**
 * Mounts sculpted high-poly hero furniture & decor (120 items across D10–D15)
 * non-destructively over the low-poly CAD placeholders:
 *  - Dining & kitchen chairs, Calacatta marble nesting coffee tables, kitchen tables,
 *    pleated velvet poufs, fluted glowing bedside lamps, brass desk lamps, hardcover
 *    architectural art books, and ribbed amphora vases.
 *  - Zero edits to protected Selvi files; zero idle rAF (synced via degenerate pre-render sentinel).
 */
export function createHeroFurnitureEnhancer(
  app: Tour,
  options?: HeroFurnitureEnhancerOptions,
): HeroFurnitureEnhancerHandle {
  const { scene } = app.projection();
  const processedUnits = new Set<number>();
  const processedZones = new WeakSet<T.Group>();
  const zoneByUnit = new Map<number, T.Group>();
  const mountedPieces = new Map<string, MountedHeroPiece>();
  const templateBySourceId = new Map<string, BuiltHeroTemplate>();
  const enhancedClones = new WeakSet<T.Object3D>();

  // Pooled GPU resources so 120 items share ~24 material sets & cached BufferGeometries
  const materialPools = new Map<string, HeroMaterialSet>();
  const geometryCache = new Map<string, BuiltHeroPart[]>();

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

  function getOrBuildParts(cacheKey: string, factory: () => HeroGeometryBundle): BuiltHeroPart[] {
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
    category: HeroCategory,
    unit: number,
    shared: SharedSceneUniforms,
    pos: T.BufferAttribute,
    lightAttr: T.BufferAttribute | undefined,
    idxArr: Uint32Array,
  ): {
    template: BuiltHeroTemplate;
    sentinelVertex: number;
    sentinelBaseZ: number;
    indexBackups: IndexRangeBackup[];
  } | null {
    const opaqueRanges = piece.ranges.filter((r) => r[0] === 0);
    if (opaqueRanges.length === 0) return null;

    // Sample all live vertices across every pass=0 range before collapsing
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
      : [0.58, 0.12, 0.16];

    const currentMove = app.editor.position(piece);
    const atRest =
      minZ > -1 &&
      Number.isFinite(minX) &&
      Math.abs(currentMove[0] - piece.center[0]) < 0.01 &&
      Math.abs(currentMove[1] - piece.center[1]) < 0.01 &&
      currentMove[3] === 0;

    const rawSpanX = maxX - minX;
    const rawSpanY = maxY - minY;
    const rawHeight = maxZ - minZ;
    const clampDim = (measured: number, ref: number, minVal: number) =>
      Math.max(minVal, Math.min(ref * 1.18, Math.max(ref * 0.65, measured)));
    const spanX = atRest ? clampDim(rawSpanX, piece.size[0], 0.05) : piece.size[0];
    const spanY = atRest ? clampDim(rawSpanY, piece.size[1], 0.05) : piece.size[1];
    const height = atRest ? clampDim(rawHeight, piece.size[2], 0.036) : piece.size[2];
    const baseMinZ = atRest ? minZ : piece.center[2];
    const liveCx = atRest ? (minX + maxX) * 0.5 : piece.center[0];
    const liveCy = atRest ? (minY + maxY) * 0.5 : piece.center[1];

    let baseYaw = 0;
    let parts: BuiltHeroPart[];
    let useLiveCentroidOffset = true;

    if (category === "diningChair" || category === "kitchenChair") {
      // Detect backrest direction from high vertices above seat height
      let hiX = 0, hiY = 0, hiN = 0;
      const hiThreshold = baseMinZ + height * 0.68;
      if (atRest) {
        for (const v of verts) {
          if (pos.getZ(v) > hiThreshold) {
            hiX += pos.getX(v);
            hiY += pos.getY(v);
            hiN++;
          }
        }
      }

      let facing: FacingDir = fallbackChairFacing(piece, category);
      let width = spanX;
      let depth = spanY;

      if (atRest && hiN >= 6) {
        const dx = hiX / hiN - liveCx;
        const dy = hiY / hiN - liveCy;
        if (Math.abs(dx) > 0.03 || Math.abs(dy) > 0.03) {
          if (Math.abs(dx) > Math.abs(dy)) {
            facing = dx > 0 ? "-X" : "+X";
            width = spanY;
            depth = spanX;
          } else {
            facing = dy > 0 ? "-Y" : "+Y";
            width = spanX;
            depth = spanY;
          }
        }
      } else if (facing === "+X" || facing === "-X") {
        width = spanY;
        depth = spanX;
      }

      baseYaw = facingToYaw(facing);
      const style = category === "diningChair" ? "dining" : "kitchen";
      const cacheKey = `${category}|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildSculptedChairBundle({ width, depth, height, style }),
      );
    } else if (category === "nestingCoffeeTable") {
      useLiveCentroidOffset = false; // specs are already expressed relative to piece.center!
      const specs = extractNestingSpecs(piece, pos, idxArr, baseMinZ);
      const s = specs.secondary;
      const cacheKey =
        `nesting|${quant(specs.primary.cx)}|${quant(specs.primary.cy)}|${quant(specs.primary.radius)}|${quant(specs.primary.height)}|` +
        (s ? `${quant(s.cx)}|${quant(s.cy)}|${quant(s.radius)}|${quant(s.height)}` : "none");
      parts = getOrBuildParts(cacheKey, () => buildNestingCoffeeTableBundle(specs));
    } else if (category === "kitchenTable") {
      const rotated = spanY > spanX;
      baseYaw = rotated ? Math.PI / 2 : 0;
      const width = rotated ? spanY : spanX;
      const depth = rotated ? spanX : spanY;
      const cacheKey = `kitchenTable|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildKitchenTableBundle({ width, depth, height }),
      );
    } else if (category === "pouf") {
      const radius = (spanX + spanY) * 0.25;
      const cacheKey = `pouf|${quant(radius)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () => buildSculptedPoufBundle({ radius, height }));
    } else if (category === "bedsideLamp") {
      const radius = (spanX + spanY) * 0.25;
      const cacheKey = `bedsideLamp|${quant(radius)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () => buildBedsideLampBundle({ radius, height }));
    } else if (category === "deskLamp") {
      const radius = (spanX + spanY) * 0.25;
      const cacheKey = `deskLamp|${quant(radius)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () => buildDeskLampBundle({ radius, height }));
    } else if (category === "coffeeBooks" || category === "consoleBooks") {
      const rotated = spanY > spanX;
      baseYaw = rotated ? Math.PI / 2 : 0;
      const width = rotated ? spanY : spanX;
      const depth = rotated ? spanX : spanY;
      const withBrassSphere = category === "coffeeBooks";
      const cacheKey = `books|${withBrassSphere ? 1 : 0}|${quant(width)}|${quant(depth)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () =>
        buildArtBookStackBundle({ width, depth, height, withBrassSphere }),
      );
    } else {
      // sculpturalVase
      const radius = (spanX + spanY) * 0.25;
      const cacheKey = `vase|${quant(radius)}|${quant(height)}`;
      parts = getOrBuildParts(cacheKey, () => buildSculpturalVaseBundle({ radius, height }));
    }

    // World-space offset from piece.center to live mesh centroid, rotated into local unrotated frame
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
      group.name = `hero-furniture-${targetPiece.id}`;
      group.userData.heroFurniture = targetPiece.id;

      for (const p of parts) {
        const mesh = new T.Mesh(p.geometry, materials.get(p.material));
        if (Math.abs(localOffsetX) > 1e-4 || Math.abs(localOffsetY) > 1e-4) {
          mesh.position.set(localOffsetX, localOffsetY, 0);
        }
        mesh.userData.piece = targetPiece;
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
    const unitItems = HERO_BY_UNIT.get(unit) ?? [];

    let indexDirty = false;
    let mountedCount = 0;

    for (const piece of unitItems) {
      const category = classifyHeroFurnitureLabel(piece.label);
      if (!category) continue;

      const built = buildTemplateForPiece(piece, category, unit, shared, pos, lightAttr, idxArr);
      if (!built) continue;

      templateBySourceId.set(piece.id, built.template);

      const group = built.template.makeGroup(piece);
      group.position.set(piece.center[0], piece.center[1], built.template.baseMinZ);
      group.rotation.z = built.template.baseYaw;
      zone.add(group);

      // Collapse all original low-poly pass=0 ranges cleanly onto sentinelVertex
      for (const b of built.indexBackups) {
        idxArr.fill(built.sentinelVertex, b.start, b.start + b.backup.length);
      }
      indexDirty = true;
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
        indexBackups: built.indexBackups,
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

  /** Enhances any duplicated hero furniture clones created via C (copy) in editor.ts */
  function syncClones(): boolean {
    let added = false;
    for (const zone of zoneByUnit.values()) {
      for (const child of zone.children) {
        if (enhancedClones.has(child) || child.userData.heroFurniture || child.userData.ultraSofa) {
          continue;
        }
        if (!(child instanceof T.Group) || !child.children.length) continue;
        const firstMesh = child.children[0] as T.Mesh | undefined;
        const clonePiece = firstMesh?.userData?.piece as Piece | undefined;
        if (!clonePiece || classifyHeroFurnitureLabel(clonePiece.label) === null) continue;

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
    if (processedUnits.size < HERO_BY_UNIT.size) {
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

  // Zero-idle-CPU pre-render sync hook (degenerate 3-vertex triangle; visible stays true so Three.js runs onBeforeRender)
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
  syncSentinel.name = "hero-furniture-sync";
  syncSentinel.frustumCulled = false;
  syncSentinel.renderOrder = -998;
  syncSentinel.raycast = () => {};
  syncSentinel.onBeforeRender = () => {
    syncTransforms();
  };
  scene.add(syncSentinel);

  // Initial scan + one post-decode warm pass for async zone loads
  syncTransforms();
  app.redraw();
  const warmTimer = window.setTimeout(() => {
    if (!disposed) {
      syncTransforms();
      app.redraw();
    }
  }, 450);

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
        const idxAttr = entry.zoneMesh.geometry.index;
        if (idxAttr) {
          const arr = idxAttr.array as Uint32Array;
          for (const b of entry.indexBackups) {
            arr.set(b.backup, b.start);
          }
          idxAttr.needsUpdate = true;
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
