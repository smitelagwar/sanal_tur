"use client";

import * as T from "three/src/Three.js";
import type { Tour } from "./tour";
import { items as catalogItems, radians, walls, type Piece } from "./layout-data";
import { roomAt } from "@/lib/canli-tur/validate";
import {
  add3,
  buildDimensionTicks,
  buildSurfaceShapePoints,
  computeElevation,
  computeMeasurement,
  normalize3,
  pickBadgeAnchors,
  pickItemAlongRay,
  segmentLaserHits,
  sliceHorizontalPlaneTriangles,
  sliceVerticalPlaneTriangles,
  sweep2DSegments,
  wallTextScaleMultiplier,
  type DrawShapeKind,
  type LaserRaySample,
  type LevelLaserState,
  type SoloLaserItem,
  type SurfaceKind,
  type Vec3,
  type WallTextScale,
} from "@/lib/sanal-tur/laser-math";

export type SurfacePick = {
  world: Vec3;
  normal: Vec3;
  surface: SurfaceKind;
  floorZ: number;
  elevationCm: number;
  roomId: number;
  unit: number;
  faceKey?: string;
  objectId?: string;
  objectLabel?: string;
};

export type HoverPreviewState = {
  pick: SurfacePick;
  color: string;
  showDropLine: boolean;
  measureFrom?: SurfacePick | null;
  drawFrom?: SurfacePick | null;
  drawShape?: DrawShapeKind;
  penPoints?: Vec3[];
};

export type LiveLaserPin = {
  world: Vec3;
  normal: Vec3;
  surface: SurfaceKind;
  floorZ: number;
  elevationCm: number;
  roomId: number;
  unit: number;
  label: string;
  objectId?: string;
  objectLabel?: string;
  faceKey?: string;
};

function markTree(obj: T.Object3D) {
  obj.userData.mark = true;
  obj.traverse((child) => {
    child.userData.mark = true;
  });
}

function tagItemId(obj: T.Object3D, itemId: string) {
  obj.userData.laserItemId = itemId;
  obj.traverse((child) => {
    child.userData.laserItemId = itemId;
  });
}

function getItemId(obj: T.Object3D | null): string | null {
  let cur = obj;
  while (cur) {
    if (typeof cur.userData?.laserItemId === "string") {
      return cur.userData.laserItemId;
    }
    cur = cur.parent;
  }
  return null;
}

// Shared lightweight unit geometries (reused across all markers, never disposed per redraw)
const SHARED_RING_GEO = new T.RingGeometry(0.68, 1, 20);
SHARED_RING_GEO.userData.shared = true;
const SHARED_DOT_GEO = new T.SphereGeometry(0.32, 10, 8);
SHARED_DOT_GEO.userData.shared = true;
const SHARED_BASE_RING_GEO = new T.RingGeometry(0.022, 0.042, 18);
SHARED_BASE_RING_GEO.userData.shared = true;

function disposeGroup(group: T.Group) {
  while (group.children.length > 0) {
    const child = group.children[group.children.length - 1];
    group.remove(child);
    child.traverse((node) => {
      if (node instanceof T.Mesh || node instanceof T.Line || node instanceof T.LineSegments) {
        if (node.geometry && !node.geometry.userData?.shared) {
          node.geometry.dispose();
        }
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (!m) continue;
          const map = (m as { map?: T.Texture }).map;
          if (map) map.dispose();
          m.dispose();
        }
      } else if (node instanceof T.Sprite) {
        node.material.map?.dispose();
        node.material.dispose();
      }
    });
  }
}

/**
 * Compact, auto-width pill strictly for numeric readouts (e.g. "226,3 cm" or "+110 cm").
 * Never renders clunky system codes like Ç-01 or N-01.
 */
function makeCompactPillSprite(
  label: string,
  accent: string,
  scaleFactor = 1,
): T.Sprite {
  const canvas = document.createElement("canvas");
  const measureCtx = canvas.getContext("2d")!;
  const font = "700 28px system-ui, -apple-system, sans-serif";
  measureCtx.font = font;
  const textW = Math.ceil(measureCtx.measureText(label).width);
  const padX = 22;
  const w = Math.max(96, Math.min(460, textW + padX * 2));
  const h = 54;
  canvas.width = w;
  canvas.height = h;

  const ctx = canvas.getContext("2d")!;
  const r = 14;
  ctx.fillStyle = "rgba(12, 16, 20, 0.88)";
  ctx.beginPath();
  ctx.roundRect(3, 3, w - 6, h - 6, r);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(3, 3, w - 6, h - 6, r);
  ctx.stroke();

  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(label, w / 2, h / 2 + 1, w - 24);

  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: texture,
      depthTest: true,
      depthWrite: false,
      transparent: true,
    }),
  );
  const worldH = 0.105 * scaleFactor;
  const worldW = worldH * (w / h);
  sprite.scale.set(worldW, worldH, 1);
  sprite.renderOrder = 30;
  markTree(sprite);
  return sprite;
}

/**
 * Wraps user note text cleanly into up to 4 readable lines for direct wall writing.
 */
function wrapWallLines(text: string, maxChars = 24, maxLines = 4): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxChars);
    } else if ((current + " " + word).length <= maxChars) {
      current += " " + word;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = lines[lines.length - 1].slice(0, maxChars - 1) + "…";
        return lines;
      }
      current = word.slice(0, maxChars);
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines.length > 0 ? lines : [text.trim().slice(0, maxChars)];
}

/**
 * Renders clean, boxless marker text directly onto a wall surface (flush with wall normal)
 * or as a crisp floating text label on horizontal floors/ceilings — zero black box, zero code!
 */
function addWallText(
  group: T.Group,
  text: string,
  world: Vec3,
  normal: Vec3,
  inkHex: string,
  highlighted = false,
  textScale?: WallTextScale,
) {
  const lines = wrapWallLines(text, 24, 4);
  const font = "700 60px system-ui, -apple-system, sans-serif";
  const lineHeight = 74;
  const padX = 28;
  const padY = 20;

  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = font;
  let maxW = 0;
  for (const line of lines) {
    maxW = Math.max(maxW, Math.ceil(probe.measureText(line).width));
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(128, Math.min(960, maxW + padX * 2));
  canvas.height = lines.length * lineHeight + padY * 2;
  const ctx = canvas.getContext("2d")!;

  if (highlighted) {
    // Subtle translucent selection frame ONLY while actively selected
    ctx.fillStyle = "rgba(233, 215, 186, 0.22)";
    ctx.strokeStyle = "rgba(233, 215, 186, 0.95)";
    ctx.lineWidth = 6;
    ctx.setLineDash([14, 8]);
    ctx.beginPath();
    ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 18);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  // Clean high-contrast halo so wall writing stays razor-sharp on light plaster & dark wood/doors
  for (let i = 0; i < lines.length; i++) {
    const y = padY + lineHeight * (i + 0.5);
    ctx.strokeStyle = highlighted
      ? "rgba(254, 249, 231, 0.98)"
      : "rgba(255, 255, 255, 0.96)";
    ctx.lineWidth = highlighted ? 12 : 10;
    ctx.strokeText(lines[i], canvas.width / 2, y, canvas.width - padX);
    ctx.fillStyle = inkHex;
    ctx.fillText(lines[i], canvas.width / 2, y, canvas.width - padX);
  }

  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;

  // Crisp architectural wall writing scaled cleanly by user preference (S / M / L)
  const scaleMul = wallTextScaleMultiplier(textScale);
  const lineWorldH = (highlighted ? 0.125 : 0.115) * scaleMul;
  const worldH = (canvas.height / lineHeight) * lineWorldH;
  const worldW = worldH * (canvas.width / canvas.height);

  const n = new T.Vector3(normal[0], normal[1], normal[2]).normalize();
  const isVerticalSurface = Math.abs(n.z) <= 0.85;

  if (isVerticalSurface) {
    // Flush upright plane directly on the wall surface — right = normalize(worldUp × normal)
    const worldUp = new T.Vector3(0, 0, 1);
    const right = new T.Vector3().crossVectors(worldUp, n).normalize();
    const up = new T.Vector3().crossVectors(n, right).normalize();
    const basis = new T.Matrix4().makeBasis(right, up, n);

    const geo = new T.PlaneGeometry(worldW, worldH);
    const mat = new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(
      world[0] + n.x * 0.022,
      world[1] + n.y * 0.022,
      world[2] + n.z * 0.022,
    );
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.renderOrder = 25;
    markTree(mesh);
    group.add(mesh);
  } else {
    // Horizontal floor/ceiling fallback: clean boxless sprite slightly above/below surface
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: true,
        depthWrite: false,
      }),
    );
    sprite.position.set(
      world[0] + n.x * 0.12,
      world[1] + n.y * 0.12,
      world[2] + n.z * 0.12,
    );
    sprite.scale.set(worldW, worldH, 1);
    sprite.renderOrder = 30;
    markTree(sprite);
    group.add(sprite);
  }
}

/**
 * Merges one or more 3D polylines into a single BufferGeometry of two orthogonal
 * crossed volumetric beam ribbons per segment (1 draw call total, 3D visible from all angles).
 */
function addBatchedPolylines(
  group: T.Group,
  polylines: Vec3[][],
  halfWidth: number,
  color: number,
  opacity = 1,
  additive = false,
  offsetNormal?: Vec3,
  offsetDist = 0.009,
) {
  const ox = offsetNormal ? offsetNormal[0] * offsetDist : 0;
  const oy = offsetNormal ? offsetNormal[1] * offsetDist : 0;
  const oz = offsetNormal ? offsetNormal[2] * offsetDist : 0;

  const positions: number[] = [];
  const aVec = new T.Vector3();
  const bVec = new T.Vector3();
  const dir = new T.Vector3();
  const ref = new T.Vector3();
  const u = new T.Vector3();
  const v = new T.Vector3();

  const pushQuad = (p0: T.Vector3, p1: T.Vector3, axis: T.Vector3) => {
    const ax = axis.x * halfWidth;
    const ay = axis.y * halfWidth;
    const az = axis.z * halfWidth;
    const x0 = p0.x - ax, y0 = p0.y - ay, z0 = p0.z - az;
    const x1 = p0.x + ax, y1 = p0.y + ay, z1 = p0.z + az;
    const x2 = p1.x + ax, y2 = p1.y + ay, z2 = p1.z + az;
    const x3 = p1.x - ax, y3 = p1.y - ay, z3 = p1.z - az;
    positions.push(
      x0, y0, z0, x1, y1, z1, x2, y2, z2,
      x0, y0, z0, x2, y2, z2, x3, y3, z3,
    );
  };

  for (const line of polylines) {
    if (line.length < 2) continue;
    for (let i = 1; i < line.length; i++) {
      const p0 = line[i - 1];
      const p1 = line[i];
      aVec.set(p0[0] + ox, p0[1] + oy, p0[2] + oz);
      bVec.set(p1[0] + ox, p1[1] + oy, p1[2] + oz);
      dir.subVectors(bVec, aVec);
      const len = dir.length();
      if (len < 0.0015) continue;
      dir.multiplyScalar(1 / len);

      if (Math.abs(dir.z) < 0.9) ref.set(0, 0, 1);
      else ref.set(1, 0, 0);

      u.crossVectors(dir, ref).normalize();
      v.crossVectors(dir, u).normalize();

      pushQuad(aVec, bVec, u);
      pushQuad(aVec, bVec, v);
    }
  }

  if (positions.length === 0) return;

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.computeBoundingSphere();

  const mat = new T.MeshBasicMaterial({
    color,
    side: T.DoubleSide,
    transparent: opacity < 1 || additive,
    opacity,
    depthWrite: !additive && opacity >= 0.95,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = additive ? 18 : 16;
  markTree(mesh);
  group.add(mesh);
}

function addPolylineTube(
  group: T.Group,
  points: Vec3[],
  radius: number,
  color: number,
  opacity = 1,
  additive = false,
  offsetNormal?: Vec3,
  offsetDist = 0.009,
) {
  addBatchedPolylines(
    group,
    [points],
    radius,
    color,
    opacity,
    additive,
    offsetNormal,
    offsetDist,
  );
}

function addSurfaceReticle(
  group: T.Group,
  world: Vec3,
  normal: Vec3,
  color: number,
  radius = 0.045,
  selected = false,
) {
  const n = new T.Vector3(normal[0], normal[1], normal[2]).normalize();
  const pos = new T.Vector3(world[0], world[1], world[2]).addScaledVector(n, 0.009);

  if (selected) {
    const haloMat = new T.MeshBasicMaterial({
      color: 0xe9d7ba,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const halo = new T.Mesh(SHARED_RING_GEO, haloMat);
    halo.scale.setScalar(radius * 1.65);
    halo.position.copy(pos).addScaledVector(n, 0.002);
    halo.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), n);
    halo.renderOrder = 19;
    markTree(halo);
    group.add(halo);
  }

  const ringMat = new T.MeshBasicMaterial({
    color,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const ring = new T.Mesh(SHARED_RING_GEO, ringMat);
  ring.scale.setScalar(radius);
  ring.position.copy(pos);
  ring.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), n);
  ring.renderOrder = 20;
  markTree(ring);
  group.add(ring);

  const dotMat = new T.MeshBasicMaterial({ color });
  const dot = new T.Mesh(SHARED_DOT_GEO, dotMat);
  dot.scale.setScalar(radius);
  dot.position.copy(pos);
  dot.renderOrder = 21;
  markTree(dot);
  group.add(dot);
}

function addDropLine(
  group: T.Group,
  world: Vec3,
  floorZ: number,
  normal: Vec3,
  color: number,
  accentHex: string,
  badgeText?: string,
) {
  const elev = computeElevation(world, floorZ);
  if (elev.heightM < 0.015) return;
  const pull = new T.Vector3(normal[0], normal[1], 0);
  if (pull.lengthSq() > 0.01) pull.normalize().multiplyScalar(0.018);

  const bottom: Vec3 = [world[0] + pull.x, world[1] + pull.y, floorZ + 0.005];
  const top: Vec3 = [world[0] + pull.x, world[1] + pull.y, world[2]];

  // Plumb line
  addPolylineTube(group, [bottom, top], 0.0032, color, 0.92, false);

  // Floor base disc (reuses shared geometry)
  const baseMat = new T.MeshBasicMaterial({
    color,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const baseRing = new T.Mesh(SHARED_BASE_RING_GEO, baseMat);
  baseRing.position.set(bottom[0], bottom[1], floorZ + 0.007);
  baseRing.renderOrder = 19;
  markTree(baseRing);
  group.add(baseRing);

  if (badgeText) {
    const sprite = makeCompactPillSprite(badgeText, accentHex, 0.9);
    const midZ = floorZ + elev.heightM * 0.55;
    sprite.position.set(
      top[0] + pull.x * 2.5,
      top[1] + pull.y * 2.5,
      Math.max(floorZ + 0.16, Math.min(2.65, midZ)),
    );
    group.add(sprite);
  }
}

export function findPieceAtPoint(
  app: Tour,
  unit: number,
  world: Vec3,
  hitObject?: T.Object3D,
): Piece | undefined {
  // 1. Direct userData.piece (e.g. enhanced sofas or explicitly tagged meshes)
  let cur: T.Object3D | null = hitObject ?? null;
  while (cur) {
    if (cur.userData?.piece) return cur.userData.piece as Piece;
    cur = cur.parent;
  }

  // 2. Match against known furniture AABBs in the active apartment unit
  let best: Piece | undefined;
  let bestVolume = Infinity;
  const tol = 0.045;
  for (const p of catalogItems) {
    if (p.unit !== unit) continue;
    const pos = app.editor.position(p);
    if (!pos) continue;
    const [cx, cy, cz, deg] = pos;
    const angle = -radians(deg);
    const dx = world[0] - cx;
    const dy = world[1] - cy;
    const lx = dx * Math.cos(angle) - dy * Math.sin(angle);
    const ly = dx * Math.sin(angle) + dy * Math.cos(angle);
    const hx = p.size[0] * 0.5 + tol;
    const hy = p.size[1] * 0.5 + tol;
    const minZ = cz - tol;
    const maxZ = cz + p.size[2] + tol;
    if (
      Math.abs(lx) <= hx &&
      Math.abs(ly) <= hy &&
      world[2] >= minZ &&
      world[2] <= maxZ
    ) {
      const vol = p.size[0] * p.size[1] * p.size[2];
      if (vol < bestVolume) {
        bestVolume = vol;
        best = p;
      }
    }
  }
  return best;
}

function isSkyMesh(mesh: T.Mesh): boolean {
  const geo = mesh.geometry;
  if (!geo) return false;
  if (geo.type === "SphereGeometry") {
    const params = (geo as unknown as { parameters?: { radius?: number } }).parameters;
    if (params && typeof params.radius === "number" && params.radius > 30) {
      return true;
    }
  }
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  if (geo.boundingSphere && geo.boundingSphere.radius > 30) {
    return true;
  }
  return false;
}

function getAncestorPiece(obj: T.Object3D): Piece | undefined {
  let cur: T.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.piece) return cur.userData.piece as Piece;
    cur = cur.parent;
  }
  return undefined;
}

function estimateMeshTris(mesh: T.Mesh): number {
  const geo = mesh.geometry;
  if (!geo) return 0;
  if (geo.index) return geo.index.count / 3;
  const pos = geo.getAttribute("position");
  return pos ? pos.count / 3 : 0;
}

function pushBoxTriangles(box: T.Box3, out: number[]) {
  const { min, max } = box;
  const x0 = min.x, y0 = min.y, z0 = min.z;
  const x1 = max.x, y1 = max.y, z1 = max.z;
  // 6 faces * 2 triangles = 12 triangles
  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    out.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };
  // -Z / +Z
  pushQuad(x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0);
  pushQuad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
  // -Y / +Y
  pushQuad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
  pushQuad(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1);
  // -X / +X
  pushQuad(x0, y0, z0, x0, y1, z0, x0, y1, z1, x0, y0, z1);
  pushQuad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1);
}

type CachedMesh = {
  mesh: T.Mesh;
  box: T.Box3;
  highPolyPiece?: Piece;
};

export class LaserEngine {
  private app: Tour;
  private canvas: HTMLCanvasElement;
  private root: T.Group;
  private levelGroup: T.Group;
  private itemsGroup: T.Group;
  private previewGroup: T.Group;
  private liveLaserGroup: T.Group;
  private raycaster = new T.Raycaster();
  private ndc = new T.Vector2();
  private meshCache: CachedMesh[] = [];
  private meshCacheAt = 0;
  private triCache: Float32Array | null = null;
  private triCacheAt = 0;
  private triCacheOrigin: [number, number] | null = null;

  constructor(app: Tour, canvas: HTMLCanvasElement) {
    this.app = app;
    this.canvas = canvas;
    this.root = new T.Group();
    this.root.name = "selvi-laser-engine";
    this.levelGroup = new T.Group();
    this.itemsGroup = new T.Group();
    this.previewGroup = new T.Group();
    this.liveLaserGroup = new T.Group();
    this.root.add(this.levelGroup, this.itemsGroup, this.previewGroup, this.liveLaserGroup);
    markTree(this.root);
    app.projection().scene.add(this.root);
  }

  invalidateCache() {
    this.meshCacheAt = 0;
    this.triCacheAt = 0;
    this.triCacheOrigin = null;
  }

  private getSceneMeshes(force = false): CachedMesh[] {
    const now = performance.now();
    if (!force && this.meshCache.length > 0 && now - this.meshCacheAt < 30000) {
      return this.meshCache;
    }
    const { scene } = this.app.projection();
    scene.updateMatrixWorld(true);

    const list: CachedMesh[] = [];
    const pieceBoxes = new Map<string, { piece: Piece; mesh: T.Mesh; box: T.Box3 }>();

    scene.traverseVisible((o) => {
      if (!(o instanceof T.Mesh)) return;
      if (o.userData.mark) return;
      if (isSkyMesh(o)) return;
      let p = o.parent;
      while (p) {
        if (p.userData.mark) return;
        p = p.parent;
      }
      const geo = o.geometry;
      if (!geo) return;
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (!geo.boundingBox) return;
      const worldBox = geo.boundingBox.clone().applyMatrix4(o.matrixWorld);

      const piece = getAncestorPiece(o);
      if (piece && estimateMeshTris(o) > 400) {
        const existing = pieceBoxes.get(piece.id);
        if (existing) {
          existing.box.union(worldBox);
        } else {
          pieceBoxes.set(piece.id, { piece, mesh: o, box: worldBox });
        }
        return;
      }

      list.push({ mesh: o, box: worldBox });
    });

    for (const entry of pieceBoxes.values()) {
      list.push({
        mesh: entry.mesh,
        box: entry.box,
        highPolyPiece: entry.piece,
      });
    }

    this.meshCache = list;
    this.meshCacheAt = now;
    return list;
  }

  private getTriangleBuffer(ox: number, oy: number, force = false): Float32Array {
    const now = performance.now();
    if (
      !force &&
      this.triCache &&
      this.triCacheOrigin &&
      now - this.triCacheAt < 30000 &&
      Math.hypot(ox - this.triCacheOrigin[0], oy - this.triCacheOrigin[1]) < 4.5
    ) {
      return this.triCache;
    }
    const entries = this.getSceneMeshes(force);
    const out: number[] = [];
    const v0 = new T.Vector3();
    const v1 = new T.Vector3();
    const v2 = new T.Vector3();
    const cullR = 12.5;
    const minX = ox - cullR;
    const maxX = ox + cullR;
    const minY = oy - cullR;
    const maxY = oy + cullR;

    for (const entry of entries) {
      const b = entry.box;
      if (b.max.x < minX || b.min.x > maxX || b.max.y < minY || b.min.y > maxY) {
        continue;
      }
      if (entry.highPolyPiece) {
        pushBoxTriangles(entry.box, out);
        continue;
      }
      const geo = entry.mesh.geometry;
      const pos = geo.getAttribute("position");
      if (!pos) continue;
      const mat = entry.mesh.matrixWorld;
      const index = geo.index;

      if (index) {
        const arr = index.array;
        for (let i = 0; i + 2 < arr.length; i += 3) {
          v0.fromBufferAttribute(pos, arr[i]).applyMatrix4(mat);
          v1.fromBufferAttribute(pos, arr[i + 1]).applyMatrix4(mat);
          v2.fromBufferAttribute(pos, arr[i + 2]).applyMatrix4(mat);
          if (
            Math.max(v0.x, v1.x, v2.x) < minX ||
            Math.min(v0.x, v1.x, v2.x) > maxX ||
            Math.max(v0.y, v1.y, v2.y) < minY ||
            Math.min(v0.y, v1.y, v2.y) > maxY
          ) {
            continue;
          }
          out.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
        }
      } else {
        for (let i = 0; i + 2 < pos.count; i += 3) {
          v0.fromBufferAttribute(pos, i).applyMatrix4(mat);
          v1.fromBufferAttribute(pos, i + 1).applyMatrix4(mat);
          v2.fromBufferAttribute(pos, i + 2).applyMatrix4(mat);
          if (
            Math.max(v0.x, v1.x, v2.x) < minX ||
            Math.min(v0.x, v1.x, v2.x) > maxX ||
            Math.max(v0.y, v1.y, v2.y) < minY ||
            Math.min(v0.y, v1.y, v2.y) > maxY
          ) {
            continue;
          }
          out.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
        }
      }
    }

    this.triCache = new Float32Array(out);
    this.triCacheAt = now;
    this.triCacheOrigin = [ox, oy];
    return this.triCache;
  }

  sampleFloorZ(x: number, y: number, refZ = 1.0): number {
    const entries = this.getSceneMeshes();
    const candidates: T.Mesh[] = [];
    for (const e of entries) {
      if (e.highPolyPiece) continue;
      const b = e.box;
      // Skip tall merged walls/columns — only raycast thin floor/slab meshes near Z=0!
      if (b.max.z < -0.08 || b.min.z > 0.12 || b.max.z - b.min.z > 0.35) continue;
      if (x < b.min.x - 0.02 || x > b.max.x + 0.02 || y < b.min.y - 0.02 || y > b.max.y + 0.02) {
        continue;
      }
      candidates.push(e.mesh);
    }
    if (candidates.length === 0) return 0;

    this.raycaster.near = 0.01;
    this.raycaster.far = 3.2;
    this.raycaster.set(
      new T.Vector3(x, y, Math.max(0.35, Math.min(1.2, refZ))),
      new T.Vector3(0, 0, -1),
    );
    const hits = this.raycaster.intersectObjects(candidates, false);
    let lowest = Infinity;
    for (const h of hits) {
      if (h.point.z >= -0.06 && h.point.z <= 0.06 && h.point.z < lowest) {
        lowest = h.point.z;
      }
    }
    return Number.isFinite(lowest) ? lowest : 0;
  }

  pickSurface(clientX: number, clientY: number): SurfacePick | null {
    const { camera } = this.app.projection();
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const w = Math.min(r.width, r.height * camera.aspect);
    const h = w / camera.aspect;
    this.ndc.set(
      ((clientX - r.left - r.width / 2) * 2) / w,
      ((r.top + r.height / 2 - clientY) * 2) / h,
    );
    if (Math.max(Math.abs(this.ndc.x), Math.abs(this.ndc.y)) > 1) return null;

    this.raycaster.near = 0.02;
    this.raycaster.far = 42;
    this.raycaster.setFromCamera(this.ndc, camera);

    const entries = this.getSceneMeshes();
    const ray = this.raycaster.ray;
    const regularMeshes: T.Mesh[] = [];
    let bestBoxHit: { dist: number; point: T.Vector3; normal: T.Vector3; piece: Piece; mesh: T.Mesh } | null = null;
    const tmpHit = new T.Vector3();

    for (const entry of entries) {
      if (!ray.intersectsBox(entry.box)) continue;
      if (entry.highPolyPiece) {
        const hitPt = ray.intersectBox(entry.box, tmpHit);
        if (hitPt) {
          const dist = ray.origin.distanceTo(hitPt);
          if (dist >= 0.02 && dist <= 38 && (!bestBoxHit || dist < bestBoxHit.dist)) {
            const b = entry.box;
            const eps = 0.015;
            const n = new T.Vector3(0, 0, 1);
            if (Math.abs(hitPt.x - b.min.x) < eps) n.set(-1, 0, 0);
            else if (Math.abs(hitPt.x - b.max.x) < eps) n.set(1, 0, 0);
            else if (Math.abs(hitPt.y - b.min.y) < eps) n.set(0, -1, 0);
            else if (Math.abs(hitPt.y - b.max.y) < eps) n.set(0, 1, 0);
            else if (Math.abs(hitPt.z - b.min.z) < eps) n.set(0, 0, -1);
            else n.set(0, 0, 1);
            bestBoxHit = {
              dist,
              point: hitPt.clone(),
              normal: n,
              piece: entry.highPolyPiece,
              mesh: entry.mesh,
            };
          }
        }
      } else {
        regularMeshes.push(entry.mesh);
      }
    }

    const meshHit = regularMeshes.length > 0 ? this.raycaster.intersectObjects(regularMeshes, false)[0] : undefined;
    const useBox =
      bestBoxHit !== null &&
      (!meshHit || bestBoxHit.dist < meshHit.distance);

    if (!useBox && (!meshHit || meshHit.distance > 38)) return null;

    const rayDir = ray.direction;
    let world: Vec3;
    const nVec = new T.Vector3(0, 0, 1);
    let hitObject: T.Object3D;
    let directPiece: Piece | undefined;

    if (useBox && bestBoxHit) {
      world = [bestBoxHit.point.x, bestBoxHit.point.y, bestBoxHit.point.z];
      nVec.copy(bestBoxHit.normal);
      if (nVec.dot(rayDir) > 0) nVec.negate();
      hitObject = bestBoxHit.mesh;
      directPiece = bestBoxHit.piece;
    } else if (meshHit) {
      world = [meshHit.point.x, meshHit.point.y, meshHit.point.z];
      if (meshHit.face) {
        const normalMat = new T.Matrix3().getNormalMatrix(meshHit.object.matrixWorld);
        nVec.copy(meshHit.face.normal).applyMatrix3(normalMat).normalize();
        if (nVec.dot(rayDir) > 0) nVec.negate();
      } else {
        nVec.copy(rayDir).negate().normalize();
      }
      hitObject = meshHit.object;
    } else {
      return null;
    }

    const cam = this.app.cameraState();
    const hitRoom =
      roomAt(world[0] + nVec.x * 0.08, world[1] + nVec.y * 0.08) ||
      roomAt(world[0], world[1]) ||
      cam.roomId;

    const floorZ = this.sampleFloorZ(
      world[0] + nVec.x * 0.15,
      world[1] + nVec.y * 0.15,
      Math.min(1.1, world[2] + 0.15),
    );
    const elev = computeElevation(world, floorZ);

    // 1. Check furniture / object match first
    const piece = directPiece ?? findPieceAtPoint(this.app, cam.unit, world, hitObject);
    if (piece) {
      return {
        world,
        normal: [nVec.x, nVec.y, nVec.z],
        surface: "object",
        floorZ,
        elevationCm: elev.heightCm,
        roomId: hitRoom,
        unit: piece.unit,
        objectId: piece.id,
        objectLabel: piece.label,
        faceKey: `object/${piece.id}`,
      };
    }

    // 2. Check exact architectural wall snap (compatible with Canlı Tur validator)
    for (const b of walls) {
      if (!world.every((v, i) => v >= b[i] - 0.025 && v <= b[i + 3] + 0.025)) continue;
      for (const axis of [0, 1] as const) {
        for (const sign of [-1, 1] as const) {
          const plane = b[axis + (sign > 0 ? 3 : 0)];
          if (
            Math.abs(world[axis] - plane) > 0.025 ||
            rayDir.getComponent(axis) * sign >= 0
          ) {
            continue;
          }
          const snapped: Vec3 = [
            Math.max(b[0], Math.min(b[3], world[0])),
            Math.max(b[1], Math.min(b[4], world[1])),
            Math.max(b[2], Math.min(b[5], world[2])),
          ];
          snapped[axis] = plane;
          const wallNormal: Vec3 = [0, 0, 0];
          wallNormal[axis] = sign;
          const faceKey = `${b.join(",")}/${axis ? "y" : "x"}${sign > 0 ? "+" : "-"}`;
          return {
            world: snapped,
            normal: wallNormal,
            surface: "wall",
            floorZ,
            elevationCm: computeElevation(snapped, floorZ).heightCm,
            roomId: hitRoom,
            unit: cam.unit,
            faceKey,
          };
        }
      }
    }

    // 3. Classify floor / ceiling / wall (including beams & columns)
    let surface: SurfaceKind = "wall";
    let finalNormal: Vec3 = [nVec.x, nVec.y, nVec.z];
    let faceKey = `wall/${hitRoom}`;

    if (nVec.z > 0.6 && world[2] < 0.35) {
      surface = "floor";
      finalNormal = [0, 0, 1];
      faceKey = `floor/${hitRoom}`;
    } else if (nVec.z < -0.55 && world[2] > 1.9) {
      surface = "ceiling";
      finalNormal = [0, 0, -1];
      faceKey = `ceiling/${hitRoom}`;
    } else if (Math.abs(nVec.z) >= 0.6 && world[2] > 1.9) {
      surface = "ceiling";
      finalNormal = [0, 0, -1];
      faceKey = `ceiling/${hitRoom}`;
    } else if (Math.abs(nVec.z) >= 0.6 && world[2] < 0.35) {
      surface = "floor";
      finalNormal = [0, 0, 1];
      faceKey = `floor/${hitRoom}`;
    }

    return {
      world,
      normal: finalNormal,
      surface,
      floorZ,
      elevationCm: elev.heightCm,
      roomId: hitRoom,
      unit: cam.unit,
      faceKey,
    };
  }

  /**
   * Picks an existing 3D wall note, pin, drawing, or measurement directly under (clientX, clientY).
   * Combines direct Three.js mesh/sprite hit-testing with a forgiving ray-distance fallback,
   * while rejecting items hidden behind closer walls.
   */
  pickItem(
    clientX: number,
    clientY: number,
    items: SoloLaserItem[],
    activeUnit: number,
  ): string | null {
    if (this.itemsGroup.children.length === 0) return null;
    const { camera } = this.app.projection();
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const w = Math.min(r.width, r.height * camera.aspect);
    const h = w / camera.aspect;
    this.ndc.set(
      ((clientX - r.left - r.width / 2) * 2) / w,
      ((r.top + r.height / 2 - clientY) * 2) / h,
    );
    if (Math.max(Math.abs(this.ndc.x), Math.abs(this.ndc.y)) > 1) return null;

    this.raycaster.near = 0.02;
    this.raycaster.far = 42;
    this.raycaster.setFromCamera(this.ndc, camera);
    this.itemsGroup.updateMatrixWorld(true);

    // Measure distance to nearest architectural surface so items behind a wall cannot be clicked through it
    const ray = this.raycaster.ray;
    const entries = this.getSceneMeshes();
    const regularMeshes: T.Mesh[] = [];
    let maxRayDist = 38;
    const tmpHit = new T.Vector3();
    for (const entry of entries) {
      if (!ray.intersectsBox(entry.box)) continue;
      if (entry.highPolyPiece) {
        const hitPt = ray.intersectBox(entry.box, tmpHit);
        if (hitPt) {
          const d = ray.origin.distanceTo(hitPt);
          if (d >= 0.02 && d < maxRayDist) maxRayDist = d;
        }
      } else {
        regularMeshes.push(entry.mesh);
      }
    }
    if (regularMeshes.length > 0) {
      const surfHits = this.raycaster.intersectObjects(regularMeshes, false);
      if (surfHits.length > 0 && surfHits[0].distance < maxRayDist) {
        maxRayDist = surfHits[0].distance;
      }
    }

    // 1. Direct mesh/sprite hit against rendered 3D items (exact hit on wide wall text planes & pills)
    const directHits = this.raycaster.intersectObjects(this.itemsGroup.children, true);
    for (const hit of directHits) {
      if (hit.distance > maxRayDist + 0.25) continue;
      const id = getItemId(hit.object);
      if (id) return id;
    }

    // 2. Forgiving ray-to-point/segment fallback for small pins and thin drawings
    const origin: Vec3 = [ray.origin.x, ray.origin.y, ray.origin.z];
    const dir: Vec3 = [ray.direction.x, ray.direction.y, ray.direction.z];
    const picked = pickItemAlongRay(items, activeUnit, origin, dir, maxRayDist);
    return picked ? picked.id : null;
  }

  setLevelLaser(state: LevelLaserState | null) {
    disposeGroup(this.levelGroup);
    if (!state || state.mode === "off") {
      this.app.redraw();
      return;
    }

    const [ox, oy, oz] = state.origin;
    const tris = this.getTriangleBuffer(ox, oy);
    const isGreen = state.color === "green";
    const coreHex = isGreen ? 0x39ff6a : 0xff2a3c;
    const haloHex = isGreen ? 0x16d94b : 0xff1e2d;
    const accentCss = isGreen ? "#4ade80" : "#fb7185";

    const originVec = new T.Vector3(ox, oy, oz);
    const elev = computeElevation(state.origin, state.floorZ);

    // Compact sleek 360° laser emitter diode marker at origin
    const emitterGroup = new T.Group();
    const outerRing = new T.Mesh(
      new T.TorusGeometry(0.055, 0.0055, 10, 32),
      new T.MeshBasicMaterial({ color: coreHex }),
    );
    const innerDot = new T.Mesh(
      new T.SphereGeometry(0.018, 12, 10),
      new T.MeshBasicMaterial({ color: 0xffffff }),
    );
    emitterGroup.add(outerRing, innerDot);
    emitterGroup.position.copy(originVec);
    emitterGroup.renderOrder = 22;
    markTree(emitterGroup);
    this.levelGroup.add(emitterGroup);

    // Subtle vertical tripod line from emitter to floor so user perceives height immediately
    if (oz - state.floorZ > 0.05) {
      addPolylineTube(
        this.levelGroup,
        [
          [ox, oy, state.floorZ + 0.006],
          [ox, oy, oz],
        ],
        0.0022,
        coreHex,
        0.42,
        false,
      );
    }

    // Horizontal 360° Laser Sweep (fast exact planar triangle slice + 2D radial sweep)
    if (state.mode === "horizontal" || state.mode === "cross") {
      const steps = 216;
      const segs2D = sliceHorizontalPlaneTriangles(tris, oz, ox, oy, 14.8);
      const dists = sweep2DSegments(segs2D, steps, 0.08, 14.2);
      const samples: LaserRaySample[] = new Array(steps);

      for (let i = 0; i < steps; i++) {
        const d = dists[i];
        if (d > 0) {
          const angle = (i / steps) * Math.PI * 2;
          const pulled = Math.max(0.04, d - 0.01);
          samples[i] = {
            point: [ox + Math.cos(angle) * pulled, oy + Math.sin(angle) * pulled, oz],
            valid: true,
            dist: d,
          };
        } else {
          samples[i] = { point: [0, 0, 0], valid: false, dist: 0 };
        }
      }

      const segments = segmentLaserHits(samples, 0.42, true, 0.28);
      addBatchedPolylines(this.levelGroup, segments, 0.0056, coreHex, 1.0, false);
      addBatchedPolylines(this.levelGroup, segments, 0.0135, haloHex, 0.28, true);

      // Place minimal, clean height pills (only "+110 cm", max 2 longest walls — zero clutter!)
      const anchors = pickBadgeAnchors(segments, 1.1, 2);
      for (const anchor of anchors) {
        const sprite = makeCompactPillSprite(elev.shortLabel, accentCss, 0.92);
        const toOrigin = new T.Vector3(
          ox - anchor.point[0],
          oy - anchor.point[1],
          0,
        );
        if (toOrigin.lengthSq() > 0.001) toOrigin.normalize().multiplyScalar(0.18);
        sprite.position.set(
          anchor.point[0] + toOrigin.x,
          anchor.point[1] + toOrigin.y,
          Math.min(2.68, anchor.point[2] + 0.08),
        );
        this.levelGroup.add(sprite);
      }
    }

    // Vertical 360° Plumb Laser Sweep (floor -> wall -> ceiling/beams -> opposite wall)
    if (state.mode === "vertical" || state.mode === "cross") {
      const steps = 144;
      const dirX = Math.sin(state.yaw);
      const dirY = Math.cos(state.yaw);
      const segs2D = sliceVerticalPlaneTriangles(tris, ox, oy, oz, dirX, dirY, 14.8);
      const dists = sweep2DSegments(segs2D, steps, 0.08, 14.2);
      const samples: LaserRaySample[] = new Array(steps);

      for (let i = 0; i < steps; i++) {
        const d = dists[i];
        if (d > 0) {
          const angle = (i / steps) * Math.PI * 2;
          const horiz = Math.cos(angle);
          const vert = Math.sin(angle);
          const pulled = Math.max(0.04, d - 0.01);
          samples[i] = {
            point: [
              ox + dirX * horiz * pulled,
              oy + dirY * horiz * pulled,
              oz + vert * pulled,
            ],
            valid: true,
            dist: d,
          };
        } else {
          samples[i] = { point: [0, 0, 0], valid: false, dist: 0 };
        }
      }

      const vSegments = segmentLaserHits(samples, 0.44, true, 0.3);
      addBatchedPolylines(this.levelGroup, vSegments, 0.0052, coreHex, 0.98, false);
      addBatchedPolylines(this.levelGroup, vSegments, 0.013, haloHex, 0.25, true);
    }

    this.app.redraw();
  }

  setPreview(preview: HoverPreviewState | null) {
    disposeGroup(this.previewGroup);
    if (!preview) {
      this.app.redraw();
      return;
    }

    const colorNum = Number.parseInt(preview.color.replace("#", ""), 16) || 0x38bdf8;
    const { pick } = preview;

    addSurfaceReticle(this.previewGroup, pick.world, pick.normal, colorNum, 0.042);

    if (preview.showDropLine) {
      // Omit hover CanvasTexture sprite allocation — top HUD readout already displays live Kot
      addDropLine(
        this.previewGroup,
        pick.world,
        pick.floorZ,
        pick.normal,
        colorNum,
        preview.color,
      );
    }

    // Live rubber-band 2-point laser distance meter preview (zero CanvasTexture allocation!)
    if (preview.measureFrom) {
      const a = preview.measureFrom;
      const b = pick;
      const nA = a.normal;
      const nB = b.normal;
      const avgN = normalize3(add3(nA, nB));
      const pA: Vec3 = [a.world[0] + nA[0] * 0.012, a.world[1] + nA[1] * 0.012, a.world[2] + nA[2] * 0.012];
      const pB: Vec3 = [b.world[0] + nB[0] * 0.012, b.world[1] + nB[1] * 0.012, b.world[2] + nB[2] * 0.012];

      addSurfaceReticle(this.previewGroup, a.world, nA, colorNum, 0.044);
      addPolylineTube(this.previewGroup, [pA, pB], 0.0042, colorNum, 0.95, false);
      const ticks = buildDimensionTicks(pA, pB, avgN, 0.055);
      for (const tick of ticks) {
        addPolylineTube(this.previewGroup, tick, 0.0036, colorNum, 0.95, false);
      }
    }

    // Live 2-point surface drawing preview (line, arrow, circle, rect)
    if (preview.drawFrom && preview.drawShape && preview.drawShape !== "pen") {
      const pts = buildSurfaceShapePoints(
        preview.drawShape,
        preview.drawFrom.world,
        pick.world,
        preview.drawFrom.normal,
      );
      addSurfaceReticle(this.previewGroup, preview.drawFrom.world, preview.drawFrom.normal, colorNum, 0.036);
      addPolylineTube(this.previewGroup, pts, 0.0042, colorNum, 0.95, false, preview.drawFrom.normal, 0.012);
    }

    // Live freehand pen stroke preview
    if (preview.penPoints && preview.penPoints.length >= 2) {
      addPolylineTube(this.previewGroup, preview.penPoints, 0.0042, colorNum, 0.95, false, pick.normal, 0.012);
    }

    this.app.redraw();
  }

  setLiveLaser(pin: LiveLaserPin | null) {
    disposeGroup(this.liveLaserGroup);
    if (!pin) {
      this.app.redraw();
      return;
    }

    const accent = "#ff4d2e";
    const colorNum = 0xff4d2e;
    addSurfaceReticle(this.liveLaserGroup, pin.world, pin.normal, colorNum, 0.044);

    const pill = makeCompactPillSprite(
      `+${Math.round(pin.elevationCm)} cm`,
      accent,
      0.88,
    );
    pill.position.set(
      pin.world[0] + pin.normal[0] * 0.16,
      pin.world[1] + pin.normal[1] * 0.16,
      Math.min(2.72, pin.world[2] + pin.normal[2] * 0.16 + 0.09),
    );
    this.liveLaserGroup.add(pill);
    this.app.redraw();
  }

  setItems(items: SoloLaserItem[], activeUnit: number, selectedId: string | null) {
    disposeGroup(this.itemsGroup);

    const visible = items.filter((item) => item.unit === activeUnit);
    for (const item of visible) {
      const isSelected = item.id === selectedId;
      const colorHex = item.status === "done" ? "#16a34a" : item.color;
      const colorNum = Number.parseInt(colorHex.replace("#", ""), 16) || 0x38bdf8;
      const scale = isSelected ? 1.12 : 0.96;
      const itemGroup = new T.Group();

      // 1. Measurement: crisp dimension line + ticks + compact distance pill ONLY (no Ö-01 code box!)
      if (item.kind === "measure" && item.points && item.points.length >= 2) {
        const a = item.points[0];
        const b = item.points[item.points.length - 1];
        const m = item.measurement ?? computeMeasurement(a, b, item.floorZ, false);
        const nA = item.normal;
        const nB = item.endNormal ?? item.normal;
        const avgN = normalize3(add3(nA, nB));
        const pA: Vec3 = [a[0] + nA[0] * 0.011, a[1] + nA[1] * 0.011, a[2] + nA[2] * 0.011];
        const pB: Vec3 = [b[0] + nB[0] * 0.011, b[1] + nB[1] * 0.011, b[2] + nB[2] * 0.011];

        if (isSelected) {
          addPolylineTube(itemGroup, [pA, pB], 0.011, 0xe9d7ba, 0.45, false);
        }
        addPolylineTube(itemGroup, [pA, pB], isSelected ? 0.0054 : 0.004, colorNum, 1, false);

        const ticks = buildDimensionTicks(pA, pB, avgN, 0.055);
        for (const tick of ticks) {
          addPolylineTube(itemGroup, tick, 0.0036, colorNum, 1, false);
        }

        const label = item.text.trim()
          ? `${m.summary} · ${item.text.trim().slice(0, 20)}`
          : m.summary;
        const pill = makeCompactPillSprite(
          item.status === "done" ? `✓ ${label}` : label,
          isSelected ? "#e9d7ba" : colorHex,
          scale,
        );
        pill.position.set(
          m.midpoint[0] + avgN[0] * 0.16,
          m.midpoint[1] + avgN[1] * 0.16,
          Math.min(2.72, m.midpoint[2] + avgN[2] * 0.16 + 0.08),
        );
        itemGroup.add(pill);
        markTree(itemGroup);
        tagItemId(itemGroup, item.id);
        this.itemsGroup.add(itemGroup);
        continue;
      }

      // 2. Elevation pin (legacy saved kot items): clean drop line + compact "+XXX cm" pill
      if (item.kind === "kot") {
        addSurfaceReticle(itemGroup, item.world, item.normal, colorNum, 0.034, isSelected);
        addDropLine(itemGroup, item.world, item.floorZ, item.normal, colorNum, colorHex);
        const elev = computeElevation(item.world, item.floorZ);
        const pill = makeCompactPillSprite(
          elev.shortLabel,
          isSelected ? "#e9d7ba" : colorHex,
          scale * 0.9,
        );
        pill.position.set(
          item.world[0] + item.normal[0] * 0.16,
          item.world[1] + item.normal[1] * 0.16,
          Math.min(2.72, item.world[2] + item.normal[2] * 0.16 + 0.09),
        );
        itemGroup.add(pill);
        markTree(itemGroup);
        tagItemId(itemGroup, item.id);
        this.itemsGroup.add(itemGroup);
        continue;
      }

      // 3. Drawing (Kalem / Ok / shapes): PURE clean line/arrow ONLY — zero Ç-01 box, zero dot!
      if (item.kind === "draw" && item.points && item.points.length >= 2) {
        if (isSelected) {
          addPolylineTube(
            itemGroup,
            item.points,
            0.012,
            0xe9d7ba,
            0.42,
            false,
            item.normal,
            0.01,
          );
        }
        addPolylineTube(
          itemGroup,
          item.points,
          isSelected ? 0.006 : 0.0044,
          colorNum,
          1,
          false,
          item.normal,
          0.011,
        );
        markTree(itemGroup);
        tagItemId(itemGroup, item.id);
        this.itemsGroup.add(itemGroup);
        continue;
      }

      // 4. Wall Note (text written directly on wall) vs Pure Pin (clean mark only, zero N-01 box!)
      const trimmedText = item.text.trim();
      if (trimmedText) {
        addWallText(
          itemGroup,
          item.status === "done" ? `✓ ${trimmedText}` : trimmedText,
          item.world,
          item.normal,
          colorHex,
          isSelected,
          item.textScale,
        );
      } else {
        addSurfaceReticle(
          itemGroup,
          item.world,
          item.normal,
          colorNum,
          isSelected ? 0.044 : 0.032,
          isSelected,
        );
      }
      markTree(itemGroup);
      tagItemId(itemGroup, item.id);
      this.itemsGroup.add(itemGroup);
    }

    this.app.redraw();
  }

  dispose() {
    disposeGroup(this.levelGroup);
    disposeGroup(this.itemsGroup);
    disposeGroup(this.previewGroup);
    disposeGroup(this.liveLaserGroup);
    this.app.projection().scene.remove(this.root);
    this.app.redraw();
  }
}
