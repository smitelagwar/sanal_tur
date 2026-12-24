import * as T from "three/src/Three.js";
import type { Tour } from "./tour";
import { items as scenePieces } from "./layout-data";

type PieceRef = { id: string; label?: string };
import {
  APPLIANCE_FINISHES,
  CABINET_FINISHES,
  getPreset,
  type ApplianceFinishId,
  type CabinetFinishId,
  type FinishId,
} from "@/lib/sanal-tur/cabinet-catalog";
import {
  computeCabinetPlan,
  evaluateFitCheck,
  type BoxPart,
  type ClearanceProbe,
  type FitStatus,
  type PartRole,
  type PlacedCabinet,
} from "@/lib/sanal-tur/cabinet-parametric";
import {
  computeSmartWallClamp,
  rotateNormalQuarterTurns,
} from "@/lib/sanal-tur/cabinet-interaction";

export type WallPlacementPick = {
  anchor: [number, number, number];
  normal: [number, number];
  floorZ: number;
  kind: "wall" | "floor";
};

export type SmartPlacementResult = {
  pick: WallPlacementPick;
  draft: PlacedCabinet;
  probe: ClearanceProbe;
  shiftedCm: number;
};

type CachedMesh = {
  mesh: T.Mesh;
  box: T.Box3;
  isPiece: boolean;
  pieceLabel?: string;
  pieceId?: string;
  highPolyPiece?: PieceRef;
};

const IGNORED_FURNITURE_LABELS = new Set([
  "Halı",
  "Perde",
  "Tablo",
  "Ayna",
  "Avize",
  "Aplik",
  "Spot",
  "Priz",
  "Anahtar",
]);

/**
 * Creates a BoxGeometry(w, d, h) with real-world meter UV scaling so wood grain
 * runs vertically on front/side panels and lengthwise on horizontal boards without stretching.
 */
function createTexturedBoxGeo(w: number, d: number, h: number): T.BoxGeometry {
  const geo = new T.BoxGeometry(w, d, h);
  const uv = geo.getAttribute("uv") as T.BufferAttribute;
  const tile = 0.85;
  for (let face = 0; face < 6; face++) {
    const start = face * 4;
    for (let i = 0; i < 4; i++) {
      const idx = start + i;
      const u0 = uv.getX(idx);
      const v0 = uv.getY(idx);
      if (face === 0 || face === 1) {
        // +X / -X side panels: align vertical grain along Z (h)
        uv.setXY(idx, v0 * (d / tile), u0 * (h / tile));
      } else if (face === 2 || face === 3) {
        // +Y / -Y front & back panels: vertical grain along Z (h)
        uv.setXY(idx, u0 * (w / tile), v0 * (h / tile));
      } else {
        // +Z / -Z top & bottom boards: lengthwise grain along X (w)
        uv.setXY(idx, v0 * (d / tile), u0 * (w / tile));
      }
    }
  }
  uv.needsUpdate = true;
  return geo;
}

type RawRoomProbe = {
  sig: string;
  ceilingZ: number | null;
  beamAbove: boolean;
  leftFromCenter: number | null;
  rightFromCenter: number | null;
  frontFromAnchor: number | null;
};

const STATUS_COLOR: Record<FitStatus, number> = {
  ok: 0x34d399,
  tight: 0xf59e0b,
  collision: 0xef4444,
};

const STATUS_HEX: Record<FitStatus, string> = {
  ok: "#34d399",
  tight: "#f59e0b",
  collision: "#ef4444",
};

function isMeshObject(o: T.Object3D): o is T.Mesh {
  return (o as T.Mesh).isMesh === true;
}

function isSkyMesh(o: T.Object3D): boolean {
  if (!isMeshObject(o)) return false;
  const geo = o.geometry;
  if (!geo) return false;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const r = geo.boundingSphere?.radius ?? 0;
  return r > 120;
}

function getAncestorPiece(o: T.Object3D): PieceRef | undefined {
  let p: T.Object3D | null = o;
  while (p) {
    if (p.userData.piece) return p.userData.piece as PieceRef;
    p = p.parent;
  }
  return undefined;
}

function estimateMeshTris(mesh: T.Mesh): number {
  const geo = mesh.geometry;
  if (!geo) return 0;
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

function markTree(o: T.Object3D, cabinetId?: string) {
  o.traverse((child) => {
    child.userData.mark = true;
    child.userData.cabinetTool = true;
    if (cabinetId) child.userData.cabinetId = cabinetId;
  });
}

function disposeGroup(group: T.Group, sharedMaterials?: Set<T.Material>, sharedGeos?: Set<T.BufferGeometry>) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((o) => {
      const renderable = o as T.Mesh & {
        isMesh?: boolean;
        isLine?: boolean;
        isLineSegments?: boolean;
        isSprite?: boolean;
      };
      if (renderable.isMesh || renderable.isLine || renderable.isLineSegments || renderable.isSprite) {
        const g = renderable.geometry;
        if (g && (!sharedGeos || !sharedGeos.has(g))) {
          g.dispose();
        }
        const m = renderable.material;
        const disposeOne = (mat: T.Material) => {
          if (sharedMaterials && sharedMaterials.has(mat)) return;
          if ("map" in mat && (mat as T.SpriteMaterial).map) {
            (mat as T.SpriteMaterial).map?.dispose();
          }
          mat.dispose();
        };
        if (Array.isArray(m)) m.forEach(disposeOne);
        else if (m) disposeOne(m);
      }
    });
  }
}

/**
 * Procedural wood grain CanvasTexture (zero external asset URLs).
 */
function createWoodTexture(variant: "oak" | "walnut"): T.CanvasTexture {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;

  const base = variant === "oak" ? "#c8a377" : "#6c4b34";
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical plank variation & organic cathedral wood grain lines
  const grainDark = variant === "oak" ? "rgba(116, 78, 42, 0.16)" : "rgba(38, 22, 12, 0.26)";
  const grainLight = variant === "oak" ? "rgba(232, 206, 170, 0.14)" : "rgba(148, 108, 76, 0.13)";

  for (let i = 0; i < 160; i++) {
    const x = (i / 160) * size;
    const freq = 0.011 + (i % 7) * 0.0022;
    const amp = 4 + (i % 5) * 1.8;
    const phase = i * 0.61;
    ctx.strokeStyle = i % 3 === 0 ? grainLight : grainDark;
    ctx.lineWidth = i % 4 === 0 ? 2.2 : 1.1;
    ctx.beginPath();
    for (let y = 0; y <= size; y += 16) {
      const dx = Math.sin(y * freq + phase) * amp;
      if (y === 0) ctx.moveTo(x + dx, y);
      else ctx.lineTo(x + dx, y);
    }
    ctx.stroke();
  }

  // Fine horizontal pore stipple
  ctx.fillStyle = variant === "oak" ? "rgba(92, 60, 30, 0.06)" : "rgba(28, 16, 8, 0.09)";
  for (let i = 0; i < 650; i++) {
    const px = ((i * 73) % size);
    const py = ((i * 137) % size);
    ctx.fillRect(px, py, 2, 10);
  }

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural brushed stainless steel texture (capped metalness so it stays luminous without HDR env).
 */
function createBrushedInoxTexture(): T.CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#b9c0c7");
  grad.addColorStop(0.5, "#ced4da");
  grad.addColorStop(1, "#a7afb8");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const alpha = 0.04 + ((y * 19) % 10) * 0.008;
    ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(60,68,78,${alpha})`;
    ctx.fillRect(0, y, size, 1);
  }

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Soft radial contact shadow texture placed beneath floor-standing cabinets.
 */
function createContactShadowTexture(): T.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.16, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, "rgba(18, 15, 12, 0.36)");
  grad.addColorStop(0.7, "rgba(18, 15, 12, 0.16)");
  grad.addColorStop(1, "rgba(18, 15, 12, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/**
 * Crisp architectural dimension badge sprite for the selected cabinet's clearances.
 */
function makeDimensionSprite(text: string, accentHex: string, worldHeight = 0.13): T.Sprite {
  const font = "700 28px system-ui, -apple-system, sans-serif";
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d")!;
  mctx.font = font;
  const textW = Math.ceil(mctx.measureText(text).width);
  const padX = 24;
  const pillW = Math.max(110, textW + padX * 2);
  const w = pillW + 16;
  const h = 68;

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;

  const rx = 8;
  const ry = 8;
  const rh = 52;

  ctx.fillStyle = "rgba(15, 18, 22, 0.94)";
  ctx.beginPath();
  ctx.roundRect(rx, ry, pillW, rh, 13);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, ry + rh / 2 + 1);

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  const mat = new T.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new T.Sprite(mat);
  const worldWidth = worldHeight * (w / h);
  sprite.scale.set(worldWidth, worldHeight, 1);
  sprite.renderOrder = 30;
  return sprite;
}

/**
 * Returns the viewer-relative left/right unit vectors in XY when facing a cabinet whose front normal is [nx, ny].
 * - front (out of wall into room): (nx, ny)
 * - viewerLeft  (local +X):        (ny, -nx)
 * - viewerRight (local -X):        (-ny, nx)
 */
export function getCabinetBasis(normal: [number, number]): {
  front: [number, number];
  viewerLeft: [number, number];
  viewerRight: [number, number];
  rotZ: number;
} {
  const len = Math.hypot(normal[0], normal[1]) || 1;
  const nx = normal[0] / len;
  const ny = normal[1] / len;
  return {
    front: [nx, ny],
    viewerLeft: [ny, -nx],
    viewerRight: [-ny, nx],
    rotZ: Math.atan2(-nx, ny),
  };
}

export class CabinetEngine {
  private app: Tour;
  private canvas: HTMLCanvasElement;
  private root: T.Group;
  private cabinetsGroup: T.Group;
  private overlayGroup: T.Group;
  private ghostGroup: T.Group;
  private lastGhostKey = "";
  private raycaster = new T.Raycaster();
  private ndc = new T.Vector2();
  private meshCache: CachedMesh[] = [];
  private meshCacheAt = 0;

  // Shared procedural textures & unit geometries
  private woodOakTex: T.CanvasTexture;
  private woodWalnutTex: T.CanvasTexture;
  private inoxTex: T.CanvasTexture;
  private shadowTex: T.CanvasTexture;
  private unitBoxGeo: T.BoxGeometry;
  private unitCylXGeo: T.CylinderGeometry;
  private unitCylYGeo: T.CylinderGeometry;
  private sharedGeos: Set<T.BufferGeometry>;
  private shadowMat: T.MeshBasicMaterial;
  private sharedMaterials: Set<T.Material>;

  // Cached cabinet meshes by item id for fast clicking & inter-cabinet probing
  private cabinetGroups = new Map<string, T.Group>();
  private lastProbes = new Map<string, ClearanceProbe>();
  private rawProbes = new Map<string, RawRoomProbe>();

  constructor(app: Tour, canvas: HTMLCanvasElement) {
    this.app = app;
    this.canvas = canvas;

    this.root = new T.Group();
    this.root.name = "selvi-cabinet-engine";
    this.cabinetsGroup = new T.Group();
    this.overlayGroup = new T.Group();
    this.ghostGroup = new T.Group();
    this.root.add(this.cabinetsGroup, this.overlayGroup, this.ghostGroup);
    markTree(this.root);
    app.projection().scene.add(this.root);

    this.woodOakTex = createWoodTexture("oak");
    this.woodWalnutTex = createWoodTexture("walnut");
    this.inoxTex = createBrushedInoxTexture();
    this.shadowTex = createContactShadowTexture();

    this.unitBoxGeo = new T.BoxGeometry(1, 1, 1);
    this.unitCylXGeo = new T.CylinderGeometry(0.5, 0.5, 1, 16);
    this.unitCylXGeo.rotateZ(Math.PI / 2);
    this.unitCylYGeo = new T.CylinderGeometry(0.5, 0.5, 1, 20);
    // Cylinder default axis is Y, which matches cylinder-y (drum window ring facing +Y)!
    this.sharedGeos = new Set([this.unitBoxGeo, this.unitCylXGeo, this.unitCylYGeo]);

    this.shadowMat = new T.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    this.sharedMaterials = new Set([this.shadowMat]);
  }

  invalidateCache() {
    this.meshCacheAt = 0;
    this.rawProbes.clear();
  }

  private getSceneMeshes(force = false): CachedMesh[] {
    const now = performance.now();
    if (!force && this.meshCache.length > 0 && now - this.meshCacheAt < 30000) {
      return this.meshCache;
    }
    const { scene } = this.app.projection();
    scene.updateMatrixWorld(true);

    const list: CachedMesh[] = [];
    const pieceBoxes = new Map<string, { piece: PieceRef; mesh: T.Mesh; box: T.Box3 }>();

    scene.traverseVisible((o) => {
      if (!isMeshObject(o)) return;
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

      list.push({
        mesh: o,
        box: worldBox,
        isPiece: !!piece,
        pieceId: piece?.id,
        pieceLabel: piece?.label,
      });
    });

    for (const entry of pieceBoxes.values()) {
      list.push({
        mesh: entry.mesh,
        box: entry.box,
        isPiece: true,
        pieceId: entry.piece.id,
        pieceLabel: entry.piece.label,
        highPolyPiece: entry.piece,
      });
    }

    this.meshCache = list;
    this.meshCacheAt = now;
    return list;
  }

  private setRayFromClient(clientX: number, clientY: number): boolean {
    const { camera } = this.app.projection();
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const w = Math.min(r.width, r.height * camera.aspect);
    const h = w / camera.aspect;
    this.ndc.set(
      ((clientX - r.left - r.width / 2) * 2) / w,
      ((r.top + r.height / 2 - clientY) * 2) / h,
    );
    if (Math.max(Math.abs(this.ndc.x), Math.abs(this.ndc.y)) > 1) return false;
    this.raycaster.near = 0.02;
    this.raycaster.far = 36;
    this.raycaster.setFromCamera(this.ndc, camera);
    return true;
  }

  sampleFloorZ(x: number, y: number, refZ = 1.0): number {
    const entries = this.getSceneMeshes();
    const candidates: T.Mesh[] = [];
    for (const e of entries) {
      if (e.isPiece || e.highPolyPiece) continue;
      const b = e.box;
      if (b.max.z < -0.08 || b.min.z > 0.14 || b.max.z - b.min.z > 0.35) continue;
      if (x < b.min.x - 0.05 || x > b.max.x + 0.05 || y < b.min.y - 0.05 || y > b.max.y + 0.05) {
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
      if (h.point.z >= -0.06 && h.point.z <= 0.08 && h.point.z < lowest) {
        lowest = h.point.z;
      }
    }
    return Number.isFinite(lowest) ? lowest : 0;
  }

  /**
   * Raycasts only placed cabinets so the user can click any cabinet in 3D to select it.
   */
  pickPlacedCabinetAt(clientX: number, clientY: number): string | null {
    if (this.cabinetsGroup.children.length === 0) return null;
    if (!this.setRayFromClient(clientX, clientY)) return null;
    this.cabinetsGroup.updateMatrixWorld(true);
    const hits = this.raycaster.intersectObjects(this.cabinetsGroup.children, true);
    for (const h of hits) {
      const id = h.object.userData.cabinetId;
      if (typeof id === "string" && id.length > 0) return id;
    }
    return null;
  }

  /**
   * Picks a wall (or floor fallback) for placing a new cabinet or moving an existing one.
   */
  pickWallAt(clientX: number, clientY: number): WallPlacementPick | null {
    if (!this.setRayFromClient(clientX, clientY)) return null;
    const entries = this.getSceneMeshes();
    const ray = this.raycaster.ray;

    // Prefer architectural meshes (walls/floors) so furniture in front doesn't accidentally hijack wall placement
    const archMeshes: T.Mesh[] = [];
    for (const e of entries) {
      if (e.isPiece || e.highPolyPiece) continue;
      if (ray.intersectsBox(e.box)) archMeshes.push(e.mesh);
    }
    if (archMeshes.length === 0) return null;

    const hits = this.raycaster.intersectObjects(archMeshes, false);
    const hit = hits.find((h) => h.distance >= 0.08 && h.distance <= 32);
    if (!hit) return null;

    const nVec = new T.Vector3(0, 0, 1);
    if (hit.face) {
      const normalMat = new T.Matrix3().getNormalMatrix(hit.object.matrixWorld);
      nVec.copy(hit.face.normal).applyMatrix3(normalMat).normalize();
      if (nVec.dot(ray.direction) > 0) nVec.negate();
    } else {
      nVec.copy(ray.direction).negate().normalize();
    }

    const pt = hit.point;
    const isWall = Math.abs(nVec.z) < 0.4;

    if (isWall) {
      const hLen = Math.hypot(nVec.x, nVec.y) || 1;
      const nx = nVec.x / hLen;
      const ny = nVec.y / hLen;
      const floorZ = this.sampleFloorZ(pt.x + nx * 0.28, pt.y + ny * 0.28, Math.max(0.5, pt.z));
      return {
        anchor: [pt.x + nx * 0.008, pt.y + ny * 0.008, floorZ],
        normal: [nx, ny],
        floorZ,
        kind: "wall",
      };
    }

    // Floor click fallback: face the camera snapped to nearest orthogonal room axis
    const { camera } = this.app.projection();
    const dx = camera.position.x - pt.x;
    const dy = camera.position.y - pt.y;
    const normal: [number, number] =
      Math.abs(dx) >= Math.abs(dy) ? [dx >= 0 ? 1 : -1, 0] : [0, dy >= 0 ? 1 : -1];
    const floorZ = Math.abs(pt.z) <= 0.12 ? pt.z : this.sampleFloorZ(pt.x, pt.y, 0.8);
    return {
      anchor: [pt.x, pt.y, floorZ],
      normal,
      floorZ,
      kind: "floor",
    };
  }

  /**
   * Picks a wall or floor point, applies optional 90-degree yaw rotation, and automatically
   * clamps/slides the cabinet flush out of perpendicular walls/corners so it doesn't clip
   * through adjacent walls when room exists on the opposite side.
   */
  pickWallSmart(
    clientX: number,
    clientY: number,
    template: Omit<PlacedCabinet, "anchor" | "normal" | "floorZ">,
    yawQuarterTurns = 0,
  ): SmartPlacementResult | null {
    const rawPick = this.pickWallAt(clientX, clientY);
    if (!rawPick) return null;

    const rotatedNormal =
      yawQuarterTurns !== 0
        ? rotateNormalQuarterTurns(rawPick.normal, yawQuarterTurns)
        : rawPick.normal;

    const initialDraft: PlacedCabinet = {
      ...template,
      anchor: rawPick.anchor,
      normal: rotatedNormal,
      floorZ: rawPick.floorZ,
    };

    const initialProbe = this.probeClearances(initialDraft, "__ghost__");
    const preset = getPreset(template.presetId);
    const halfW = template.widthCm / 200;
    const leftFromCenterM =
      initialProbe.leftCm !== null ? initialProbe.leftCm / 100 + halfW : null;
    const rightFromCenterM =
      initialProbe.rightCm !== null ? initialProbe.rightCm / 100 + halfW : null;

    // Auto-clamp along wall tangent when on a wall (and not manually rotated 90° off the wall)
    const canAutoClamp = rawPick.kind === "wall" && yawQuarterTurns % 2 === 0;
    const clampRes = canAutoClamp
      ? computeSmartWallClamp(
          rawPick.anchor,
          rotatedNormal,
          template.widthCm,
          leftFromCenterM,
          rightFromCenterM,
          preset.ventSideCm,
        )
      : { anchor: rawPick.anchor, shiftedCm: 0, clampedSide: "none" as const };

    const finalPick: WallPlacementPick = {
      ...rawPick,
      anchor: clampRes.anchor,
      normal: rotatedNormal,
    };
    const finalDraft: PlacedCabinet = {
      ...initialDraft,
      anchor: clampRes.anchor,
    };
    const finalProbe =
      clampRes.shiftedCm > 0
        ? this.probeClearances(finalDraft, "__ghost_clamped__")
        : initialProbe;

    return {
      pick: finalPick,
      draft: finalDraft,
      probe: finalProbe,
      shiftedCm: clampRes.shiftedCm,
    };
  }

  /**
   * Renders a live translucent 3D ghost preview of the cabinet/appliance currently being
   * aimed before the user clicks/taps to place it.
   */
  updateGhost(draft: PlacedCabinet, probe: ClearanceProbe) {
    const evalRes = evaluateFitCheck(draft, probe);
    const ghostKey = [
      draft.presetId,
      draft.widthCm,
      draft.depthCm,
      draft.heightCm,
      draft.elevationCm,
      draft.finish,
      draft.doorStyle,
      Math.round(draft.anchor[0] * 100),
      Math.round(draft.anchor[1] * 100),
      Math.round(draft.floorZ * 100),
      Math.round(draft.normal[0] * 100),
      Math.round(draft.normal[1] * 100),
      evalRes.status,
      probe.leftCm ?? "x",
      probe.rightCm ?? "x",
      probe.topCm ?? "x",
    ].join("|");

    if (ghostKey === this.lastGhostKey && this.ghostGroup.children.length > 0) {
      return;
    }
    this.lastGhostKey = ghostKey;
    disposeGroup(this.ghostGroup, this.sharedMaterials, this.sharedGeos);

    const statusHex = STATUS_COLOR[evalRes.status];
    const preset = getPreset(draft.presetId);
    const isAppliance = preset.category !== "cabinet";
    const plan = computeCabinetPlan(draft);
    const basis = getCabinetBasis(draft.normal);
    const baseZ = draft.floorZ + draft.elevationCm / 100;
    const W = draft.widthCm / 100;
    const D = draft.depthCm / 100;
    const H = draft.heightCm / 100;

    const grp = new T.Group();
    grp.position.set(draft.anchor[0], draft.anchor[1], baseZ);
    grp.rotation.z = basis.rotZ;

    // Translucent 3D model parts tinted gently toward status color
    const roleMats = new Map<PartRole, T.MeshStandardMaterial>();
    const tintColor = new T.Color(statusHex);
    const getGhostMat = (role: PartRole) => {
      let m = roleMats.get(role);
      if (!m) {
        m = this.createRoleMaterial(role, draft.finish, isAppliance, false);
        m.transparent = true;
        m.opacity = evalRes.status === "collision" ? 0.58 : 0.76;
        m.depthWrite = true;
        m.emissive.copy(tintColor);
        m.emissiveIntensity = evalRes.status === "collision" ? 0.3 : 0.16;
        roleMats.set(role, m);
      }
      return m;
    };

    for (const part of plan.parts) {
      const mat = getGhostMat(part.role);
      const geo =
        part.shape === "cylinder-x"
          ? this.unitCylXGeo
          : part.shape === "cylinder-y"
            ? this.unitCylYGeo
            : this.unitBoxGeo;
      const mesh = new T.Mesh(geo, mat);
      mesh.position.set(part.x, part.y, part.z);
      mesh.scale.set(part.w, part.d, part.h);
      mesh.renderOrder = 14;
      grp.add(mesh);
    }

    // Crisp status-colored wireframe outline around ghost bounds (respects wall depth!)
    const boxGeo = new T.BoxGeometry(W + 0.016, D + 0.016, H + 0.016);
    const edgesGeo = new T.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    const wire = new T.LineSegments(
      edgesGeo,
      new T.LineBasicMaterial({
        color: statusHex,
        transparent: true,
        opacity: 0.94,
        depthTest: true,
      }),
    );
    wire.position.set(0, D / 2, H / 2);
    wire.renderOrder = 22;
    grp.add(wire);

    // Luminous floor footprint pad directly under the ghost
    const floorOffsetZ = -draft.elevationCm / 100 + 0.014;
    const pad = new T.Mesh(
      new T.PlaneGeometry(W + 0.04, D + 0.04),
      new T.MeshBasicMaterial({
        color: statusHex,
        transparent: true,
        opacity: evalRes.status === "collision" ? 0.28 : 0.2,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    pad.position.set(0, D / 2, floorOffsetZ);
    pad.renderOrder = 13;
    grp.add(pad);

    // Compact front dimension label on ghost
    const badge = makeDimensionSprite(
      `${draft.label} · ${draft.widthCm}×${draft.depthCm} cm`,
      STATUS_HEX[evalRes.status],
      0.125,
    );
    badge.position.set(0, D + 0.1, Math.min(H + 0.14, 2.25));
    grp.add(badge);

    markTree(grp);
    this.ghostGroup.add(grp);
    this.ghostGroup.updateMatrixWorld(true);
    this.app.redraw();
  }

  clearGhost() {
    if (this.ghostGroup.children.length === 0 && this.lastGhostKey === "") return;
    this.lastGhostKey = "";
    disposeGroup(this.ghostGroup, this.sharedMaterials, this.sharedGeos);
    this.app.redraw();
  }

  /**
   * Raycasts architectural structure + other placed cabinets to measure real cm clearances
   * on the left, right, top (ceiling/beam), and front (door swing).
   */
  probeClearances(item: PlacedCabinet, othersSig = ""): ClearanceProbe {
    const entries = this.getSceneMeshes();
    const basis = getCabinetBasis(item.normal);
    const W = item.widthCm / 100;
    const D = item.depthCm / 100;
    const H = item.heightCm / 100;
    const baseZ = item.floorZ + item.elevationCm / 100;
    const topZ = baseZ + H;

    // Cache raw architectural + neighbor distances so width/depth/height slider drags run in O(1)
    const sig = [
      this.meshCacheAt,
      item.unit,
      Math.round(item.anchor[0] * 1000),
      Math.round(item.anchor[1] * 1000),
      Math.round(item.floorZ * 1000),
      Math.round(item.normal[0] * 1000),
      Math.round(item.normal[1] * 1000),
      Math.round(W * 4),
      Math.round(baseZ * 4),
      othersSig,
    ].join("|");

    let raw = this.rawProbes.get(item.id);
    if (!raw || raw.sig !== sig) {
      const archMeshes: T.Mesh[] = [];
      const allMeshes: T.Mesh[] = [];
      const nearbyBox = new T.Box3(
        new T.Vector3(item.anchor[0] - 4.5, item.anchor[1] - 4.5, item.floorZ - 0.5),
        new T.Vector3(item.anchor[0] + 4.5, item.anchor[1] + 4.5, item.floorZ + 4.2),
      );

      for (const e of entries) {
        if (!e.box.intersectsBox(nearbyBox)) continue;
        if (!e.isPiece && !e.highPolyPiece) {
          archMeshes.push(e.mesh);
          allMeshes.push(e.mesh);
        } else if (!e.highPolyPiece) {
          allMeshes.push(e.mesh);
        }
      }

      // Include OTHER placed cabinets in side/front probes so adjacent units measure to each other
      const otherCabinetMeshes: T.Mesh[] = [];
      for (const [otherId, grp] of this.cabinetGroups.entries()) {
        if (otherId === item.id) continue;
        grp.traverse((o) => {
          if (isMeshObject(o) && !o.userData.isShadow) {
            otherCabinetMeshes.push(o);
          }
        });
      }

      const sideTargets = [...archMeshes, ...otherCabinetMeshes];
      const frontTargets = [...allMeshes, ...otherCabinetMeshes];

      const worldAt = (lx: number, ly: number, z: number) =>
        new T.Vector3(
          item.anchor[0] + basis.viewerLeft[0] * lx + basis.front[0] * ly,
          item.anchor[1] + basis.viewerLeft[1] * lx + basis.front[1] * ly,
          z,
        );

      const castMinDist = (
        origin: T.Vector3,
        dir: T.Vector3,
        maxDist: number,
        targets: T.Mesh[],
        near = 0.015,
      ): number | null => {
        if (targets.length === 0) return null;
        this.raycaster.near = near;
        this.raycaster.far = maxDist;
        this.raycaster.set(origin, dir);
        const hits = this.raycaster.intersectObjects(targets, false);
        return hits.length > 0 ? hits[0].distance : null;
      };

      // 1. Ceiling / structural beam probe (3 points across width)
      let minCeilingZ = Infinity;
      const upDir = new T.Vector3(0, 0, 1);
      const probeStartZ = baseZ + Math.min(0.28, H * 0.35);
      const sampleDepth = 0.24;
      for (const xFrac of [-0.38, 0, 0.38]) {
        const origin = worldAt(W * xFrac, sampleDepth, probeStartZ);
        const dist = castMinDist(origin, upDir, 3.8, archMeshes);
        if (dist !== null) {
          const hitZ = probeStartZ + dist;
          if (hitZ > item.floorZ + 1.65 && hitZ < minCeilingZ) {
            minCeilingZ = hitZ;
          }
        }
      }

      // 2. Left & Right lateral probes (dual-depth & dual-height so corner jambs/columns are caught)
      const leftDir = new T.Vector3(basis.viewerLeft[0], basis.viewerLeft[1], 0).normalize();
      const rightDir = new T.Vector3(basis.viewerRight[0], basis.viewerRight[1], 0).normalize();
      const sideDepths = [0.2, Math.min(0.46, Math.max(0.26, D * 0.72))];
      const sideHeights = [baseZ + Math.min(0.45, H * 0.35), baseZ + Math.max(0.55, Math.min(1.45, H * 0.68))];

      let minLeftFromCenter = Infinity;
      let minRightFromCenter = Infinity;
      for (const sd of sideDepths) {
        for (const hz of sideHeights) {
          const center = worldAt(0, sd, hz);
          const dL = castMinDist(center, leftDir, 4.5, sideTargets);
          if (dL !== null && dL < minLeftFromCenter) minLeftFromCenter = dL;
          const dR = castMinDist(center, rightDir, 4.5, sideTargets);
          if (dR !== null && dR < minRightFromCenter) minRightFromCenter = dR;
        }
      }

      // 3. Front clearance probe from wall face outward at 3 heights (low/mid/high to catch sofas & tables)
      const frontDir = new T.Vector3(basis.front[0], basis.front[1], 0).normalize();
      const frontStartY = 0.08;
      let minFrontFromAnchor = Infinity;
      const halfSpan = Math.min(0.32, Math.max(0.14, W * 0.24));
      const frontHeights = [
        Math.min(topZ - 0.06, baseZ + 0.32),
        Math.min(topZ - 0.06, baseZ + 0.65),
        Math.min(topZ - 0.06, baseZ + Math.min(1.05, H * 0.55)),
      ];
      for (const fz of frontHeights) {
        if (fz <= baseZ + 0.05) continue;
        for (const lx of [-halfSpan, halfSpan]) {
          const origin = worldAt(lx, frontStartY, fz);
          const dF = castMinDist(origin, frontDir, 4.8, frontTargets, 0.05);
          if (dF !== null) {
            const distFromWall = frontStartY + dF;
            if (distFromWall < minFrontFromAnchor) minFrontFromAnchor = distFromWall;
          }
        }
      }

      raw = {
        sig,
        ceilingZ: Number.isFinite(minCeilingZ) ? minCeilingZ : null,
        beamAbove: Number.isFinite(minCeilingZ) ? minCeilingZ - item.floorZ < 2.52 : false,
        leftFromCenter: Number.isFinite(minLeftFromCenter) ? minLeftFromCenter : null,
        rightFromCenter: Number.isFinite(minRightFromCenter) ? minRightFromCenter : null,
        frontFromAnchor: Number.isFinite(minFrontFromAnchor) ? minFrontFromAnchor : null,
      };
      this.rawProbes.set(item.id, raw);
    }

    // 4. Live OBB overlap & front-clearance check against room furniture (both moved instances & baked pieces.json)
    let furnitureOverlap = false;
    let blockingFurniture: string | null = null;
    let frontFromFurniture = Infinity;

    const movedPieceIds = new Set<string>();
    const furnitureBoxes: { label: string; box: T.Box3 }[] = [];

    for (const e of entries) {
      if (!e.isPiece) continue;
      if (e.pieceId) movedPieceIds.add(e.pieceId);
      const sz = e.box.max.z - e.box.min.z;
      if (sz < 0.08) continue;
      const lbl = e.pieceLabel ?? "Mevcut eşya";
      if (IGNORED_FURNITURE_LABELS.has(lbl)) continue;
      furnitureBoxes.push({ label: lbl, box: e.box });
    }

    for (const p of scenePieces) {
      if (p.unit !== item.unit || movedPieceIds.has(p.id)) continue;
      if (p.mode === "ceiling" || p.size[2] < 0.08) continue;
      if (IGNORED_FURNITURE_LABELS.has(p.label)) continue;
      if (p.size[0] < 0.22 && p.size[1] < 0.22 && p.size[2] < 0.25) continue;
      const [cx, cy, cz] = p.center;
      const [sx, sy, sz] = p.size;
      if (Math.abs(cx - item.anchor[0]) > 4.8 || Math.abs(cy - item.anchor[1]) > 4.8) continue;
      furnitureBoxes.push({
        label: p.label,
        box: new T.Box3(
          new T.Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
          new T.Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2),
        ),
      });
    }

    const ax = item.anchor[0];
    const ay = item.anchor[1];
    const [vlx, vly] = basis.viewerLeft;
    const [fx, fy] = basis.front;

    for (const fb of furnitureBoxes) {
      const b = fb.box;
      let minLx = Infinity;
      let maxLx = -Infinity;
      let minLy = Infinity;
      let maxLy = -Infinity;
      for (const wx of [b.min.x, b.max.x]) {
        for (const wy of [b.min.y, b.max.y]) {
          const dx = wx - ax;
          const dy = wy - ay;
          const lx = dx * vlx + dy * vly;
          const ly = dx * fx + dy * fy;
          if (lx < minLx) minLx = lx;
          if (lx > maxLx) maxLx = lx;
          if (ly < minLy) minLy = ly;
          if (ly > maxLy) maxLy = ly;
        }
      }

      // Check 3D body overlap with this cabinet
      const ox = Math.min(maxLx, W / 2 - 0.04) - Math.max(minLx, -W / 2 + 0.04);
      const oy = Math.min(maxLy, D - 0.04) - Math.max(minLy, 0.04);
      const oz = Math.min(b.max.z, topZ - 0.04) - Math.max(b.min.z, baseZ + 0.04);
      if (ox > 0.02 && oy > 0.02 && oz > 0.02) {
        furnitureOverlap = true;
        if (!blockingFurniture) blockingFurniture = fb.label;
      }

      // Check front clearance to furniture sitting in front of this cabinet
      if (
        maxLx > -W / 2 + 0.08 &&
        minLx < W / 2 - 0.08 &&
        b.max.z > baseZ + 0.08 &&
        b.min.z < topZ - 0.05 &&
        minLy > 0.04 &&
        minLy < frontFromFurniture
      ) {
        frontFromFurniture = minLy;
      }
    }

    const effectiveFrontFromAnchor =
      raw.frontFromAnchor !== null && Number.isFinite(frontFromFurniture)
        ? Math.min(raw.frontFromAnchor, frontFromFurniture)
        : raw.frontFromAnchor !== null
          ? raw.frontFromAnchor
          : Number.isFinite(frontFromFurniture)
            ? frontFromFurniture
            : null;

    const topCm = raw.ceilingZ !== null ? Math.round((raw.ceilingZ - topZ) * 100) : null;
    const leftCm = raw.leftFromCenter !== null ? Math.round((raw.leftFromCenter - W / 2) * 100) : null;
    const rightCm = raw.rightFromCenter !== null ? Math.round((raw.rightFromCenter - W / 2) * 100) : null;
    const frontCm = effectiveFrontFromAnchor !== null ? Math.round((effectiveFrontFromAnchor - D) * 100) : null;

    const result: ClearanceProbe = {
      leftCm,
      rightCm,
      topCm,
      frontCm,
      beamAbove: raw.beamAbove,
      furnitureOverlap,
      blockingFurniture,
    };
    this.lastProbes.set(item.id, result);
    return result;
  }

  getLastProbe(id: string): ClearanceProbe | null {
    return this.lastProbes.get(id) ?? null;
  }

  private createRoleMaterial(
    role: PartRole,
    finishId: FinishId,
    isAppliance: boolean,
    inspectOpen: boolean,
  ): T.MeshStandardMaterial {
    const cabFinish =
      CABINET_FINISHES.find((f) => f.id === (finishId as CabinetFinishId)) ?? CABINET_FINISHES[0];
    const appFinish =
      APPLIANCE_FINISHES.find((f) => f.id === (finishId as ApplianceFinishId)) ??
      APPLIANCE_FINISHES[0];

    const woodMap =
      cabFinish.woodGrain === "oak"
        ? this.woodOakTex
        : cabFinish.woodGrain === "walnut"
          ? this.woodWalnutTex
          : null;

    switch (role) {
      case "carcass":
        return new T.MeshStandardMaterial({
          color: woodMap ? "#ffffff" : cabFinish.hex,
          map: woodMap,
          roughness: cabFinish.roughness,
          metalness: 0.04,
        });
      case "interior":
        return new T.MeshStandardMaterial({
          color: cabFinish.interiorHex,
          roughness: 0.65,
          metalness: 0.02,
        });
      case "door":
        if (inspectOpen) {
          return new T.MeshStandardMaterial({
            color: cabFinish.hex,
            roughness: 0.3,
            metalness: 0.05,
            transparent: true,
            opacity: 0.14,
            depthWrite: false,
          });
        }
        return new T.MeshStandardMaterial({
          color: woodMap ? "#ffffff" : cabFinish.hex,
          map: woodMap,
          roughness: Math.max(0.35, cabFinish.roughness - 0.06),
          metalness: 0.05,
        });
      case "drawer":
        return new T.MeshStandardMaterial({
          color: woodMap ? "#ffffff" : cabFinish.hex,
          map: woodMap,
          roughness: Math.max(0.38, cabFinish.roughness - 0.04),
          metalness: 0.05,
          transparent: inspectOpen,
          opacity: inspectOpen ? 0.55 : 1,
        });
      case "counter":
        return new T.MeshStandardMaterial({
          color: cabFinish.counterHex,
          roughness: 0.28,
          metalness: 0.06,
        });
      case "plinth":
        return new T.MeshStandardMaterial({
          color: "#2b2f35",
          roughness: 0.72,
          metalness: 0.08,
        });
      case "handle":
        return new T.MeshStandardMaterial({
          color: finishId === "anthracite" ? "#d6b87b" : "#3a3f46",
          roughness: 0.32,
          metalness: 0.28,
          transparent: inspectOpen,
          opacity: inspectOpen ? 0.22 : 1,
        });
      case "rod":
        return new T.MeshStandardMaterial({
          color: "#cfd5dc",
          roughness: 0.26,
          metalness: 0.3,
        });
      case "cushion":
        return new T.MeshStandardMaterial({
          color: "#b7ada0",
          roughness: 0.88,
          metalness: 0.0,
        });
      case "slat":
        return new T.MeshStandardMaterial({
          color: "#ffffff",
          map: this.woodOakTex,
          roughness: 0.58,
          metalness: 0.03,
        });
      case "metal":
        if (isAppliance) {
          return new T.MeshStandardMaterial({
            color: appFinish.brushed ? "#ffffff" : appFinish.hex,
            map: appFinish.brushed ? this.inoxTex : null,
            roughness: appFinish.roughness,
            metalness: Math.min(0.32, appFinish.metalness),
          });
        }
        return new T.MeshStandardMaterial({
          color: "#ffffff",
          map: this.inoxTex,
          roughness: 0.34,
          metalness: 0.28,
        });
      case "dark-trim":
        return new T.MeshStandardMaterial({
          color: isAppliance ? appFinish.trimHex : "#252930",
          roughness: 0.45,
          metalness: 0.14,
        });
      case "glass":
        return new T.MeshStandardMaterial({
          color: "#1b232d",
          roughness: 0.14,
          metalness: 0.22,
        });
      case "display":
        return new T.MeshStandardMaterial({
          color: "#101820",
          emissive: new T.Color("#38bdf8"),
          emissiveIntensity: 0.7,
          roughness: 0.2,
          metalness: 0.1,
        });
    }
  }

  private buildCabinetGroup(
    item: PlacedCabinet,
    isSelected: boolean,
    inspectInterior: boolean,
  ): T.Group {
    const preset = getPreset(item.presetId);
    const isAppliance = preset.category !== "cabinet";
    const inspectOpen = inspectInterior && isSelected && !!preset.hasInterior;
    const plan = computeCabinetPlan(item);

    const group = new T.Group();
    const basis = getCabinetBasis(item.normal);
    const baseZ = item.floorZ + item.elevationCm / 100;
    group.position.set(item.anchor[0], item.anchor[1], baseZ);
    group.rotation.z = basis.rotZ;

    // Cache one material per role inside this cabinet instance
    const roleMats = new Map<PartRole, T.MeshStandardMaterial>();
    const getMat = (role: PartRole) => {
      let m = roleMats.get(role);
      if (!m) {
        m = this.createRoleMaterial(role, item.finish, isAppliance, inspectOpen);
        roleMats.set(role, m);
      }
      return m;
    };

    const addPartMesh = (part: BoxPart) => {
      const mat = getMat(part.role);
      const isBox = !part.shape || part.shape === "box";
      let mesh: T.Mesh;
      if (isBox && mat.map) {
        const geo = createTexturedBoxGeo(part.w, part.d, part.h);
        mesh = new T.Mesh(geo, mat);
        mesh.position.set(part.x, part.y, part.z);
      } else {
        const geo =
          part.shape === "cylinder-x"
            ? this.unitCylXGeo
            : part.shape === "cylinder-y"
              ? this.unitCylYGeo
              : this.unitBoxGeo;
        mesh = new T.Mesh(geo, mat);
        mesh.position.set(part.x, part.y, part.z);
        mesh.scale.set(part.w, part.d, part.h);
      }
      if (inspectOpen && part.role === "door") {
        mesh.renderOrder = 10;
      }
      group.add(mesh);
    };

    for (const part of plan.parts) {
      addPartMesh(part);
    }

    // Soft radial contact shadow under floor-standing units
    if (item.elevationCm <= 1) {
      const W = item.widthCm / 100;
      const D = item.depthCm / 100;
      const shadowPlane = new T.Mesh(new T.PlaneGeometry(W + 0.18, D + 0.18), this.shadowMat);
      shadowPlane.position.set(0, D / 2 + 0.02, 0.004);
      shadowPlane.userData.isShadow = true;
      shadowPlane.renderOrder = 2;
      group.add(shadowPlane);
    }

    // Subtle crisp wireframe bounding highlight on selected cabinet
    if (isSelected) {
      const W = item.widthCm / 100;
      const D = item.depthCm / 100;
      const H = item.heightCm / 100;
      const boxGeo = new T.BoxGeometry(W + 0.012, D + 0.012, H + 0.012);
      const edgesGeo = new T.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const wire = new T.LineSegments(
        edgesGeo,
        new T.LineBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.78,
        }),
      );
      wire.position.set(0, D / 2, H / 2);
      wire.renderOrder = 18;
      group.add(wire);
    }

    markTree(group, item.id);
    return group;
  }

  private buildSelectionOverlay(item: PlacedCabinet, probe: ClearanceProbe) {
    const evalRes = evaluateFitCheck(item, probe);
    const basis = getCabinetBasis(item.normal);
    const W = item.widthCm / 100;
    const D = item.depthCm / 100;
    const H = item.heightCm / 100;
    const baseZ = item.floorZ + item.elevationCm / 100;

    const localGroup = new T.Group();
    localGroup.position.set(item.anchor[0], item.anchor[1], baseZ);
    localGroup.rotation.z = basis.rotZ;

    const addLine = (
      a: [number, number, number],
      b: [number, number, number],
      colorHex: number,
      opacity = 0.92,
    ) => {
      const geo = new T.BufferGeometry().setFromPoints([
        new T.Vector3(a[0], a[1], a[2]),
        new T.Vector3(b[0], b[1], b[2]),
      ]);
      const mat = new T.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
        depthTest: false,
      });
      const line = new T.Line(geo, mat);
      line.renderOrder = 24;
      localGroup.add(line);
    };

    // 1. Door-swing / usage floor clearance footprint (in front of cabinet)
    const swingM = evalRes.requiredFrontCm / 100;
    if (swingM > 0.08) {
      const frontTight = probe.frontCm !== null && probe.frontCm < evalRes.requiredFrontCm;
      const swingColor = frontTight ? 0xf59e0b : 0x34d399;
      const floorOffsetZ = -item.elevationCm / 100 + 0.012;

      const fillGeo = new T.PlaneGeometry(W, swingM);
      const fillMat = new T.MeshBasicMaterial({
        color: swingColor,
        transparent: true,
        opacity: frontTight ? 0.24 : 0.14,
        side: T.DoubleSide,
        depthWrite: false,
      });
      const fill = new T.Mesh(fillGeo, fillMat);
      fill.position.set(0, D + swingM / 2, floorOffsetZ);
      fill.renderOrder = 15;
      localGroup.add(fill);

      // Perimeter border of door-swing zone
      const pts = [
        new T.Vector3(-W / 2, D, floorOffsetZ + 0.002),
        new T.Vector3(W / 2, D, floorOffsetZ + 0.002),
        new T.Vector3(W / 2, D + swingM, floorOffsetZ + 0.002),
        new T.Vector3(-W / 2, D + swingM, floorOffsetZ + 0.002),
        new T.Vector3(-W / 2, D, floorOffsetZ + 0.002),
      ];
      const borderGeo = new T.BufferGeometry().setFromPoints(pts);
      const border = new T.Line(
        borderGeo,
        new T.LineBasicMaterial({ color: swingColor, transparent: true, opacity: 0.85 }),
      );
      border.renderOrder = 16;
      localGroup.add(border);

      const swingLabel = makeDimensionSprite(
        `Açılım ${evalRes.requiredFrontCm} cm`,
        frontTight ? "#f59e0b" : "#34d399",
        0.12,
      );
      swingLabel.position.set(0, D + swingM * 0.55, floorOffsetZ + 0.08);
      localGroup.add(swingLabel);
    }

    // 2. Width dimension bar along upper front face (kept below topBar and separated from ceiling badge)
    const dimY = D + 0.09;
    const widthZ = H >= 1.5 ? H - 0.16 : H + 0.1;
    addLine([-W / 2, dimY, widthZ], [W / 2, dimY, widthZ], 0x38bdf8);
    addLine([-W / 2, dimY, widthZ - 0.035], [-W / 2, dimY, widthZ + 0.035], 0x38bdf8);
    addLine([W / 2, dimY, widthZ - 0.035], [W / 2, dimY, widthZ + 0.035], 0x38bdf8);
    const widthBadge = makeDimensionSprite(`${item.widthCm} × ${item.depthCm} × ${item.heightCm} cm`, "#38bdf8", 0.125);
    widthBadge.position.set(0, dimY + 0.02, widthZ + 0.095);
    localGroup.add(widthBadge);

    // 3. Ceiling / beam clearance vertical bar (offset horizontally so it never touches widthBadge or topBar)
    if (probe.topCm !== null) {
      const topStatus: FitStatus =
        probe.topCm < -0.5 ? "collision" : probe.topCm < getPreset(item.presetId).ventTopCm ? "tight" : "ok";
      const topGapM = Math.max(0.06, Math.min(1.4, Math.abs(probe.topCm) / 100));
      const endZ = probe.topCm >= 0 ? H + topGapM : H - topGapM;
      const topX = -Math.min(0.85, W * 0.35);
      addLine([topX, D * 0.72, H], [topX, D * 0.72, endZ], STATUS_COLOR[topStatus]);
      const prefix = probe.beamAbove ? "Kiriş" : "Tavan";
      const sign = probe.topCm >= 0 ? "+" : "";
      const topBadge = makeDimensionSprite(`${prefix} ${sign}${probe.topCm} cm`, STATUS_HEX[topStatus], 0.11);
      topBadge.position.set(topX, D * 0.72 + 0.08, H + Math.min(0.16, Math.max(0.08, topGapM * 0.32)));
      localGroup.add(topBadge);
    }

    // 4. Left & right lateral clearance bars (viewerLeft = +X, viewerRight = -X)
    // Guarantee minimum horizontal/vertical separation so negative badges NEVER stack on top of each other!
    const sideZ = Math.min(H * 0.48, 1.05);
    const hasLeft = probe.leftCm !== null && probe.leftCm <= 260;
    const hasRight = probe.rightCm !== null && probe.rightCm <= 260;
    const staggerSideZ = hasLeft && hasRight && (W < 0.85 || (probe.leftCm! < 0 && probe.rightCm! < 0));

    if (hasLeft && probe.leftCm !== null) {
      const st: FitStatus =
        probe.leftCm < -0.5 ? "collision" : probe.leftCm < getPreset(item.presetId).ventSideCm ? "tight" : "ok";
      const spanM = Math.max(0.12, Math.min(2.2, Math.abs(probe.leftCm) / 100));
      const xStart = W / 2;
      const xEnd = probe.leftCm >= 0 ? xStart + spanM : xStart - spanM;
      const lineZ = staggerSideZ ? sideZ + 0.14 : sideZ;
      addLine([xStart, D * 0.6, lineZ], [xEnd, D * 0.6, lineZ], STATUS_COLOR[st]);
      const badgeX = Math.max(0.24, (xStart + xEnd) / 2);
      const badge = makeDimensionSprite(`Sol ${probe.leftCm >= 0 ? "+" : ""}${probe.leftCm} cm`, STATUS_HEX[st], 0.11);
      badge.position.set(badgeX, D * 0.6 + 0.08, lineZ + 0.09);
      localGroup.add(badge);
    }

    if (hasRight && probe.rightCm !== null) {
      const st: FitStatus =
        probe.rightCm < -0.5 ? "collision" : probe.rightCm < getPreset(item.presetId).ventSideCm ? "tight" : "ok";
      const spanM = Math.max(0.12, Math.min(2.2, Math.abs(probe.rightCm) / 100));
      const xStart = -W / 2;
      const xEnd = probe.rightCm >= 0 ? xStart - spanM : xStart + spanM;
      const lineZ = staggerSideZ ? Math.max(0.22, sideZ - 0.14) : sideZ;
      addLine([xStart, D * 0.6, lineZ], [xEnd, D * 0.6, lineZ], STATUS_COLOR[st]);
      const badgeX = Math.min(-0.24, (xStart + xEnd) / 2);
      const badge = makeDimensionSprite(`Sağ ${probe.rightCm >= 0 ? "+" : ""}${probe.rightCm} cm`, STATUS_HEX[st], 0.11);
      badge.position.set(badgeX, D * 0.6 + 0.08, lineZ + 0.09);
      localGroup.add(badge);
    }

    markTree(localGroup);
    this.overlayGroup.add(localGroup);
  }

  /**
   * Rebuilds placed cabinets in the active apartment unit and returns the selected cabinet's live clearance probe.
   */
  sync(
    items: PlacedCabinet[],
    activeUnit: number,
    selectedId: string | null,
    inspectInterior: boolean,
    showOverlays: boolean,
  ): ClearanceProbe | null {
    disposeGroup(this.cabinetsGroup, this.sharedMaterials, this.sharedGeos);
    disposeGroup(this.overlayGroup, this.sharedMaterials, this.sharedGeos);
    this.cabinetGroups.clear();

    const visibleItems = items.filter((it) => it.unit === activeUnit);
    for (const it of visibleItems) {
      const grp = this.buildCabinetGroup(it, showOverlays && it.id === selectedId, inspectInterior);
      this.cabinetsGroup.add(grp);
      this.cabinetGroups.set(it.id, grp);
    }

    this.cabinetsGroup.updateMatrixWorld(true);

    let selectedProbe: ClearanceProbe | null = null;
    if (selectedId) {
      const selectedItem = visibleItems.find((it) => it.id === selectedId);
      if (selectedItem) {
        const othersSig = visibleItems
          .filter((it) => it.id !== selectedId)
          .map(
            (it) =>
              `${it.id}:${Math.round(it.anchor[0] * 100)},${Math.round(it.anchor[1] * 100)},${it.widthCm},${it.depthCm},${it.heightCm},${it.elevationCm}`,
          )
          .join(";");
        selectedProbe = this.probeClearances(selectedItem, othersSig);
        if (showOverlays) {
          this.buildSelectionOverlay(selectedItem, selectedProbe);
        }
      }
    }

    this.app.redraw();
    return selectedProbe;
  }

  dispose() {
    disposeGroup(this.cabinetsGroup, this.sharedMaterials, this.sharedGeos);
    disposeGroup(this.overlayGroup, this.sharedMaterials, this.sharedGeos);
    disposeGroup(this.ghostGroup, this.sharedMaterials, this.sharedGeos);
    this.app.projection().scene.remove(this.root);
    this.woodOakTex.dispose();
    this.woodWalnutTex.dispose();
    this.inoxTex.dispose();
    this.shadowTex.dispose();
    this.unitBoxGeo.dispose();
    this.unitCylXGeo.dispose();
    this.unitCylYGeo.dispose();
    this.shadowMat.dispose();
    this.app.redraw();
  }
}
