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
  segmentLaserHits,
  sliceHorizontalPlaneTriangles,
  sliceVerticalPlaneTriangles,
  SURFACE_LABELS,
  sweep2DSegments,
  type DrawShapeKind,
  type LaserRaySample,
  type LevelLaserState,
  type SoloLaserItem,
  type SurfaceKind,
  type Vec3,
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

function disposeGroup(group: T.Group) {
  while (group.children.length > 0) {
    const child = group.children[group.children.length - 1];
    group.remove(child);
    child.traverse((node) => {
      if (node instanceof T.Mesh || node instanceof T.Line || node instanceof T.LineSegments) {
        node.geometry?.dispose();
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

function makeBadgeSprite(
  title: string,
  subtitle: string | undefined,
  accent: string,
  scaleFactor = 1,
): T.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 576;
  canvas.height = subtitle ? 148 : 96;
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width;
  const h = canvas.height;

  const r = 20;
  ctx.fillStyle = "rgba(10, 16, 20, 0.95)";
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, r);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, r);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(18, 20, 12, h - 40, 6);
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = subtitle
    ? "700 42px system-ui, -apple-system, sans-serif"
    : "700 44px system-ui, -apple-system, sans-serif";
  ctx.fillText(title, 46, subtitle ? 52 : h / 2, w - 66);

  if (subtitle) {
    ctx.fillStyle = accent;
    ctx.font = "600 30px system-ui, -apple-system, sans-serif";
    ctx.fillText(subtitle, 46, 102, w - 66);
  }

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
  sprite.scale.set(0.66 * scaleFactor, (subtitle ? 0.17 : 0.11) * scaleFactor, 1);
  sprite.renderOrder = 30;
  markTree(sprite);
  return sprite;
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
) {
  const n = new T.Vector3(normal[0], normal[1], normal[2]).normalize();
  const pos = new T.Vector3(world[0], world[1], world[2]).addScaledVector(n, 0.009);

  const ringGeo = new T.RingGeometry(radius * 0.68, radius, 28);
  const ringMat = new T.MeshBasicMaterial({
    color,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const ring = new T.Mesh(ringGeo, ringMat);
  ring.position.copy(pos);
  ring.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), n);
  ring.renderOrder = 20;
  markTree(ring);
  group.add(ring);

  const dotGeo = new T.SphereGeometry(radius * 0.32, 12, 10);
  const dotMat = new T.MeshBasicMaterial({ color });
  const dot = new T.Mesh(dotGeo, dotMat);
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

  // Floor base disc
  const baseGeo = new T.RingGeometry(0.022, 0.042, 20);
  const baseMat = new T.MeshBasicMaterial({
    color,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const baseRing = new T.Mesh(baseGeo, baseMat);
  baseRing.position.set(bottom[0], bottom[1], floorZ + 0.007);
  baseRing.renderOrder = 19;
  markTree(baseRing);
  group.add(baseRing);

  if (badgeText) {
    const sprite = makeBadgeSprite(badgeText, "Yerden yükseklik", accentHex, 0.88);
    const midZ = floorZ + elev.heightM * 0.55;
    sprite.position.set(
      top[0] + pull.x * 2.2,
      top[1] + pull.y * 2.2,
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

  private getTriangleBuffer(force = false): Float32Array {
    const now = performance.now();
    if (!force && this.triCache && now - this.triCacheAt < 30000) {
      return this.triCache;
    }
    const entries = this.getSceneMeshes(force);
    const out: number[] = [];
    const v0 = new T.Vector3();
    const v1 = new T.Vector3();
    const v2 = new T.Vector3();

    for (const entry of entries) {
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
          out.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
        }
      } else {
        for (let i = 0; i + 2 < pos.count; i += 3) {
          v0.fromBufferAttribute(pos, i).applyMatrix4(mat);
          v1.fromBufferAttribute(pos, i + 1).applyMatrix4(mat);
          v2.fromBufferAttribute(pos, i + 2).applyMatrix4(mat);
          out.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
        }
      }
    }

    this.triCache = new Float32Array(out);
    this.triCacheAt = now;
    return this.triCache;
  }

  sampleFloorZ(x: number, y: number, refZ = 1.0): number {
    const entries = this.getSceneMeshes();
    const candidates: T.Mesh[] = [];
    for (const e of entries) {
      if (e.highPolyPiece) continue;
      const b = e.box;
      if (b.max.z < -0.08 || b.min.z > 0.12) continue;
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

  setLevelLaser(state: LevelLaserState | null) {
    disposeGroup(this.levelGroup);
    if (!state || state.mode === "off") {
      this.app.redraw();
      return;
    }

    const tris = this.getTriangleBuffer();
    const isGreen = state.color === "green";
    const coreHex = isGreen ? 0x39ff6a : 0xff2a3c;
    const haloHex = isGreen ? 0x16d94b : 0xff1e2d;
    const accentCss = isGreen ? "#4ade80" : "#fb7185";

    const [ox, oy, oz] = state.origin;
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

      // Place readable 360° elevation badges along longest wall hits, pulled 0.14m inward
      const anchors = pickBadgeAnchors(segments, 0.85, 4);
      for (const anchor of anchors) {
        const sprite = makeBadgeSprite(
          `360° ${elev.shortLabel}`,
          "Yatay Kot Lazeri",
          accentCss,
          0.95,
        );
        const toOrigin = new T.Vector3(
          ox - anchor.point[0],
          oy - anchor.point[1],
          0,
        );
        if (toOrigin.lengthSq() > 0.001) toOrigin.normalize().multiplyScalar(0.14);
        sprite.position.set(
          anchor.point[0] + toOrigin.x,
          anchor.point[1] + toOrigin.y,
          Math.min(2.68, anchor.point[2] + 0.1),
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

    // Live rubber-band 2-point laser distance meter preview
    if (preview.measureFrom) {
      const a = preview.measureFrom;
      const b = pick;
      const sameSurface = !!a.faceKey && a.faceKey === b.faceKey;
      const m = computeMeasurement(a.world, b.world, a.floorZ, sameSurface);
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
      const badge = makeBadgeSprite(m.summary, m.detail, preview.color, 1.0);
      badge.position.set(
        m.midpoint[0] + avgN[0] * 0.08,
        m.midpoint[1] + avgN[1] * 0.08,
        Math.min(2.72, m.midpoint[2] + avgN[2] * 0.08 + 0.1),
      );
      this.previewGroup.add(badge);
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
    addSurfaceReticle(this.liveLaserGroup, pin.world, pin.normal, colorNum, 0.052);
    addDropLine(this.liveLaserGroup, pin.world, pin.floorZ, pin.normal, colorNum, accent);

    const surfaceTag = pin.objectLabel
      ? `${pin.objectLabel} · Kot +${pin.elevationCm.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm`
      : `${SURFACE_LABELS[pin.surface]} · Kot +${pin.elevationCm.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm`;

    const badge = makeBadgeSprite(pin.label, surfaceTag, accent, 0.96);
    badge.position.set(
      pin.world[0] + pin.normal[0] * 0.08,
      pin.world[1] + pin.normal[1] * 0.08,
      Math.min(2.72, pin.world[2] + pin.normal[2] * 0.08 + 0.13),
    );
    this.liveLaserGroup.add(badge);
    this.app.redraw();
  }

  setItems(items: SoloLaserItem[], activeUnit: number, selectedId: string | null) {
    disposeGroup(this.itemsGroup);

    const visible = items.filter((item) => item.unit === activeUnit);
    for (const item of visible) {
      const isSelected = item.id === selectedId;
      const colorHex = item.status === "done" ? "#22c55e" : item.color;
      const colorNum = Number.parseInt(colorHex.replace("#", ""), 16) || 0x38bdf8;
      const scale = isSelected ? 1.12 : 0.96;

      if (item.kind === "measure" && item.points && item.points.length >= 2) {
        const a = item.points[0];
        const b = item.points[item.points.length - 1];
        const m = item.measurement ?? computeMeasurement(a, b, item.floorZ, false);
        const nA = item.normal;
        const nB = item.endNormal ?? item.normal;
        const avgN = normalize3(add3(nA, nB));
        const pA: Vec3 = [a[0] + nA[0] * 0.011, a[1] + nA[1] * 0.011, a[2] + nA[2] * 0.011];
        const pB: Vec3 = [b[0] + nB[0] * 0.011, b[1] + nB[1] * 0.011, b[2] + nB[2] * 0.011];

        addSurfaceReticle(this.itemsGroup, a, nA, colorNum, 0.032);
        addSurfaceReticle(this.itemsGroup, b, nB, colorNum, 0.032);
        addPolylineTube(this.itemsGroup, [pA, pB], isSelected ? 0.0052 : 0.004, colorNum, 1, false);

        const ticks = buildDimensionTicks(pA, pB, avgN, 0.055);
        for (const tick of ticks) {
          addPolylineTube(this.itemsGroup, tick, 0.0036, colorNum, 1, false);
        }

        const badge = makeBadgeSprite(
          `${item.code} · ${m.summary}`,
          item.text || m.detail,
          colorHex,
          scale,
        );
        badge.position.set(
          m.midpoint[0] + avgN[0] * 0.08,
          m.midpoint[1] + avgN[1] * 0.08,
          Math.min(2.72, m.midpoint[2] + avgN[2] * 0.08 + 0.11),
        );
        this.itemsGroup.add(badge);
        continue;
      }

      if (item.kind === "kot") {
        addSurfaceReticle(this.itemsGroup, item.world, item.normal, colorNum, 0.04);
        addDropLine(this.itemsGroup, item.world, item.floorZ, item.normal, colorNum, colorHex);
        const elev = computeElevation(item.world, item.floorZ);
        const badge = makeBadgeSprite(
          `${item.code} · ${elev.shortLabel}`,
          item.text || (item.objectLabel ?? SURFACE_LABELS[item.surface]),
          colorHex,
          scale,
        );
        badge.position.set(
          item.world[0] + item.normal[0] * 0.08,
          item.world[1] + item.normal[1] * 0.08,
          Math.min(2.72, item.world[2] + item.normal[2] * 0.08 + 0.12),
        );
        this.itemsGroup.add(badge);
        continue;
      }

      if (item.kind === "draw" && item.points && item.points.length >= 2) {
        addPolylineTube(
          this.itemsGroup,
          item.points,
          isSelected ? 0.0054 : 0.0042,
          colorNum,
          1,
          false,
          item.normal,
          0.011,
        );
        addSurfaceReticle(this.itemsGroup, item.world, item.normal, colorNum, 0.026);
        const badge = makeBadgeSprite(
          item.code,
          item.text || SURFACE_LABELS[item.surface],
          colorHex,
          scale * 0.85,
        );
        badge.position.set(
          item.world[0] + item.normal[0] * 0.07,
          item.world[1] + item.normal[1] * 0.07,
          Math.min(2.72, item.world[2] + item.normal[2] * 0.07 + 0.11),
        );
        this.itemsGroup.add(badge);
        continue;
      }

      // Defect / note / laser-pin marker
      addSurfaceReticle(this.itemsGroup, item.world, item.normal, colorNum, isSelected ? 0.05 : 0.04);
      const sub =
        item.text.trim() ||
        `${item.objectLabel ?? SURFACE_LABELS[item.surface]} · +${item.elevationCm.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm`;
      const badge = makeBadgeSprite(
        item.status === "done" ? `✓ ${item.code}` : item.code,
        sub.slice(0, 34),
        colorHex,
        scale,
      );
      badge.position.set(
        item.world[0] + item.normal[0] * 0.08,
        item.world[1] + item.normal[1] * 0.08,
        Math.min(2.72, item.world[2] + item.normal[2] * 0.08 + 0.13),
      );
      this.itemsGroup.add(badge);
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
