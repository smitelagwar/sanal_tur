import * as T from "three/src/Three.js";
import { binary, decode } from "./surface";
import type { CatalogRoom } from "@/lib/sanal-tur/catalog";
import {
  buildDollhouseUnitPins,
  clamp,
  computeDollhouseBounds,
  computeDollhouseCameraPosition,
  DOLLHOUSE_DEFAULT_CUT_HEIGHT,
  DOLLHOUSE_MAX_CUT_HEIGHT,
  DOLLHOUSE_MAX_POLAR,
  DOLLHOUSE_MIN_CUT_HEIGHT,
  DOLLHOUSE_MIN_POLAR,
  getDollhouseViewPreset,
  pickDollhouseRoomAtPoint,
  type DollhouseOrbitState,
  type DollhousePreset,
  type DollhouseScope,
  type UnitSummaryPin,
} from "@/lib/sanal-tur/dollhouse-cinema";

import {
  computeSingleRoomFocusOrbit,
  formatAzimuthDegrees,
} from "@/lib/sanal-tur/pano-walk";

export type DollhouseStudioTheme = "dark" | "light";

export type DollhousePinProjection = {
  key: string;
  x: number;
  y: number;
  visible: boolean;
};

export type DollhouseEngineOptions = {
  canvas: HTMLCanvasElement;
  rooms: readonly CatalogRoom[];
  units: readonly number[];
  unitLabels?: Record<string, string>;
  initialUnit: number;
  currentRoomId: number;
  initialScope: DollhouseScope;
  initialStudioTheme?: DollhouseStudioTheme;
  night: boolean;
  onPinPositions: (pins: DollhousePinProjection[]) => void;
  onFloorClickRoom: (room: CatalogRoom) => void;
  onFloorClickUnit: (unit: number) => void;
  onInteract?: () => void;
  onAzimuthChange?: (formattedDeg: string) => void;
  onAutoRotateChange?: (rotating: boolean) => void;
  onLoadUnitsState?: (loading: boolean) => void;
  onZoneCount?: (count: number) => void;
};

export type DollhouseEngineHandle = {
  setScope: (scope: DollhouseScope, unit: number) => void;
  setPreset: (preset: DollhousePreset) => void;
  setCutHeight: (meters: number) => void;
  setNight: (night: boolean) => void;
  setStudioTheme: (theme: DollhouseStudioTheme) => void;
  setAutoRotate: (enabled: boolean) => void;
  focusRoom: (room: CatalogRoom | null) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  diveToRoom: (room: CatalogRoom, onDone: () => void) => void;
  dispose: () => void;
};

const DOLLHOUSE_VERT = `
attribute vec4 tint;
attribute vec4 finish;
attribute vec3 light;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vTint;
varying vec4 vFinish;
varying vec3 vLight;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vTint = tint;
  vFinish = finish;
  vLight = light;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const DOLLHOUSE_FRAG = `
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vTint;
varying vec4 vFinish;
varying vec3 vLight;
uniform float uCutZ;
uniform float uDusk;
uniform float uIsGlass;
void main() {
  // Real architectural horizontal section cut
  if (vWorldPos.z > uCutZ) discard;

  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;

  // Architectural section-cut top rim on sliced vertical walls (dark walnut/charcoal cap)
  float nearCut = smoothstep(uCutZ - 0.055, uCutZ - 0.012, vWorldPos.z);
  float isVertical = 1.0 - smoothstep(0.35, 0.72, abs(N.z));
  float cutCap = nearCut * isVertical;

  vec3 base = vTint.rgb;
  float kind = floor(vTint.a * 255.0 + 0.5);

  // Subtle architectural warmth for wood/parquet and stone accents
  if (kind == 2.0) base *= vec3(1.04, 0.98, 0.90);
  if (kind == 3.0) base *= vec3(0.95, 0.86, 0.76);
  if (kind == 11.0) base = vec3(0.18, 0.19, 0.22);

  // Crisp architectural studio lighting + baked AO & indoor radiance
  float ao = clamp(vLight.r, 0.15, 1.0);
  float indoor = clamp(vLight.g, 0.0, 1.0);
  float sunDot = clamp(dot(N, normalize(vec3(0.44, -0.36, 0.82))), 0.0, 1.0);
  float fillDot = clamp(dot(N, normalize(vec3(-0.5, 0.45, 0.6))), 0.0, 1.0);

  vec3 dayLight = vec3(0.64, 0.62, 0.59)
    + vec3(0.46, 0.43, 0.38) * sunDot
    + vec3(0.14, 0.15, 0.18) * fillDot
    + vec3(0.18, 0.14, 0.10) * indoor;

  vec3 nightLight = vec3(0.24, 0.25, 0.30)
    + vec3(0.18, 0.19, 0.24) * sunDot
    + vec3(0.72, 0.54, 0.34) * indoor;

  vec3 illum = mix(dayLight, nightLight, uDusk) * (0.48 + 0.52 * ao);
  vec3 color = base * illum;

  // Emissive architectural lamps glow gently in dollhouse view
  if (vFinish.a > 0.01) {
    color = mix(vec3(1.15, 1.05, 0.92), vec3(1.35, 1.08, 0.72), uDusk);
  }

  // Crisp architectural cutaway wall rim
  vec3 rimColor = mix(vec3(0.21, 0.19, 0.17), vec3(0.32, 0.28, 0.23), uDusk);
  color = mix(color, rimColor, cutCap * 0.88);

  // Soft tone compression
  color = color / (1.0 + color * 0.18);
  color = pow(max(color, vec3(0.0)), vec3(1.0 / 1.04));

  float alpha = uIsGlass > 0.5 ? min(vFinish.b, 0.34) : 1.0;
  gl_FragColor = vec4(color, alpha);
}
`;

const PLINTH_VERT = `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PLINTH_FRAG = `
varying vec3 vWorldPos;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uDusk;
uniform float uLightStudio;
void main() {
  float d = length(vWorldPos.xy - uCenter);
  float fade = 1.0 - smoothstep(uRadius * 0.75, uRadius * 1.95, d);
  if (fade < 0.004) discard;

  // Subtle 1m architectural drafting grid
  vec2 g = abs(fract(vWorldPos.xy - 0.5) - 0.5) / max(fwidth(vWorldPos.xy), vec2(0.001));
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  vec3 darkBase = mix(vec3(0.11, 0.105, 0.098), vec3(0.075, 0.082, 0.105), uDusk);
  vec3 darkGrid = mix(vec3(0.26, 0.23, 0.19), vec3(0.20, 0.22, 0.28), uDusk);
  vec3 lightBase = vec3(0.955, 0.938, 0.905);
  vec3 lightGrid = vec3(0.79, 0.75, 0.68);
  vec3 base = mix(darkBase, lightBase, uLightStudio * (1.0 - uDusk));
  vec3 gridCol = mix(darkGrid, lightGrid, uLightStudio * (1.0 - uDusk));
  vec3 col = mix(base, gridCol, line * mix(0.24, 0.34, uLightStudio));
  gl_FragColor = vec4(col, fade * 0.92);
}
`;

function isSoftwareWebGlContext(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null,
): boolean {
  if (!gl) return true;
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? "");
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function createDollhouseEngine(
  opts: DollhouseEngineOptions,
): DollhouseEngineHandle {
  const {
    canvas,
    rooms,
    units,
    unitLabels,
    currentRoomId,
    onPinPositions,
    onFloorClickRoom,
    onFloorClickUnit,
    onInteract,
    onLoadUnitsState,
    onZoneCount,
  } = opts;

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const preferNoMsaa =
    typeof navigator !== "undefined" &&
    (navigator.webdriver === true ||
      /HeadlessChrome|SwiftShader/i.test(navigator.userAgent));

  let renderer: T.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: !preferNoMsaa,
      powerPreference: preferNoMsaa ? "default" : "high-performance",
    });
  } catch {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "default",
    });
  }
  const isSoftwareGl =
    preferNoMsaa || isSoftwareWebGlContext(renderer.getContext());
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
  );

  const scene = new T.Scene();
  const bgDay = new T.Color(0x191715);
  const bgLightStudio = new T.Color(0xf6f2eb);
  const bgNight = new T.Color(0x10131b);
  let studioTheme: DollhouseStudioTheme = opts.initialStudioTheme ?? "dark";
  let isNight = opts.night;
  const applyBackground = () => {
    if (isNight) {
      scene.background = bgNight.clone();
    } else if (studioTheme === "light") {
      scene.background = bgLightStudio.clone();
    } else {
      scene.background = bgDay.clone();
    }
  };
  applyBackground();

  const camera = new T.PerspectiveCamera(46, 16 / 9, 0.15, 160);
  camera.up.set(0, 0, 1);

  const uCutZ = { value: DOLLHOUSE_DEFAULT_CUT_HEIGHT };
  const uDusk = { value: opts.night ? 1 : 0 };
  const uLightStudio = { value: studioTheme === "light" ? 1 : 0 };

  const opaqueMat = new T.ShaderMaterial({
    uniforms: { uCutZ, uDusk, uIsGlass: { value: 0 } },
    vertexShader: DOLLHOUSE_VERT,
    fragmentShader: DOLLHOUSE_FRAG,
    side: T.DoubleSide,
  });

  const glassMat = new T.ShaderMaterial({
    uniforms: { uCutZ, uDusk, uIsGlass: { value: 1 } },
    vertexShader: DOLLHOUSE_VERT,
    fragmentShader: DOLLHOUSE_FRAG,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  });

  const materials: T.Material[] = [opaqueMat, glassMat];

  // Subtle architectural drafting table plinth underneath the floor
  const uPlinthCenter = { value: new T.Vector2(23.65, 11.65) };
  const uPlinthRadius = { value: 18 };
  const plinthMat = new T.ShaderMaterial({
    uniforms: {
      uCenter: uPlinthCenter,
      uRadius: uPlinthRadius,
      uDusk,
      uLightStudio,
    },
    vertexShader: PLINTH_VERT,
    fragmentShader: PLINTH_FRAG,
    transparent: true,
    depthWrite: false,
  });
  const plinthGeo = new T.PlaneGeometry(110, 110);
  const plinth = new T.Mesh(plinthGeo, plinthMat);
  plinth.position.set(23.65, 11.65, -0.22);
  scene.add(plinth);

  // Subtle champagne-gold marker showing the user's current room inside the 3D dollhouse
  const currentRoom = rooms.find((r) => r.id === currentRoomId) ?? rooms[0];
  const beaconGroup = new T.Group();
  const beaconRingGeo = new T.RingGeometry(0.28, 0.42, 32);
  const beaconRingMat = new T.MeshBasicMaterial({
    color: 0xd9b46e,
    transparent: true,
    opacity: 0.92,
    side: T.DoubleSide,
    depthTest: false,
  });
  const beaconDotGeo = new T.CircleGeometry(0.16, 24);
  const beaconDotMat = new T.MeshBasicMaterial({
    color: 0xfff4d6,
    transparent: true,
    opacity: 0.96,
    side: T.DoubleSide,
    depthTest: false,
  });
  const beaconRing = new T.Mesh(beaconRingGeo, beaconRingMat);
  const beaconDot = new T.Mesh(beaconDotGeo, beaconDotMat);
  beaconRing.renderOrder = 20;
  beaconDot.renderOrder = 21;
  beaconGroup.add(beaconRing, beaconDot);
  if (currentRoom) {
    beaconGroup.position.set(currentRoom.x, currentRoom.y, 0.08);
  }
  scene.add(beaconGroup);

  const unitPins: UnitSummaryPin[] = buildDollhouseUnitPins(rooms, unitLabels);

  let activeScope: DollhouseScope = opts.initialScope;
  let activeUnit: number = opts.initialUnit;
  let activePreset: DollhousePreset = "isometric";
  let autoRotate = false;
  let lastReportedDeg = "";
  let disposed = false;

  const zones = new Map<number, T.Group>();
  const tasks = new Map<number, Promise<void>>();
  const abort = new AbortController();

  function getScopedRooms(): readonly CatalogRoom[] {
    if (activeScope === "floor") return rooms;
    const uRooms = rooms.filter((r) => r.unit === activeUnit);
    return uRooms.length > 0 ? uRooms : rooms;
  }

  let bounds = computeDollhouseBounds(getScopedRooms());
  const aspectInit = () =>
    Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
  const fovForAspect = (asp: number) => (asp < 0.85 ? 54 : 46);
  let targetOrbit: DollhouseOrbitState = getDollhouseViewPreset(
    bounds,
    activePreset,
    aspectInit(),
    fovForAspect(aspectInit()),
  );
  let currentOrbit: DollhouseOrbitState = { ...targetOrbit };

  // Dive-in transition state when user clicks a room
  let diveState: {
    startPos: T.Vector3;
    startLook: T.Vector3;
    endPos: T.Vector3;
    endLook: T.Vector3;
    startTime: number;
    durationMs: number;
    onDone: () => void;
  } | null = null;

  // Reusable math scratch objects (zero GC in render loop)
  const _proj = new T.Vector3();
  const _raycaster = new T.Raycaster();
  const _ndc = new T.Vector2();
  const _floorPlane = new T.Plane(new T.Vector3(0, 0, 1), -0.02);
  const _hitPt = new T.Vector3();
  const _camPos = new T.Vector3();
  const _lookPt = new T.Vector3();

  // On-demand coalesced rendering with software-WebGL afterDraw pacing
  let frameId = 0;
  let timerId = 0;
  let renderBusy = false;
  let renderDirty = false;
  let lastFrameMs = performance.now();

  function afterDraw(cb: () => void) {
    // Dollhouse is strictly on-demand (no continuous loop); a short pacing
    // timer yields to SwiftShader without risking a WebGL2 fenceSync deadlock
    // when the primary 3D tour context is active on the same page.
    timerId = window.setTimeout(cb, 32);
  }

  function updatePinProjections() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;

    const projections: DollhousePinProjection[] = [];
    if (activeScope === "floor" && units.length > 1) {
      for (const up of unitPins) {
        _proj.set(up.x, up.y, 1.35).project(camera);
        const visible =
          _proj.z > -1 &&
          _proj.z < 1 &&
          _proj.x >= -0.96 &&
          _proj.x <= 0.96 &&
          _proj.y >= -0.92 &&
          _proj.y <= 0.92;
        projections.push({
          key: `unit-${up.unit}`,
          x: (_proj.x * 0.5 + 0.5) * w,
          y: (-_proj.y * 0.5 + 0.5) * h,
          visible,
        });
      }
    } else {
      const scoped = getScopedRooms();
      for (const r of scoped) {
        _proj.set(r.x, r.y, 0.85).project(camera);
        const visible =
          _proj.z > -1 &&
          _proj.z < 1 &&
          _proj.x >= -0.95 &&
          _proj.x <= 0.95 &&
          _proj.y >= -0.9 &&
          _proj.y <= 0.9;
        projections.push({
          key: `room-${r.id}`,
          x: (_proj.x * 0.5 + 0.5) * w,
          y: (-_proj.y * 0.5 + 0.5) * h,
          visible,
        });
      }
    }

    // Fast 2D screen-space de-overlap pass so dense wet-room pins never collide
    const vis = projections.filter((p) => p.visible);
    if (vis.length > 1) {
      const compact = w < 720;
      const minDX = compact ? 92 : 132;
      const minDY = compact ? 28 : 34;
      const padX = compact ? 48 : 74;
      const topSafe = compact ? 62 : 72;
      const bottomSafe = compact ? h - 144 : h - 118;

      for (let iter = 0; iter < 8; iter++) {
        let moved = false;
        for (let i = 0; i < vis.length; i++) {
          for (let j = i + 1; j < vis.length; j++) {
            const a = vis[i];
            const b = vis[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const ox = minDX - Math.abs(dx);
            const oy = minDY - Math.abs(dy);
            if (ox > 0 && oy > 0) {
              moved = true;
              if (oy <= ox * 0.85) {
                const dir = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
                const push = oy * 0.54;
                a.y -= dir * push;
                b.y += dir * push;
              } else {
                const dir = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx);
                const push = ox * 0.52;
                a.x -= dir * push;
                b.x += dir * push;
              }
            }
          }
        }
        for (const p of vis) {
          p.x = clamp(p.x, padX, Math.max(padX, w - padX));
          p.y = clamp(p.y, topSafe, Math.max(topSafe, bottomSafe));
        }
        if (!moved) break;
      }
    }

    onPinPositions(projections);
  }

  function stepAnimation(now: number): boolean {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;

    if (diveState) {
      const t = clamp(
        (now - diveState.startTime) / Math.max(1, diveState.durationMs),
        0,
        1,
      );
      const ease = t * t * (3 - 2 * t);
      _camPos.lerpVectors(diveState.startPos, diveState.endPos, ease);
      _lookPt.lerpVectors(diveState.startLook, diveState.endLook, ease);
      camera.position.copy(_camPos);
      camera.lookAt(_lookPt);
      if (t >= 1) {
        const done = diveState.onDone;
        diveState = null;
        done();
        return false;
      }
      return true;
    }

    if (autoRotate) {
      targetOrbit.azimuth += dt * 0.34;
    }

    if (isSoftwareGl || reducedMotion) {
      currentOrbit = { ...targetOrbit };
      const [cx, cy, cz] = computeDollhouseCameraPosition(currentOrbit, "z");
      camera.position.set(cx, cy, cz);
      camera.lookAt(
        currentOrbit.targetX,
        currentOrbit.targetY,
        currentOrbit.targetZ,
      );
      return autoRotate && !reducedMotion;
    }

    const lambda = 11;
    currentOrbit.targetX = T.MathUtils.damp(
      currentOrbit.targetX,
      targetOrbit.targetX,
      lambda,
      dt,
    );
    currentOrbit.targetY = T.MathUtils.damp(
      currentOrbit.targetY,
      targetOrbit.targetY,
      lambda,
      dt,
    );
    currentOrbit.targetZ = T.MathUtils.damp(
      currentOrbit.targetZ,
      targetOrbit.targetZ,
      lambda,
      dt,
    );
    currentOrbit.azimuth = T.MathUtils.damp(
      currentOrbit.azimuth,
      targetOrbit.azimuth,
      lambda,
      dt,
    );
    currentOrbit.polar = T.MathUtils.damp(
      currentOrbit.polar,
      targetOrbit.polar,
      lambda,
      dt,
    );
    currentOrbit.distance = T.MathUtils.damp(
      currentOrbit.distance,
      targetOrbit.distance,
      lambda,
      dt,
    );

    const [cx, cy, cz] = computeDollhouseCameraPosition(currentOrbit, "z");
    camera.position.set(cx, cy, cz);
    camera.lookAt(
      currentOrbit.targetX,
      currentOrbit.targetY,
      currentOrbit.targetZ,
    );

    const deltaSum =
      Math.abs(currentOrbit.targetX - targetOrbit.targetX) +
      Math.abs(currentOrbit.targetY - targetOrbit.targetY) +
      Math.abs(currentOrbit.targetZ - targetOrbit.targetZ) +
      Math.abs(currentOrbit.azimuth - targetOrbit.azimuth) +
      Math.abs(currentOrbit.polar - targetOrbit.polar) +
      Math.abs(currentOrbit.distance - targetOrbit.distance);

    return autoRotate || deltaSum > 0.002;
  }

  function requestRender() {
    if (disposed) return;
    if (renderBusy) {
      renderDirty = true;
      return;
    }
    renderBusy = true;
    frameId = window.requestAnimationFrame((now) => {
      if (disposed) return;
      renderDirty = false;
      const keepGoing = stepAnimation(now);
      camera.updateMatrixWorld();
      renderer.render(scene, camera);
      updatePinProjections();
      const degStr = formatAzimuthDegrees(currentOrbit.azimuth);
      if (degStr !== lastReportedDeg) {
        lastReportedDeg = degStr;
        opts.onAzimuthChange?.(degStr);
      }
      const finish = () => {
        renderBusy = false;
        if (!disposed && (keepGoing || renderDirty)) {
          requestRender();
        }
      };
      if (isSoftwareGl) afterDraw(finish);
      else finish();
    });
  }

  function syncZoneVisibility() {
    for (const [id, group] of zones.entries()) {
      group.visible =
        activeScope === "floor" || id === 0 || id === activeUnit;
    }
    plinth.position.set(bounds.centerX, bounds.centerY, -0.22);
    uPlinthCenter.value.set(bounds.centerX, bounds.centerY);
    uPlinthRadius.value = Math.max(10, bounds.radius * 1.45);
    requestRender();
  }

  async function ensureZone(id: number): Promise<void> {
    if (zones.has(id)) return;
    const existing = tasks.get(id);
    if (existing) return existing;

    const task = binary(`kat-${id}`, abort.signal)
      .then((buf) => {
        if (disposed || abort.signal.aborted) return;
        const group = decode(buf, materials, id === 0);
        zones.set(id, group);
        scene.add(group);
        onZoneCount?.(zones.size);
        syncZoneVisibility();
      })
      .catch((err) => {
        tasks.delete(id);
        if (!disposed && !abort.signal.aborted) {
          console.warn("[3B Maket] Zone load failed:", id, err);
        }
      });
    tasks.set(id, task);
    return task;
  }

  async function loadRequiredZones() {
    const needed =
      activeScope === "floor"
        ? Array.from(new Set([0, ...units]))
        : Array.from(new Set([0, activeUnit]));
    const missing = needed.filter((id) => !zones.has(id));
    if (missing.length > 0) {
      onLoadUnitsState?.(true);
      await Promise.all(missing.map((id) => ensureZone(id)));
      if (!disposed) onLoadUnitsState?.(false);
    }
    if (!disposed) syncZoneVisibility();
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const asp = w / h;
    renderer.setSize(w, h, false);
    camera.aspect = asp;
    camera.fov = fovForAspect(asp);
    camera.updateProjectionMatrix();
    requestRender();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();

  // Pointer orbit, pan, pinch-zoom & short-click room dive
  const pointers = new Map<number, { x: number; y: number }>();
  let primaryId: number | null = null;
  let primaryBtn = 0;
  let downX = 0;
  let downY = 0;
  let movedTotal = 0;
  let lastPinchDist = 0;
  let lastPinchMidX = 0;
  let lastPinchMidY = 0;

  const onPointerDown = (e: PointerEvent) => {
    if (diveState) return;
    if (autoRotate) {
      autoRotate = false;
      opts.onAutoRotateChange?.(false);
    }
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      primaryId = e.pointerId;
      primaryBtn = e.button;
      downX = e.clientX;
      downY = e.clientY;
      movedTotal = 0;
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      lastPinchMidX = (pts[0].x + pts[1].x) * 0.5;
      lastPinchMidY = (pts[0].y + pts[1].y) * 0.5;
      movedTotal = 999; // never treat multi-touch pinch as a click
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId) || diveState) return;
    const prev = pointers.get(e.pointerId)!;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      if (lastPinchDist > 8 && dist > 8) {
        const ratio = lastPinchDist / dist;
        targetOrbit.distance = clamp(targetOrbit.distance * ratio, 4.5, 72);
      }
      const panScale = targetOrbit.distance * 0.0014;
      const cosA = Math.cos(targetOrbit.azimuth);
      const sinA = Math.sin(targetOrbit.azimuth);
      const pdx = midX - lastPinchMidX;
      const pdy = midY - lastPinchMidY;
      targetOrbit.targetX -= (cosA * pdx + sinA * pdy) * panScale;
      targetOrbit.targetY -= (sinA * pdx - cosA * pdy) * panScale;
      lastPinchDist = dist;
      lastPinchMidX = midX;
      lastPinchMidY = midY;
      onInteract?.();
      requestRender();
      return;
    }

    if (e.pointerId !== primaryId) return;
    movedTotal += Math.hypot(dx, dy);
    if (movedTotal > 4) onInteract?.();

    if (primaryBtn === 2 || e.shiftKey) {
      // Pan across floor plane
      const panScale = targetOrbit.distance * 0.0015;
      const cosA = Math.cos(targetOrbit.azimuth);
      const sinA = Math.sin(targetOrbit.azimuth);
      targetOrbit.targetX -= (cosA * dx + sinA * dy) * panScale;
      targetOrbit.targetY -= (sinA * dx - cosA * dy) * panScale;
    } else {
      // Smooth 360° orbit rotation
      targetOrbit.azimuth += dx * 0.0068;
      targetOrbit.polar = clamp(
        targetOrbit.polar - dy * 0.0056,
        DOLLHOUSE_MIN_POLAR,
        DOLLHOUSE_MAX_POLAR,
      );
    }
    requestRender();
  };

  const onPointerUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (e.pointerId === primaryId) {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const wasClick = primaryBtn === 0 && movedTotal < 7 && dist < 7;
      primaryId = null;

      if (wasClick && !diveState) {
        const rect = canvas.getBoundingClientRect();
        _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        _raycaster.setFromCamera(_ndc, camera);
        if (_raycaster.ray.intersectPlane(_floorPlane, _hitPt)) {
          if (activeScope === "floor" && units.length > 1) {
            const hitRoom = pickDollhouseRoomAtPoint(rooms, _hitPt.x, _hitPt.y, 4.8);
            if (hitRoom) {
              onFloorClickUnit(hitRoom.unit);
            }
          } else {
            const hitRoom = pickDollhouseRoomAtPoint(
              getScopedRooms(),
              _hitPt.x,
              _hitPt.y,
              4.2,
            );
            if (hitRoom) {
              onFloorClickRoom(hitRoom);
            }
          }
        }
      }
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (diveState) return;
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    targetOrbit.distance = clamp(targetOrbit.distance * factor, 4.5, 72);
    onInteract?.();
    requestRender();
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);

  // Kick off initial zone load & first paint
  void loadRequiredZones();
  requestRender();

  return {
    setScope(scope, unit) {
      activeScope = scope;
      activeUnit = unit;
      bounds = computeDollhouseBounds(getScopedRooms());
      targetOrbit = getDollhouseViewPreset(
        bounds,
        activePreset,
        aspectInit(),
        46,
      );
      void loadRequiredZones();
      requestRender();
    },
    setPreset(preset) {
      activePreset = preset;
      targetOrbit = getDollhouseViewPreset(
        bounds,
        preset,
        aspectInit(),
        46,
      );
      requestRender();
    },
    setCutHeight(meters) {
      uCutZ.value = clamp(
        meters,
        DOLLHOUSE_MIN_CUT_HEIGHT,
        DOLLHOUSE_MAX_CUT_HEIGHT,
      );
      requestRender();
    },
    setNight(nextNight) {
      isNight = nextNight;
      uDusk.value = nextNight ? 1 : 0;
      applyBackground();
      requestRender();
    },
    setStudioTheme(theme) {
      studioTheme = theme;
      uLightStudio.value = theme === "light" ? 1 : 0;
      applyBackground();
      requestRender();
    },
    setAutoRotate(enabled) {
      autoRotate = enabled;
      lastFrameMs = performance.now();
      opts.onAutoRotateChange?.(enabled);
      requestRender();
    },
    focusRoom(room) {
      if (!room) {
        if (currentRoom) {
          beaconGroup.position.set(currentRoom.x, currentRoom.y, 0.08);
        }
        bounds = computeDollhouseBounds(getScopedRooms());
        targetOrbit = getDollhouseViewPreset(
          bounds,
          activePreset,
          aspectInit(),
          fovForAspect(aspectInit()),
        );
        requestRender();
        return;
      }
      beaconGroup.position.set(room.x, room.y, 0.08);
      targetOrbit = computeSingleRoomFocusOrbit(
        room,
        aspectInit(),
        fovForAspect(aspectInit()),
        currentOrbit.azimuth,
      );
      requestRender();
    },
    zoomBy(factor) {
      targetOrbit.distance = clamp(targetOrbit.distance * factor, 4.5, 72);
      requestRender();
    },
    resetView() {
      bounds = computeDollhouseBounds(getScopedRooms());
      targetOrbit = getDollhouseViewPreset(
        bounds,
        activePreset,
        aspectInit(),
        46,
      );
      requestRender();
    },
    diveToRoom(room, onDone) {
      if (reducedMotion || isSoftwareGl) {
        onDone();
        return;
      }
      const [cx, cy, cz] = computeDollhouseCameraPosition(currentOrbit, "z");
      diveState = {
        startPos: new T.Vector3(cx, cy, cz),
        startLook: new T.Vector3(
          currentOrbit.targetX,
          currentOrbit.targetY,
          currentOrbit.targetZ,
        ),
        endPos: new T.Vector3(room.x, room.y, 1.85),
        endLook: new T.Vector3(
          room.x + Math.sin(room.yaw) * 2.5,
          room.y + Math.cos(room.yaw) * 2.5,
          1.45,
        ),
        startTime: performance.now(),
        durationMs: 360,
        onDone,
      };
      requestRender();
    },
    dispose() {
      disposed = true;
      abort.abort();
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timerId);
      resizeObserver.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);

      for (const group of zones.values()) {
        group.traverse((obj) => {
          if (obj instanceof T.Mesh) obj.geometry.dispose();
        });
      }
      plinthGeo.dispose();
      plinthMat.dispose();
      beaconRingGeo.dispose();
      beaconRingMat.dispose();
      beaconDotGeo.dispose();
      beaconDotMat.dispose();
      opaqueMat.dispose();
      glassMat.dispose();
      scene.clear();
      renderer.dispose();
    },
  };
}
