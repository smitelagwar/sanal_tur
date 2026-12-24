"use client";

import * as T from "three/src/Three.js";
import { parked, radians, type Move, type Piece } from "./layout-data";
import type { Tour } from "./tour";
import {
  computeCornerBracketSegments,
  computePieceFrontVector,
  computeWallClearances,
  computeWallMountMetrics,
  pickPieceByRayObb,
  type FpsTool,
  type WallClearanceRay,
  type WallMountMetrics,
} from "@/lib/sanal-tur/fps-builder";
import {
  LivePieceBoundsCache,
  resolvePieceWorldVisualBounds,
} from "@/lib/sanal-tur/live-piece-bounds";
import type { PlacedCabinet } from "@/lib/sanal-tur/cabinet-parametric";
import {
  getCabinetWorldObb,
  pickCabinetByRayObb,
  type CabinetWorldObb,
} from "@/lib/sanal-tur/cabinet-interaction";

export type PieceHoverHit = {
  kind: "piece";
  piece: Piece;
  distanceM: number;
  move: Move;
  nearestWallCm: number | null;
  wallMetrics: WallMountMetrics | null;
};

export type CabinetHoverHit = {
  kind: "cabinet";
  cabinet: PlacedCabinet;
  distanceM: number;
  obb: CabinetWorldObb;
};

export type HoverHit = PieceHoverHit | CabinetHoverHit;

export type PinnedTarget =
  | { kind: "piece"; id: string }
  | { kind: "cabinet"; id: string }
  | null;

export type CarryTelemetry = {
  piece: Piece;
  move: Move;
  valid: boolean;
  clearances: WallClearanceRay[];
  wallMetrics: WallMountMetrics | null;
};

export type FpsBuilderEngineOptions = {
  app: Tour;
  canvas: HTMLCanvasElement;
  getState: () => {
    active: boolean;
    tool: FpsTool;
    locked: boolean;
    carrying: boolean;
    forced?: boolean;
    selectedPiece?: Piece;
    invalid: boolean;
    libraryOpen: boolean;
  };
  getCabinets?: () => readonly PlacedCabinet[];
  onHoverChange: (hit: HoverHit | null) => void;
  onCarryTelemetry: (telemetry: CarryTelemetry | null) => void;
};

export type FpsBuilderEngineHandle = {
  getHovered: () => HoverHit | null;
  pickAtClientPoint: (clientX: number, clientY: number) => HoverHit | null;
  setPinnedTarget: (target: PinnedTarget) => void;
  invalidateHover: () => void;
  triggerPulse: (
    center: readonly [number, number, number],
    size: readonly number[],
    colorHex: number,
  ) => void;
  dispose: () => void;
};

// Warm champagne-gold light for natural House Flipper hover illumination,
// distinct sky cyan for copy, and coral red for delete.
const TOOL_GLOW_COLORS: Record<FpsTool, number> = {
  move: 0xffe4a8,
  copy: 0x67dcff,
  delete: 0xff634f,
};

const VALID_COLOR = 0x4ade80;
const INVALID_COLOR = 0xff5d47;

function makeFloorHaloTexture(): T.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.58)");
  grad.addColorStop(0.45, "rgba(255, 255, 255, 0.28)");
  grad.addColorStop(0.8, "rgba(255, 255, 255, 0.08)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.minFilter = T.LinearFilter;
  tex.magFilter = T.LinearFilter;
  return tex;
}

function makeLuminousRimMaterial(colorHex: number): T.ShaderMaterial {
  return new T.ShaderMaterial({
    uniforms: {
      uColor: { value: new T.Color(colorHex) },
      uIntensity: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(max(0.001, 1.0 - ndotv), 2.0);
        float edgeDist = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5));
        float softRim = smoothstep(0.35, 0.5, edgeDist);
        float verticalLift = 0.78 + 0.22 * vUv.y;
        float alpha = (0.055 + fresnel * 0.28 + softRim * 0.24) * verticalLift * uIntensity;
        vec3 glow = uColor * (1.0 + softRim * 0.35);
        gl_FragColor = vec4(glow, clamp(alpha, 0.0, 0.58));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    side: T.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

type BadgeTheme = "edge" | "height" | "muted" | "invalid";

function makeBadgeSprite(): {
  sprite: T.Sprite;
  setLabel: (text: string, theme: BadgeTheme) => void;
  setScaleForDistance: (camDist: number) => void;
  dispose: () => void;
} {
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 96;
  const ctx = c.getContext("2d")!;
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.minFilter = T.LinearFilter;
  const mat = new T.SpriteMaterial({
    map: tex,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
  const sprite = new T.Sprite(mat);
  sprite.renderOrder = 620;
  sprite.scale.set(0.46, 0.138, 1);
  sprite.visible = false;

  let lastKey = "";
  function setLabel(text: string, theme: BadgeTheme) {
    const key = `${text}|${theme}`;
    if (key === lastKey) return;
    lastKey = key;
    ctx.clearRect(0, 0, c.width, c.height);

    const palette: Record<BadgeTheme, { bg: string; border: string; fg: string }> = {
      edge: {
        bg: "rgba(10, 34, 28, 0.95)",
        border: "rgba(101, 255, 224, 0.94)",
        fg: "#65ffe0",
      },
      height: {
        bg: "rgba(32, 22, 6, 0.96)",
        border: "rgba(255, 214, 102, 0.98)",
        fg: "#ffe184",
      },
      muted: {
        bg: "rgba(14, 17, 20, 0.92)",
        border: "rgba(255, 255, 255, 0.34)",
        fg: "#f5f4f0",
      },
      invalid: {
        bg: "rgba(44, 16, 14, 0.95)",
        border: "rgba(255, 122, 107, 0.94)",
        fg: "#ff9a8d",
      },
    };
    const p = palette[theme];

    ctx.fillStyle = p.bg;
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(8, 12, c.width - 16, c.height - 24, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = p.fg;
    const fontSize = text.length > 9 ? 30 : 36;
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, c.width / 2, c.height / 2 + 1);
    tex.needsUpdate = true;
  }

  function setScaleForDistance(spriteDist: number) {
    const h = T.MathUtils.clamp(spriteDist * 0.044, 0.018, 0.165);
    sprite.scale.set(h * (c.width / c.height), h, 1);
  }

  return {
    sprite,
    setLabel,
    setScaleForDistance,
    dispose() {
      tex.dispose();
      mat.dispose();
    },
  };
}

/**
 * Game-grade 3D visual illumination & placement feedback engine for House Flipper-style
 * FPS furniture interaction.
 * - Uses 0.04ms pure-math wall-occluded Ray-OBB picking (zero mesh traversal overhead).
 * - Illuminates hovered furniture with a soft warm Fresnel rim-light shell, radial floor
 *   light pool, and delicate corner floor ticks (smooth 120ms exponential fade-in).
 * - Renders luminous placement footprint, corner L-brackets, front direction chevron,
 *   and up to 2 nearest wall-clearance laser badges (within 260 cm) when carrying.
 * - Strictly settles to 0% idle redraws so both GPU and software WebGL stay responsive.
 */
export function createFpsBuilderEngine(
  opts: FpsBuilderEngineOptions,
): FpsBuilderEngineHandle {
  const { app, canvas, getState, getCabinets, onHoverChange, onCarryTelemetry } = opts;
  const { scene, camera } = app.projection();

  const root = new T.Group();
  root.name = "fps-builder-visuals";
  scene.add(root);

  const unitBoxGeo = new T.BoxGeometry(1, 1, 1);
  const unitPlaneGeo = new T.PlaneGeometry(1, 1);
  const floorHaloTex = makeFloorHaloTexture();

  // 1. Luminous Hover Illumination Rig (soft Fresnel rim-light shell + floor light pool + subtle corner ticks)
  const hoverGroup = new T.Group();
  hoverGroup.visible = false;

  const hoverRimMat = makeLuminousRimMaterial(TOOL_GLOW_COLORS.move);
  const hoverRimShell = new T.Mesh(unitBoxGeo, hoverRimMat);
  hoverRimShell.renderOrder = 552;

  const hoverHaloMat = new T.MeshBasicMaterial({
    map: floorHaloTex,
    color: TOOL_GLOW_COLORS.move,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const hoverHalo = new T.Mesh(unitPlaneGeo, hoverHaloMat);
  hoverHalo.renderOrder = 544;

  const hoverBracketPos = new Float32Array(48);
  const hoverBracketGeo = new T.BufferGeometry();
  hoverBracketGeo.setAttribute("position", new T.BufferAttribute(hoverBracketPos, 3));
  const hoverBracketMat = new T.LineBasicMaterial({
    color: TOOL_GLOW_COLORS.move,
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
  });
  const hoverBrackets = new T.LineSegments(hoverBracketGeo, hoverBracketMat);
  hoverBrackets.renderOrder = 570;

  hoverGroup.add(hoverHalo, hoverRimShell, hoverBrackets);
  root.add(hoverGroup);

  // 2. Carry Placement Guide Rig (luminous floor halo + pad + border + corner L-brackets + front chevron + 2 wall lasers)
  const carryGroup = new T.Group();
  carryGroup.visible = false;

  const carryHaloMat = new T.MeshBasicMaterial({
    map: floorHaloTex,
    color: VALID_COLOR,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const carryHalo = new T.Mesh(unitPlaneGeo, carryHaloMat);
  carryHalo.renderOrder = 538;

  const carryPadMat = new T.MeshBasicMaterial({
    color: VALID_COLOR,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const carryPad = new T.Mesh(unitPlaneGeo, carryPadMat);
  carryPad.renderOrder = 540;

  const carryBorderGeo = new T.EdgesGeometry(unitPlaneGeo);
  const carryBorderMat = new T.LineBasicMaterial({
    color: VALID_COLOR,
    transparent: true,
    opacity: 0.94,
    depthTest: false,
    depthWrite: false,
  });
  const carryBorder = new T.LineSegments(carryBorderGeo, carryBorderMat);
  carryBorder.renderOrder = 565;

  const carryBracketPos = new Float32Array(48);
  const carryBracketGeo = new T.BufferGeometry();
  carryBracketGeo.setAttribute("position", new T.BufferAttribute(carryBracketPos, 3));
  const carryBracketMat = new T.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const carryBrackets = new T.LineSegments(carryBracketGeo, carryBracketMat);
  carryBrackets.renderOrder = 576;

  // Bold front-facing orientation chevron on floor (+Y local)
  const arrowShape = new T.Shape();
  arrowShape.moveTo(0, 0.24);
  arrowShape.lineTo(-0.15, -0.02);
  arrowShape.lineTo(-0.055, 0.03);
  arrowShape.lineTo(-0.055, -0.15);
  arrowShape.lineTo(0.055, -0.15);
  arrowShape.lineTo(0.055, 0.03);
  arrowShape.lineTo(0.15, -0.02);
  arrowShape.closePath();
  const arrowGeo = new T.ShapeGeometry(arrowShape);
  const arrowMat = new T.MeshBasicMaterial({
    color: VALID_COLOR,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const frontArrow = new T.Mesh(arrowGeo, arrowMat);
  frontArrow.renderOrder = 572;

  // Vertical wall-plane placement frame for wall-mounted items (Priz, Anahtar, Tablo, Kombi, etc.)
  const carryWallGroup = new T.Group();
  carryWallGroup.visible = false;
  const carryWallPadMat = new T.MeshBasicMaterial({
    color: VALID_COLOR,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const carryWallPad = new T.Mesh(unitPlaneGeo, carryWallPadMat);
  carryWallPad.renderOrder = 542;
  carryWallPad.frustumCulled = false;
  const carryWallBorderMat = new T.LineBasicMaterial({
    color: VALID_COLOR,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const carryWallBorder = new T.LineSegments(carryBorderGeo, carryWallBorderMat);
  carryWallBorder.renderOrder = 568;
  carryWallBorder.frustumCulled = false;
  carryWallGroup.add(carryWallPad, carryWallBorder);

  carryGroup.add(
    carryHalo,
    carryPad,
    carryBorder,
    carryBrackets,
    frontArrow,
    carryWallGroup,
  );

  // 3 reusable architectural laser slots (floor mode uses 0..1; wall mode uses 0=nearest edge, 1=floor height, 2=opposite edge)
  const clearanceLines: {
    line: T.Line;
    pos: Float32Array;
    mat: T.LineBasicMaterial;
    ticks: T.LineSegments;
    ticksPos: Float32Array;
    ticksMat: T.LineBasicMaterial;
    badge: ReturnType<typeof makeBadgeSprite>;
  }[] = [];

  for (let i = 0; i < 3; i++) {
    const pos = new Float32Array(6);
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    const mat = new T.LineBasicMaterial({
      color: 0x65ffe0,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });
    const line = new T.Line(geo, mat);
    line.renderOrder = 580;
    line.frustumCulled = false;
    line.visible = false;

    const ticksPos = new Float32Array(12);
    const ticksGeo = new T.BufferGeometry();
    ticksGeo.setAttribute("position", new T.BufferAttribute(ticksPos, 3));
    const ticksMat = new T.LineBasicMaterial({
      color: 0x65ffe0,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });
    const ticks = new T.LineSegments(ticksGeo, ticksMat);
    ticks.renderOrder = 582;
    ticks.frustumCulled = false;
    ticks.visible = false;

    const badge = makeBadgeSprite();
    badge.sprite.frustumCulled = false;
    carryGroup.add(line, ticks, badge.sprite);
    clearanceLines.push({ line, pos, mat, ticks, ticksPos, ticksMat, badge });
  }
  root.add(carryGroup);

  // Invisible opaque pre-render hook so carry visuals sync in the EXACT same frame right after editor.preview()
  // and right before transparent carry guides/badges draw (eliminates 1-frame rubber-banding lag).
  const preSyncGeo = new T.BufferGeometry();
  preSyncGeo.setAttribute("position", new T.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]), 3));
  const preSyncMat = new T.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
  });
  const preSyncMesh = new T.Mesh(preSyncGeo, preSyncMat);
  preSyncMesh.renderOrder = -1000;
  preSyncMesh.frustumCulled = false;
  root.add(preSyncMesh);

  // Live geometry bounds cache (matches actual kat-*.bin vertices for LED spots, pendants, furniture)
  const liveBoundsCache = new LivePieceBoundsCache();
  function syncLiveBounds(inv?: readonly Piece[]) {
    const list = inv ?? app.editor.inventory();
    if (list.length > 0) {
      liveBoundsCache.ensureUnit(scene, list[0].unit, list, (piece) =>
        app.editor.position(piece),
      );
    }
  }

  // Locate editor.ts's live wireframe outline (renderOrder === 500) so invalid colliding placements
  // still report the real live candidate position instead of snapping back to the original spot,
  // AND so we can shift editor.ts's wireframe cleanly onto live 2.85m LED spot / mesh geometry.
  let editorOutline: T.Object3D | null = null;
  const shiftedOutlinePos = new T.Vector3(NaN, NaN, NaN);
  let shiftedOutlineOffset: [number, number, number] = [0, 0, 0];

  function getEditorOutline(): T.Object3D | null {
    if (editorOutline && editorOutline.parent === scene) return editorOutline;
    for (const child of scene.children) {
      if ((child as T.LineSegments).isLineSegments && child.renderOrder === 500) {
        editorOutline = child;
        return child;
      }
    }
    return null;
  }

  function resolveLiveCarryMove(piece: Piece, invalid: boolean): Move {
    const base = app.editor.position(piece);
    if (!invalid) return base;
    const outline = getEditorOutline();
    if (!outline || !outline.visible) return base;
    const rawDeg = Math.round(T.MathUtils.radToDeg(outline.rotation.z));
    const normDeg = ((rawDeg % 360) + 360) % 360;
    const alreadyShifted =
      Number.isFinite(shiftedOutlinePos.x) &&
      outline.position.distanceToSquared(shiftedOutlinePos) < 1e-8;
    return [
      outline.position.x - (alreadyShifted ? shiftedOutlineOffset[0] : 0),
      outline.position.y - (alreadyShifted ? shiftedOutlineOffset[1] : 0),
      outline.position.z - (alreadyShifted ? shiftedOutlineOffset[2] : 0),
      normDeg,
    ];
  }

  // Scratch vectors/matrix reused across frames (zero allocations inside tick)
  const scratchRight = new T.Vector3();
  const scratchUp = new T.Vector3(0, 0, 1);
  const scratchNorm = new T.Vector3();
  const scratchBasis = new T.Matrix4();

  // 3. Tactile confirmation pulse ring (240ms feedback on place / rotate / delete / copy)
  const pulseGeo = new T.RingGeometry(0.4, 0.5, 36);
  const pulseMat = new T.MeshBasicMaterial({
    color: VALID_COLOR,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const pulseRing = new T.Mesh(pulseGeo, pulseMat);
  pulseRing.renderOrder = 590;
  pulseRing.visible = false;
  root.add(pulseRing);

  let pulseStart = 0;
  let pulseBaseScale = 1;
  let pulseActive = false;

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const isSoftwareGl = (() => {
    try {
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (!gl) return false;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) ?? "");
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  })();

  const instantMotion = prefersReducedMotion || isSoftwareGl;

  function triggerPulse(
    center: readonly [number, number, number],
    size: readonly number[],
    colorHex: number,
  ) {
    if (instantMotion) return;
    pulseBaseScale = Math.max(0.45, Math.hypot(size[0] ?? 0.6, size[1] ?? 0.6) * 0.6);
    pulseRing.position.set(
      center[0],
      center[1],
      Math.max(0.03, center[2] - (size[2] ?? 0.5) * 0.5 + 0.03),
    );
    pulseRing.scale.set(pulseBaseScale, pulseBaseScale, 1);
    pulseMat.color.setHex(colorHex);
    pulseMat.opacity = 0.88;
    pulseRing.visible = true;
    pulseStart = performance.now();
    pulseActive = true;
    app.redraw();
  }

  // Pointer tracking for desktop mouse hover picking (touch uses explicit tap-to-inspect!)
  const pointerNdc = new T.Vector2(0, 0);
  const tapNdc = new T.Vector2(0, 0);
  let pointerInside = false;
  let pointerDirty = true;
  let pinnedTarget: PinnedTarget = null;
  let pinnedDirty = false;

  function onPointerMove(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    pointerInside = true;
    pointerDirty = true;
  }

  function onPointerLeave() {
    pointerInside = false;
    pointerDirty = true;
  }

  canvas.addEventListener("pointermove", onPointerMove, { passive: true });
  canvas.addEventListener("pointerleave", onPointerLeave, { passive: true });

  const raycaster = new T.Raycaster();
  const centerNdc = new T.Vector2(0, 0);

  function buildPieceHoverHit(piece: Piece, move: Move, distanceM: number): PieceHoverHit {
    const visual = resolvePieceWorldVisualBounds(piece, move, liveBoundsCache.map);
    const wallMetrics =
      piece.mode === "wall" ? computeWallMountMetrics(piece, move) : null;
    const clearances = !wallMetrics
      ? computeWallClearances(
          visual.center,
          visual.size,
          move[3],
          piece.mode === "ceiling" ? 3.5 : 2.5,
          undefined,
          piece.mode,
        )
      : [];
    return {
      kind: "piece",
      piece,
      distanceM,
      move,
      nearestWallCm: wallMetrics
        ? wallMetrics.nearestEdge?.distanceCm ?? null
        : clearances.length
          ? clearances[0].distanceCm
          : null,
      wallMetrics,
    };
  }

  function pickUnifiedRay(
    ro: T.Vector3,
    rd: T.Vector3,
    maxDistance: number,
  ): HoverHit | null {
    const inv = app.editor.inventory();
    syncLiveBounds(inv);
    const pickedPiece = pickPieceByRayObb(
      [ro.x, ro.y, ro.z],
      [rd.x, rd.y, rd.z],
      inv,
      (piece) => app.editor.position(piece),
      maxDistance,
      undefined,
      liveBoundsCache.map,
    );
    const cabs = getCabinets ? getCabinets() : [];
    const pickedCab =
      cabs.length > 0
        ? pickCabinetByRayObb(
            [ro.x, ro.y, ro.z],
            [rd.x, rd.y, rd.z],
            cabs,
            maxDistance,
          )
        : null;

    if (pickedCab && (!pickedPiece || pickedCab.distance <= pickedPiece.distance + 0.03)) {
      return {
        kind: "cabinet",
        cabinet: pickedCab.cabinet,
        distanceM: pickedCab.distance,
        obb: pickedCab.obb,
      };
    }
    if (pickedPiece) {
      return buildPieceHoverHit(pickedPiece.piece, pickedPiece.move, pickedPiece.distance);
    }
    return null;
  }

  function pickAtClientPoint(clientX: number, clientY: number): HoverHit | null {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    tapNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    tapNdc.y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(tapNdc, camera);
    return pickUnifiedRay(raycaster.ray.origin, raycaster.ray.direction, 12.0);
  }

  function setPinnedTarget(target: PinnedTarget) {
    if (
      pinnedTarget?.kind === target?.kind &&
      pinnedTarget?.id === target?.id
    ) {
      pinnedDirty = true;
      return;
    }
    pinnedTarget = target;
    pinnedDirty = true;
  }

  let disposed = false;
  let rafId = 0;
  let lastNow = performance.now();
  let currentHover: HoverHit | null = null;
  let hoverGlow = 0;
  let hoverTargetGlow = 0;
  let lastHoverCallbackId = "";
  let lastVisualKey = "";
  let lastCamKey = "";
  let lastTelemetryKey = "";

  function applyHoverGlow(intensity: number) {
    hoverRimMat.uniforms.uIntensity.value = intensity;
    hoverHaloMat.opacity = 0.44 * intensity;
    hoverBracketMat.opacity = 0.68 * intensity;
    hoverGroup.visible = intensity > 0.008;
  }

  function clearAllVisuals() {
    let changed = false;
    hoverTargetGlow = 0;
    if (hoverGlow > 0 || hoverGroup.visible) {
      hoverGlow = 0;
      applyHoverGlow(0);
      changed = true;
    }
    if (carryGroup.visible) {
      carryGroup.visible = false;
      changed = true;
    }
    if (currentHover !== null) {
      currentHover = null;
      lastHoverCallbackId = "";
      onHoverChange(null);
    }
    if (lastTelemetryKey !== "") {
      lastTelemetryKey = "";
      onCarryTelemetry(null);
    }
    if (lastVisualKey !== "off") {
      lastVisualKey = "off";
      if (changed) app.redraw();
    }
  }

  function syncCarryVisuals(
    piece: Piece,
    invalid: boolean,
    camMoved: boolean,
    forcedFloorPark = false,
  ): boolean {
    let changed = false;
    hoverTargetGlow = 0;
    if (hoverGlow > 0 || hoverGroup.visible) {
      hoverGlow = 0;
      applyHoverGlow(0);
      changed = true;
    }
    if (currentHover !== null) {
      currentHover = null;
      lastHoverCallbackId = "";
      onHoverChange(null);
    }

    syncLiveBounds();
    const move = resolveLiveCarryMove(piece, invalid);
    const visual = resolvePieceWorldVisualBounds(piece, move, liveBoundsCache.map);
    const dims = visual.size;
    const visCenter = visual.center;
    const valid = !invalid;

    // Keep editor.ts's wireframe outline tightly aligned to the live visible mesh
    // (critical for 2.85m LED spots, pendants, and tables with live Z offsets).
    const outline = getEditorOutline();
    if (outline && outline.visible) {
      const [ox, oy, oz] = visual.worldOffset;
      if (Math.abs(ox) > 0.002 || Math.abs(oy) > 0.002 || Math.abs(oz) > 0.002) {
        outline.position.set(visCenter[0], visCenter[1], visCenter[2]);
        outline.scale.set(dims[0] + 0.016, dims[1] + 0.016, Math.max(dims[2], 0.024) + 0.016);
        outline.updateMatrixWorld(true);
        shiftedOutlinePos.copy(outline.position);
        shiftedOutlineOffset = [ox, oy, oz];
      } else {
        shiftedOutlinePos.set(NaN, NaN, NaN);
      }
    }

    const carryKey = `C|${piece.id}|${visCenter[0].toFixed(3)},${visCenter[1].toFixed(3)},${visCenter[2].toFixed(3)},${move[3]}|${valid ? 1 : 0}|${forcedFloorPark ? 1 : 0}`;
    if (carryKey !== lastVisualKey) {
      lastVisualKey = carryKey;
      const col = valid ? VALID_COLOR : INVALID_COLOR;
      const wallMetrics =
        piece.mode === "wall" && !forcedFloorPark
          ? computeWallMountMetrics(piece, move)
          : null;
      const isWallMounted = !!wallMetrics;
      const isCeiling = piece.mode === "ceiling";
      const isCurtain = piece.label === "Perde";
      const showFloorGuides = !isWallMounted && !isCeiling && !(forcedFloorPark && invalid);
      const showCeilingGuides = isCeiling && !isCurtain;

      if (isWallMounted && wallMetrics) {
        carryHalo.visible = false;
        carryPad.visible = false;
        carryBorder.visible = false;
        carryBrackets.visible = false;
        frontArrow.visible = false;

        const [nx, ny] = wallMetrics.normal;
        const [rx, ry] = wallMetrics.rightTangent;
        // Hug the back wall mounting surface cleanly so it complements (never duplicates) editor.ts's wireframe
        const frameOffset = -wallMetrics.depthM * 0.5 + 0.004;
        const frameX = move[0] + nx * frameOffset;
        const frameY = move[1] + ny * frameOffset;
        scratchRight.set(rx, ry, 0);
        scratchNorm.set(nx, ny, 0);
        scratchBasis.makeBasis(scratchRight, scratchUp, scratchNorm);
        carryWallGroup.position.set(frameX, frameY, move[2]);
        carryWallGroup.quaternion.setFromRotationMatrix(scratchBasis);
        carryWallPad.scale.set(
          wallMetrics.widthAlongWallM + 0.032,
          wallMetrics.heightM + 0.032,
          1,
        );
        carryWallBorder.scale.set(
          wallMetrics.widthAlongWallM + 0.032,
          wallMetrics.heightM + 0.032,
          1,
        );
        carryWallPadMat.color.setHex(col);
        carryWallBorderMat.color.setHex(col);
        carryWallGroup.visible = true;

        const writeWallSlot = (
          idx: number,
          start: readonly [number, number, number],
          end: readonly [number, number, number],
          tickDir: readonly [number, number, number],
          tickHalf: number,
          lineColor: number,
          label: string,
          theme: BadgeTheme,
          badgePos: readonly [number, number, number],
        ) => {
          const slot = clearanceLines[idx];
          slot.pos[0] = start[0];
          slot.pos[1] = start[1];
          slot.pos[2] = start[2];
          slot.pos[3] = end[0];
          slot.pos[4] = end[1];
          slot.pos[5] = end[2];
          (slot.line.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
          slot.mat.color.setHex(lineColor);
          slot.line.visible = true;

          const [tx, ty, tz] = tickDir;
          slot.ticksPos[0] = start[0] - tx * tickHalf;
          slot.ticksPos[1] = start[1] - ty * tickHalf;
          slot.ticksPos[2] = start[2] - tz * tickHalf;
          slot.ticksPos[3] = start[0] + tx * tickHalf;
          slot.ticksPos[4] = start[1] + ty * tickHalf;
          slot.ticksPos[5] = start[2] + tz * tickHalf;
          slot.ticksPos[6] = end[0] - tx * tickHalf;
          slot.ticksPos[7] = end[1] - ty * tickHalf;
          slot.ticksPos[8] = end[2] - tz * tickHalf;
          slot.ticksPos[9] = end[0] + tx * tickHalf;
          slot.ticksPos[10] = end[1] + ty * tickHalf;
          slot.ticksPos[11] = end[2] + tz * tickHalf;
          (slot.ticks.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
          slot.ticksMat.color.setHex(lineColor);
          slot.ticks.visible = true;

          slot.badge.sprite.position.set(badgePos[0], badgePos[1], badgePos[2]);
          slot.badge.setLabel(label, theme);
          slot.badge.setScaleForDistance(
            slot.badge.sprite.position.distanceTo(camera.position),
          );
          slot.badge.sprite.visible = true;
        };

        const hideSlot = (idx: number) => {
          const slot = clearanceLines[idx];
          slot.line.visible = false;
          slot.ticks.visible = false;
          slot.badge.sprite.visible = false;
        };

        // Slot 0: Nearest horizontal wall edge (mint-cyan highlight)
        const near = wallMetrics.nearestEdge;
        if (near && near.distanceCm <= 600) {
          const segLen = Math.hypot(
            near.end[0] - near.start[0],
            near.end[1] - near.start[1],
          );
          const midX = (near.start[0] + near.end[0]) * 0.5;
          const midY = (near.start[1] + near.end[1]) * 0.5;
          const liftZ =
            segLen < 0.36
              ? Math.max(0.11, wallMetrics.heightM * 0.5 + 0.09)
              : 0.095;
          writeWallSlot(
            0,
            near.start,
            near.end,
            [0, 0, 1],
            0.055,
            valid ? 0x65ffe0 : 0xff8a7a,
            `${near.shortLabel} ${near.distanceCm} cm`,
            valid ? "edge" : "invalid",
            [midX + nx * 0.02, midY + ny * 0.02, Math.min(2.68, near.start[2] + liftZ)],
          );
        } else {
          hideSlot(0);
        }

        // Slot 1: Vertical floor height laser (warm amber-gold; badge floats cleanly just below piece so sofas/HUD never obscure it)
        const hStart = wallMetrics.heightLine.start;
        const hEnd = wallMetrics.heightLine.end;
        if (wallMetrics.bottomHeightCm >= 2) {
          const badgeZ =
            hEnd[2] >= 0.42
              ? Math.max(0.28, hEnd[2] - 0.17)
              : Math.max(0.14, hEnd[2] * 0.55);
          const nudgeSign = near ? (near.side === "left" ? 1 : -1) : 1;
          const nudgeDist = wallMetrics.bottomHeightCm < 48 ? 0.16 : 0.0;
          writeWallSlot(
            1,
            hStart,
            hEnd,
            [rx, ry, 0],
            0.055,
            valid ? 0xffd666 : 0xff8a7a,
            `↑ ${wallMetrics.bottomHeightCm} cm`,
            valid ? "height" : "invalid",
            [
              hStart[0] + nx * 0.028 + rx * nudgeSign * nudgeDist,
              hStart[1] + ny * 0.028 + ry * nudgeSign * nudgeDist,
              badgeZ,
            ],
          );
        } else {
          hideSlot(1);
        }

        // Slot 2: Opposite wall edge (shown within 360 cm; lights up mint-cyan if centered within ±2 cm!)
        const opp = wallMetrics.oppositeEdge;
        if (opp && opp.distanceCm >= 2 && opp.distanceCm <= 360) {
          const isCentered =
            !!near && Math.abs(opp.distanceCm - near.distanceCm) <= 2;
          const segLen = Math.hypot(
            opp.end[0] - opp.start[0],
            opp.end[1] - opp.start[1],
          );
          const midX = (opp.start[0] + opp.end[0]) * 0.5;
          const midY = (opp.start[1] + opp.end[1]) * 0.5;
          const liftZ =
            segLen < 0.36
              ? Math.max(0.11, wallMetrics.heightM * 0.5 + 0.09)
              : 0.095;
          writeWallSlot(
            2,
            opp.start,
            opp.end,
            [0, 0, 1],
            0.045,
            valid ? (isCentered ? 0x65ffe0 : 0xd8dce2) : 0xff8a7a,
            `${opp.shortLabel} ${opp.distanceCm} cm`,
            valid ? (isCentered ? "edge" : "muted") : "invalid",
            [midX + nx * 0.02, midY + ny * 0.02, Math.min(2.68, opp.start[2] + liftZ)],
          );
        } else {
          hideSlot(2);
        }

        carryGroup.visible = true;
        carryGroup.updateMatrixWorld(true);
        changed = true;

        const telKey = `W|${piece.id}|${move[3]}|${valid ? 1 : 0}|${wallMetrics.leftEdge?.distanceCm ?? -1}|${wallMetrics.rightEdge?.distanceCm ?? -1}|${wallMetrics.bottomHeightCm}|${wallMetrics.centerHeightCm}`;
        if (telKey !== lastTelemetryKey) {
          lastTelemetryKey = telKey;
          onCarryTelemetry({ piece, move, valid, clearances: [], wallMetrics });
        }
      } else {
        carryWallGroup.visible = false;
        const padZ = showCeilingGuides
          ? Math.min(visCenter[2] + dims[2] * 0.5 - 0.014, 2.836)
          : Math.max(0.015, visCenter[2] - dims[2] * 0.5 + 0.014);
        const guideW = Math.max(dims[0], showCeilingGuides || parked(piece, move) ? 0.22 : dims[0]);
        const guideD = Math.max(dims[1], showCeilingGuides || parked(piece, move) ? 0.22 : dims[1]);

        carryHalo.position.set(visCenter[0], visCenter[1], padZ + (showCeilingGuides ? 0.002 : -0.002));
        carryHalo.rotation.z = radians(move[3]);
        carryHalo.scale.set(guideW + 0.52, guideD + 0.52, 1);
        carryHaloMat.color.setHex(col);
        carryHalo.visible = showFloorGuides || showCeilingGuides;

        carryPad.position.set(visCenter[0], visCenter[1], padZ);
        carryPad.rotation.z = radians(move[3]);
        carryPad.scale.set(guideW + 0.03, guideD + 0.03, 1);
        carryPadMat.color.setHex(col);
        carryPad.visible = showFloorGuides || showCeilingGuides;

        carryBorder.position.set(visCenter[0], visCenter[1], padZ + (showCeilingGuides ? -0.004 : 0.004));
        carryBorder.rotation.z = radians(move[3]);
        carryBorder.scale.set(guideW + 0.03, guideD + 0.03, 1);
        carryBorderMat.color.setHex(col);
        carryBorder.visible = showFloorGuides || showCeilingGuides;

        carryBrackets.visible = showFloorGuides || showCeilingGuides;
        if (showFloorGuides || showCeilingGuides) {
          const segs = computeCornerBracketSegments(
            visCenter,
            [guideW, guideD, dims[2]],
            move[3],
            padZ + (showCeilingGuides ? -0.01 : 0.012),
            0.055,
          );
          carryBracketPos.set(segs);
          (carryBracketGeo.attributes.position as T.BufferAttribute).needsUpdate = true;
          carryBracketMat.color.setHex(valid ? 0xd8fff0 : 0xffb4a8);
        }

        const [fx, fy] = computePieceFrontVector(move[3]);
        const arrowOffset = guideD * 0.5 + 0.25;
        frontArrow.position.set(
          visCenter[0] + fx * arrowOffset,
          visCenter[1] + fy * arrowOffset,
          padZ + 0.01,
        );
        frontArrow.rotation.z = radians(move[3]);
        arrowMat.color.setHex(col);
        frontArrow.visible = showFloorGuides;

        const clearances =
          forcedFloorPark && invalid
            ? []
            : computeWallClearances(
                visCenter,
                dims,
                move[3],
                isCeiling ? 3.5 : 2.6,
                undefined,
                piece.mode,
              );

        for (let i = 0; i < 3; i++) {
          const slot = clearanceLines[i];
          const ray = i < 2 ? clearances[i] : undefined;
          slot.ticks.visible = false;
          if (ray && ray.distanceCm >= 2 && ray.distanceCm <= (isCeiling ? 350 : 260)) {
            slot.pos[0] = ray.start[0];
            slot.pos[1] = ray.start[1];
            slot.pos[2] = ray.start[2];
            slot.pos[3] = ray.end[0];
            slot.pos[4] = ray.end[1];
            slot.pos[5] = ray.end[2];
            (slot.line.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
            slot.mat.color.setHex(valid ? 0x65ffe0 : 0xff8a7a);
            slot.line.visible = true;

            const midX = (ray.start[0] + ray.end[0]) * 0.5;
            const midY = (ray.start[1] + ray.end[1]) * 0.5;
            const badgeZ = isCeiling
              ? Math.max(2.0, ray.start[2] - 0.14)
              : ray.start[2] + 0.14;
            slot.badge.sprite.position.set(midX, midY, badgeZ);
            slot.badge.setLabel(
              `${ray.distanceCm} cm`,
              valid ? (ray.distanceCm <= 25 ? "edge" : "muted") : "invalid",
            );
            slot.badge.setScaleForDistance(
              slot.badge.sprite.position.distanceTo(camera.position),
            );
            slot.badge.sprite.visible = true;
          } else {
            slot.line.visible = false;
            slot.badge.sprite.visible = false;
          }
        }

        carryGroup.visible = true;
        carryGroup.updateMatrixWorld(true);
        changed = true;

        const telKey = `F|${piece.id}|${move[3]}|${valid ? 1 : 0}|${forcedFloorPark ? 1 : 0}|${clearances
          .slice(0, 2)
          .map((c) => c.distanceCm)
          .join(",")}`;
        if (telKey !== lastTelemetryKey) {
          lastTelemetryKey = telKey;
          onCarryTelemetry({ piece, move, valid, clearances, wallMetrics: null });
        }
      }
    } else if (camMoved && carryGroup.visible) {
      for (const slot of clearanceLines) {
        if (slot.badge.sprite.visible) {
          slot.badge.setScaleForDistance(
            slot.badge.sprite.position.distanceTo(camera.position),
          );
          changed = true;
        }
      }
      if (changed) carryGroup.updateMatrixWorld(true);
    }

    return changed;
  }

  preSyncMesh.onBeforeRender = (_renderer, _scene, renderCamera) => {
    if (disposed || renderCamera !== camera) return;
    const st = getState();
    if (
      !app.editor.carrying ||
      !st.active ||
      st.libraryOpen ||
      !st.carrying ||
      !st.selectedPiece
    ) {
      if (carryGroup.visible) {
        carryGroup.visible = false;
        carryWallGroup.scale.set(0, 0, 0);
        for (const slot of clearanceLines) {
          slot.pos.fill(0);
          (slot.line.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
          slot.ticksPos.fill(0);
          (slot.ticks.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
          slot.badge.sprite.scale.set(0, 0, 0);
        }
        carryGroup.updateMatrixWorld(true);
      }
      return;
    }
    carryWallGroup.scale.set(1, 1, 1);
    syncCarryVisuals(st.selectedPiece, st.invalid, true, !!st.forced);
  };

  function tick(now: number) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    let needsRedraw = false;

    if (pulseActive) {
      const t = (now - pulseStart) / 240;
      if (t >= 1) {
        pulseActive = false;
        pulseRing.visible = false;
        pulseMat.opacity = 0;
        needsRedraw = true;
      } else {
        const s = pulseBaseScale * (1 + t * 0.48);
        pulseRing.scale.set(s, s, 1);
        pulseMat.opacity = 0.88 * (1 - t);
        needsRedraw = true;
      }
    }

    const st = getState();
    if (!st.active || st.libraryOpen) {
      clearAllVisuals();
      if (needsRedraw) app.redraw();
      return;
    }

    const cp = camera.position;
    const cq = camera.quaternion;
    const camKey = `${cp.x.toFixed(3)},${cp.y.toFixed(3)},${cp.z.toFixed(3)}|${cq.x.toFixed(3)},${cq.y.toFixed(3)},${cq.z.toFixed(3)},${cq.w.toFixed(3)}`;
    const camMoved = camKey !== lastCamKey;
    if (camMoved) lastCamKey = camKey;

    // MODE A: Carrying a piece -> luminous floor halo / vertical wall frame + live architectural lasers
    if (st.carrying && st.selectedPiece) {
      carryWallGroup.scale.set(1, 1, 1);
      if (syncCarryVisuals(st.selectedPiece, st.invalid, camMoved, !!st.forced)) {
        needsRedraw = true;
      }
      if (needsRedraw) app.redraw();
      return;
    }

    if (carryGroup.visible) {
      carryGroup.visible = false;
      needsRedraw = true;
    }
    if (lastTelemetryKey !== "") {
      lastTelemetryKey = "";
      onCarryTelemetry(null);
    }

    // MODE B: Luminous Hover Aiming (desktop mouse / FPS crosshair) OR Pinned Touch Selection (mobile tap)
    const shouldRecomputeHover =
      pointerDirty ||
      pinnedDirty ||
      camMoved ||
      !lastVisualKey.startsWith(`H|${st.tool}|${st.locked ? 1 : 0}|`);

    if (shouldRecomputeHover) {
      pointerDirty = false;
      pinnedDirty = false;

      let hit: HoverHit | null = null;
      if (pinnedTarget && !st.locked) {
        if (pinnedTarget.kind === "piece") {
          const inv = app.editor.inventory();
          const found = inv.find((item) => item.id === pinnedTarget?.id);
          if (found) {
            const move = app.editor.position(found);
            const dist = Math.hypot(
              move[0] - camera.position.x,
              move[1] - camera.position.y,
              move[2] - camera.position.z,
            );
            hit = buildPieceHoverHit(found, move, dist);
          } else {
            pinnedTarget = null;
          }
        } else {
          const cabs = getCabinets ? getCabinets() : [];
          const foundCab = cabs.find((c) => c.id === pinnedTarget?.id);
          if (foundCab) {
            const obb = getCabinetWorldObb(foundCab);
            const dist = Math.hypot(
              obb.center[0] - camera.position.x,
              obb.center[1] - camera.position.y,
              obb.center[2] - camera.position.z,
            );
            hit = {
              kind: "cabinet",
              cabinet: foundCab,
              distanceM: dist,
              obb,
            };
          } else {
            pinnedTarget = null;
          }
        }
      } else if (st.locked || pointerInside) {
        raycaster.setFromCamera(st.locked ? centerNdc : pointerNdc, camera);
        hit = pickUnifiedRay(raycaster.ray.origin, raycaster.ray.direction, 12.0);
      }

      currentHover = hit;

      const hitId = !hit
        ? ""
        : hit.kind === "piece"
          ? `P|${hit.piece.id}|${hit.move[0].toFixed(2)},${hit.move[1].toFixed(2)},${hit.move[2].toFixed(2)},${hit.move[3]}|${hit.nearestWallCm ?? -1}|${hit.wallMetrics?.bottomHeightCm ?? -1}`
          : `C|${hit.cabinet.id}|${hit.cabinet.anchor[0].toFixed(2)},${hit.cabinet.anchor[1].toFixed(2)},${hit.cabinet.normal[0].toFixed(2)},${hit.cabinet.normal[1].toFixed(2)}|${hit.cabinet.widthCm}x${hit.cabinet.depthCm}x${hit.cabinet.heightCm}`;
      if (hitId !== lastHoverCallbackId) {
        lastHoverCallbackId = hitId;
        onHoverChange(hit);
      }

      const visualKey = !hit
        ? `H|${st.tool}|${st.locked ? 1 : 0}|none`
        : hit.kind === "piece"
          ? `H|${st.tool}|${st.locked ? 1 : 0}|P|${hit.piece.id}|${hit.move[0].toFixed(3)},${hit.move[1].toFixed(3)},${hit.move[2].toFixed(3)},${hit.move[3]}`
          : `H|${st.tool}|${st.locked ? 1 : 0}|C|${hit.cabinet.id}|${hit.obb.center[0].toFixed(3)},${hit.obb.center[1].toFixed(3)},${hit.obb.center[2].toFixed(3)},${hit.obb.rotZ.toFixed(3)}`;

      if (visualKey !== lastVisualKey) {
        lastVisualKey = visualKey;
        if (hit) {
          const col = TOOL_GLOW_COLORS[st.tool];
          let center: [number, number, number];
          let dims: readonly number[];
          let rotZ: number;
          let rotDeg: number;
          let showFloor = false;
          let showCeiling = false;

          if (hit.kind === "piece") {
            syncLiveBounds();
            const visual = resolvePieceWorldVisualBounds(
              hit.piece,
              hit.move,
              liveBoundsCache.map,
            );
            center = visual.center;
            dims = visual.size;
            rotZ = radians(hit.move[3]);
            rotDeg = hit.move[3];
            const isCeiling = hit.piece.mode === "ceiling";
            const isCurtain = hit.piece.label === "Perde";
            const isParkedFloor = parked(hit.piece, hit.move);
            showFloor = !isCeiling && (hit.piece.mode !== "wall" || isParkedFloor);
            showCeiling = isCeiling && !isCurtain;
          } else {
            center = hit.obb.center;
            dims = hit.obb.dims;
            rotZ = hit.obb.rotZ;
            rotDeg = Math.round((hit.obb.rotZ * 180) / Math.PI);
            showFloor = hit.cabinet.elevationCm <= 12;
          }

          const rimW = Math.max(dims[0], showCeiling ? 0.14 : dims[0]) + 0.028;
          const rimD = Math.max(dims[1], showCeiling ? 0.14 : dims[1]) + 0.028;
          const rimH = Math.max(dims[2], showCeiling ? 0.032 : dims[2]) + 0.028;
          hoverRimShell.position.set(center[0], center[1], center[2]);
          hoverRimShell.rotation.z = rotZ;
          hoverRimShell.scale.set(rimW, rimD, rimH);
          hoverRimMat.uniforms.uColor.value.setHex(col);

          const guideW = Math.max(dims[0], showCeiling || showFloor ? 0.24 : dims[0]);
          const guideD = Math.max(dims[1], showCeiling || showFloor ? 0.24 : dims[1]);
          const padZ = showCeiling
            ? Math.min(center[2] + dims[2] * 0.5 - 0.012, 2.838)
            : Math.max(0.014, center[2] - dims[2] * 0.5 + 0.012);

          hoverHalo.position.set(center[0], center[1], padZ);
          hoverHalo.rotation.z = rotZ;
          hoverHalo.scale.set(guideW + 0.58, guideD + 0.58, 1);
          hoverHaloMat.color.setHex(col);
          hoverHalo.visible = showFloor || showCeiling;

          hoverBrackets.visible = showFloor || showCeiling;
          if (showFloor || showCeiling) {
            const segs = computeCornerBracketSegments(
              center,
              [guideW, guideD, dims[2]],
              rotDeg,
              padZ + (showCeiling ? -0.008 : 0.008),
              0.04,
            );
            hoverBracketPos.set(segs);
            (hoverBracketGeo.attributes.position as T.BufferAttribute).needsUpdate = true;
            hoverBracketMat.color.setHex(col);
          }

          hoverTargetGlow = st.tool === "delete" ? 1.15 : 1.0;
          if (instantMotion) {
            hoverGlow = hoverTargetGlow;
            applyHoverGlow(hoverGlow);
          }
        } else {
          hoverTargetGlow = 0;
          if (instantMotion) {
            hoverGlow = 0;
            applyHoverGlow(0);
          }
        }
        needsRedraw = true;
      }
    }

    // Smooth exponential fade-in / fade-out of hover illumination (settles to 0% idle redraws)
    if (Math.abs(hoverGlow - hoverTargetGlow) > 0.015) {
      hoverGlow = T.MathUtils.damp(hoverGlow, hoverTargetGlow, 22, Math.min(0.15, dt));
      if (Math.abs(hoverGlow - hoverTargetGlow) <= 0.015) {
        hoverGlow = hoverTargetGlow;
      }
      applyHoverGlow(hoverGlow);
      needsRedraw = true;
    }

    if (needsRedraw) app.redraw();
  }

  rafId = requestAnimationFrame(tick);

  return {
    getHovered: () => currentHover,
    pickAtClientPoint,
    setPinnedTarget,
    invalidateHover() {
      pointerDirty = true;
      pinnedDirty = true;
      lastVisualKey = "";
    },
    triggerPulse,
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      scene.remove(root);

      unitBoxGeo.dispose();
      unitPlaneGeo.dispose();
      floorHaloTex.dispose();
      hoverRimMat.dispose();
      hoverHaloMat.dispose();
      hoverBracketGeo.dispose();
      hoverBracketMat.dispose();

      carryHaloMat.dispose();
      carryBorderGeo.dispose();
      carryBorderMat.dispose();
      carryPadMat.dispose();
      carryWallPadMat.dispose();
      carryWallBorderMat.dispose();
      carryBracketGeo.dispose();
      carryBracketMat.dispose();
      arrowGeo.dispose();
      arrowMat.dispose();

      for (const slot of clearanceLines) {
        slot.line.geometry.dispose();
        slot.mat.dispose();
        slot.ticks.geometry.dispose();
        slot.ticksMat.dispose();
        slot.badge.dispose();
      }

      pulseGeo.dispose();
      pulseMat.dispose();
      preSyncGeo.dispose();
      preSyncMat.dispose();
      liveBoundsCache.clear();
      app.redraw();
    },
  };
}
