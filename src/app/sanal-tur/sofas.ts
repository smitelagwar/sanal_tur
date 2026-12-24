"use client";

import * as T from "three/src/Three.js";
import { items, radians, sourceId, type Piece } from "./layout-data";
import type { Tour } from "./tour";
import {
  buildSofaMeshData,
  type MeshBufferData,
  type SofaGeometryBundle,
} from "@/lib/sanal-tur/sofa-geometry";
import {
  createSofaMaterials,
  type SharedSceneUniforms,
  type SofaMaterialSet,
} from "./sofa-materials";

type FacingDir = "+X" | "-X" | "+Y" | "-Y";

/** Verified resting facing directions of all 36 sofas (fallback if pre-moved/deleted on load) */
const FALLBACK_FACING: Record<string, FacingDir> = {
  "10-42": "+X", "10-43": "+Y", "10-44": "-Y", "10-45": "+Y", "10-46": "+X", "10-47": "-X",
  "11-42": "+X", "11-43": "-Y", "11-44": "+Y", "11-45": "-Y", "11-46": "+X", "11-47": "-X",
  "12-43": "-X", "12-44": "-Y", "12-45": "+Y", "12-46": "-X", "12-47": "-Y", "12-48": "+Y",
  "13-42": "-X", "13-43": "-Y", "13-44": "+Y", "13-45": "-Y", "13-46": "+X", "13-47": "-X",
  "14-42": "-X", "14-43": "+Y", "14-44": "-Y", "14-45": "+Y", "14-46": "+X", "14-47": "-X",
  "15-43": "-X", "15-44": "+Y", "15-45": "-Y", "15-46": "-X", "15-47": "+Y", "15-48": "-Y",
};

/** Primary focal sofa in each Salon & Oturma odası receives a draped waffle-knit throw blanket */
const THROW_BLANKET_IDS = new Set([
  "10-42", "10-45",
  "11-42", "11-45",
  "12-43", "12-46",
  "13-42", "13-45",
  "14-42", "14-45",
  "15-43", "15-46",
]);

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

type BuiltSofaAsset = {
  geometries: T.BufferGeometry[];
  materials: SofaMaterialSet;
  makeGroup: (piece: Piece) => T.Group;
  dispose: () => void;
};

function buildSofaAsset(
  bundle: SofaGeometryBundle,
  shared: SharedSceneUniforms,
  roomLight: [number, number, number],
): BuiltSofaAsset {
  const materials = createSofaMaterials(shared, roomLight);
  const gUph = toBufferGeometry(bundle.upholstery);
  const gPip = toBufferGeometry(bundle.piping);
  const gWarm = toBufferGeometry(bundle.pillowWarm);
  const gIvory = toBufferGeometry(bundle.pillowIvory);
  const gWalnut = toBufferGeometry(bundle.walnut);
  const gBrass = toBufferGeometry(bundle.brass);
  const gShadow = toBufferGeometry(bundle.shadow);
  const gThrow = bundle.throwBlanket ? toBufferGeometry(bundle.throwBlanket) : null;

  const geometries = [gUph, gPip, gWarm, gIvory, gWalnut, gBrass, gShadow];
  if (gThrow) geometries.push(gThrow);

  function makeGroup(piece: Piece): T.Group {
    const group = new T.Group();
    group.name = `ultra-sofa-${piece.id}`;
    group.userData.ultraSofa = piece.id;

    const addPart = (geo: T.BufferGeometry, mat: T.ShaderMaterial, pickable: boolean) => {
      const mesh = new T.Mesh(geo, mat);
      if (pickable) {
        mesh.userData.piece = piece;
      } else {
        mesh.raycast = () => {};
        mesh.renderOrder = -1;
      }
      group.add(mesh);
      return mesh;
    };

    addPart(gUph, materials.upholstery, true);
    addPart(gPip, materials.piping, true);
    addPart(gWarm, materials.pillowWarm, true);
    addPart(gIvory, materials.pillowIvory, true);
    if (gThrow) addPart(gThrow, materials.throwBlanket, true);
    addPart(gWalnut, materials.walnut, true);
    addPart(gBrass, materials.brass, true);
    addPart(gShadow, materials.shadow, false);

    return group;
  }

  return {
    geometries,
    materials,
    makeGroup,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.dispose();
    },
  };
}

type MountedSofa = {
  piece: Piece;
  zone: T.Group;
  zoneMesh: T.Mesh;
  group: T.Group;
  asset: BuiltSofaAsset;
  baseYaw: number;
  sentinelVertex: number;
  sentinelBaseZ: number;
  indexStart: number;
  indexBackup: Uint32Array;
  lastKey: string;
};

export type SofaEnhancerHandle = {
  scan: () => void;
  dispose: () => void;
};

const ALL_SOFAS = items.filter((it) => it.label === "Kanepe");
const SOFAS_BY_UNIT = new Map<number, Piece[]>();
for (const sofa of ALL_SOFAS) {
  const list = SOFAS_BY_UNIT.get(sofa.unit) ?? [];
  list.push(sofa);
  SOFAS_BY_UNIT.set(sofa.unit, list);
}

/**
 * Extracts live shared uniforms from a zone's primary ShaderMaterial (surface.ts).
 */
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

/**
 * Identifies which apartment unit (10..15) a scene child T.Group belongs to.
 */
function identifyZoneUnit(group: T.Group, knownUnits: Set<number>, app: Tour): number | null {
  const mesh = group.children[0] as T.Mesh | undefined;
  if (!mesh?.isMesh || !mesh.geometry?.index) return null;
  const pos = mesh.geometry.attributes.position as T.BufferAttribute | undefined;
  if (!pos) return null;
  const idx = mesh.geometry.index.array;

  for (const [unit, unitSofas] of SOFAS_BY_UNIT) {
    if (knownUnits.has(unit)) continue;
    for (const probe of unitSofas) {
      const range = probe.ranges[0];
      if (!range) continue;
      const end = (range[1] + range[2]) * 3;
      if (idx.length < end) break;
      const v = idx[range[1] * 3];
      if (v >= pos.count) break;
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const vz = pos.getZ(v);
      if (vz < -10) continue;
      const m = app.editor.position(probe);
      if (
        Math.hypot(vx - probe.center[0], vy - probe.center[1]) < 2.2 ||
        Math.hypot(vx - m[0], vy - m[1]) < 2.2
      ) {
        return unit;
      }
    }
  }
  return null;
}

/**
 * Mounts ultra-realistic procedural sofas across all loaded apartments in the 3D tour.
 * Hides the original low-poly sofa triangle indices non-destructively (restored on dispose)
 * and keeps positions, rotations, deletions, rug grounding, and duplicated clones in sync
 * with editor.ts without modifying any SHA-256 protected core file.
 */
export function createSofaEnhancer(app: Tour): SofaEnhancerHandle {
  const { scene } = app.projection();
  const processedUnits = new Set<number>();
  const zoneByUnit = new Map<number, T.Group>();
  const mountedSofas = new Map<string, MountedSofa>();
  const assetBySourceId = new Map<string, { asset: BuiltSofaAsset; baseYaw: number }>();
  const enhancedClones = new WeakSet<T.Object3D>();
  let disposed = false;
  let rafId = 0;

  function enhanceUnit(unit: number, zone: T.Group) {
    const mesh = zone.children[0] as T.Mesh | undefined;
    if (!mesh?.isMesh || !mesh.geometry.index) return;
    const shared = extractSharedUniforms(mesh);
    if (!shared) return;

    const geo = mesh.geometry;
    const pos = geo.attributes.position as T.BufferAttribute;
    const lightAttr = geo.attributes.light as T.BufferAttribute | undefined;
    const idxAttr = geo.index;
    if (!idxAttr) return;
    const idxArr = idxAttr.array as Uint32Array;
    const unitSofas = SOFAS_BY_UNIT.get(unit) ?? [];

    let indexDirty = false;

    for (let i = 0; i < unitSofas.length; i++) {
      const piece = unitSofas[i];
      const range = piece.ranges[0];
      if (!range) continue;
      const start = range[1] * 3;
      const len = range[2] * 3;
      if (start + len > idxArr.length) continue;

      // Sample real sofa bounds, backrest orientation, and baked room light before collapsing
      const verts = new Set<number>();
      for (let j = start; j < start + len; j++) verts.add(idxArr[j]);

      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      let hiX = 0, hiY = 0, hiN = 0;
      let aoSum = 0, glowSum = 0, skySum = 0;

      for (const v of verts) {
        const x = pos.getX(v);
        const y = pos.getY(v);
        const z = pos.getZ(v);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        if (z > 0.68) { hiX += x; hiY += y; hiN++; }
        if (lightAttr) {
          aoSum += lightAttr.getX(v);
          glowSum += lightAttr.getY(v);
          skySum += lightAttr.getZ(v);
        }
      }

      const nVerts = Math.max(1, verts.size);
      const roomLight: [number, number, number] = lightAttr
        ? [aoSum / nVerts, glowSum / nVerts, skySum / nVerts]
        : [0.56, 0.11, 0.15];

      // Determine facing from geometry if sofa is near its resting pose; fallback otherwise
      const currentMove = app.editor.position(piece);
      const atRest =
        minZ > -1 &&
        Math.abs(currentMove[0] - piece.center[0]) < 0.01 &&
        Math.abs(currentMove[1] - piece.center[1]) < 0.01 &&
        currentMove[3] === 0;

      let facing: FacingDir = FALLBACK_FACING[piece.id] ?? "+Y";
      let width = Math.max(piece.size[0], piece.size[1]);
      let depth = Math.min(piece.size[0], piece.size[1]);
      let height = piece.size[2];

      if (atRest && hiN > 10 && Number.isFinite(minX)) {
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const dx = hiX / hiN - cx;
        const dy = hiY / hiN - cy;
        if (Math.abs(dx) > Math.abs(dy)) {
          facing = dx > 0 ? "-X" : "+X";
          width = maxY - minY;
          depth = maxX - minX;
        } else {
          facing = dy > 0 ? "-Y" : "+Y";
          width = maxX - minX;
          depth = maxY - minY;
        }
        height = maxZ - minZ;
      }

      const baseYaw = facingToYaw(facing);
      const variant = (unit - 10) * 6 + i;
      const bundle = buildSofaMeshData({
        width,
        depth,
        height,
        variant,
        hasThrow: THROW_BLANKET_IDS.has(piece.id),
      });

      const asset = buildSofaAsset(bundle, shared, roomLight);
      assetBySourceId.set(piece.id, { asset, baseYaw });

      const sofaGroup = asset.makeGroup(piece);
      sofaGroup.position.set(piece.center[0], piece.center[1], piece.center[2]);
      sofaGroup.rotation.z = baseYaw;
      zone.add(sofaGroup);

      // Save original indices for clean restore on dispose, then collapse low-poly sofa triangles
      const sentinelVertex = idxArr[start];
      const sentinelBaseZ = pos.getZ(sentinelVertex);
      const indexBackup = idxArr.slice(start, start + len);
      idxArr.fill(sentinelVertex, start, start + len);
      indexDirty = true;

      mountedSofas.set(piece.id, {
        piece,
        zone,
        zoneMesh: mesh,
        group: sofaGroup,
        asset,
        baseYaw,
        sentinelVertex,
        sentinelBaseZ,
        indexStart: start,
        indexBackup,
        lastKey: "",
      });
    }

    if (indexDirty) {
      idxAttr.needsUpdate = true;
      app.redraw();
    }
  }

  /** Enhances any newly duplicated sofa clones added by editor/instances.ts */
  function syncClones() {
    for (const zone of zoneByUnit.values()) {
      for (const child of zone.children) {
        if (enhancedClones.has(child) || child.userData.ultraSofa) continue;
        if (!(child instanceof T.Group) || !child.children.length) continue;
        const firstMesh = child.children[0] as T.Mesh | undefined;
        const clonePiece = firstMesh?.userData?.piece as Piece | undefined;
        if (!clonePiece || clonePiece.label !== "Kanepe") continue;

        const src = assetBySourceId.get(sourceId(clonePiece));
        if (!src) continue;

        // Hide the low-poly clone mesh and disable its raycast so it never ghost-blocks clicks
        for (const oldMesh of child.children) {
          oldMesh.visible = false;
          oldMesh.raycast = () => {};
        }
        const enhanced = src.asset.makeGroup(clonePiece);
        enhanced.rotation.z = src.baseYaw;
        child.add(enhanced);
        enhancedClones.add(child);
        app.redraw();
      }
    }
  }

  function scan() {
    if (disposed) return;
    for (const child of scene.children) {
      if (!(child instanceof T.Group)) continue;
      const unit = identifyZoneUnit(child, processedUnits, app);
      if (unit !== null) {
        processedUnits.add(unit);
        zoneByUnit.set(unit, child);
        enhanceUnit(unit, child);
      }
    }
    syncClones();
  }

  function syncTransforms() {
    if (disposed) return;
    let changed = false;

    // Detect newly loaded apartment zones (e.g. when walking/switching apartments)
    if (processedUnits.size < 6) {
      for (const child of scene.children) {
        if (!(child instanceof T.Group)) continue;
        const unit = identifyZoneUnit(child, processedUnits, app);
        if (unit !== null) {
          processedUnits.add(unit);
          zoneByUnit.set(unit, child);
          enhanceUnit(unit, child);
          changed = true;
        }
      }
    }

    syncClones();

    // Sync position, rotation, rug-grounding Z, and visibility for mounted sofas in visible zones
    for (const entry of mountedSofas.values()) {
      if (!entry.zone.visible) continue;
      const m = app.editor.position(entry.piece);
      const posAttr = entry.zoneMesh.geometry.attributes.position as T.BufferAttribute;
      const rawZ = posAttr.getZ(entry.sentinelVertex);
      const isHidden = rawZ < -10;
      const zDelta = !isHidden && entry.sentinelBaseZ > -10 ? rawZ - entry.sentinelBaseZ : 0;
      const z = entry.piece.center[2] + zDelta;
      const rot = entry.baseYaw + radians(m[3]);
      const key = `${isHidden ? 0 : 1}|${m[0].toFixed(4)}|${m[1].toFixed(4)}|${z.toFixed(4)}|${m[3]}`;
      if (key !== entry.lastKey) {
        entry.lastKey = key;
        entry.group.visible = !isHidden;
        entry.group.position.set(m[0], m[1], isHidden ? -500 : z);
        entry.group.rotation.z = rot;
        changed = true;
      }
    }

    if (changed) app.redraw();
    rafId = requestAnimationFrame(syncTransforms);
  }

  scan();
  rafId = requestAnimationFrame(syncTransforms);

  return {
    scan,
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      for (const entry of mountedSofas.values()) {
        entry.zone.remove(entry.group);
        const idxAttr = entry.zoneMesh.geometry.index;
        if (idxAttr) {
          (idxAttr.array as Uint32Array).set(entry.indexBackup, entry.indexStart);
          idxAttr.needsUpdate = true;
        }
        entry.asset.dispose();
      }
      mountedSofas.clear();
      assetBySourceId.clear();
      processedUnits.clear();
      zoneByUnit.clear();
      app.redraw();
    },
  };
}
