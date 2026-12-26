"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import {
  ArrowLeft,
  Compass,
  Image as ImageIcon,
  Map as MapIcon,
  Minus,
  Moon,
  Plus,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type { CatalogRoom, TourProject } from "@/lib/sanal-tur/catalog";
import { formatTourUnitName } from "@/lib/sanal-tur/tour-pack";
import { clamp } from "@/lib/sanal-tur/dollhouse-cinema";
import {
  buildMiniPlanData,
  computeRoomDoorwayPortals,
  findRoomRenderPhoto,
  formatAzimuthDegrees,
  nextRenderLookPreset,
  orderUnitRoomsForStrip,
  projectPortalsToViewport,
  RENDER_LOOK_ORDER,
  RENDER_LOOK_PRESETS,
  type NavGridLike,
  type RenderLookPreset,
} from "@/lib/sanal-tur/pano-walk";
import styles from "./pano-walk.module.css";

export type PanoCameraPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fovDeg: number;
};

const DEFAULT_FOV_DEG = 66;
const MIN_FOV_DEG = 40;
const MAX_FOV_DEG = 88;
const MAX_PITCH_RAD = 0.72;
const MIN_PITCH_RAD = -0.78;

function shortAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function PanoWalkOverlay({
  project,
  currentRoom,
  navGrid = null,
  renderLook,
  onChangeRenderLook,
  night,
  onToggleNight,
  onSelectRoom,
  onApplyCamera,
  onOpenFullPlan,
  onClose,
  inline = false,
}: {
  project: TourProject;
  currentRoom: CatalogRoom;
  navGrid?: NavGridLike | null;
  renderLook: RenderLookPreset;
  onChangeRenderLook: (preset: RenderLookPreset) => void;
  night: boolean;
  onToggleNight?: () => void;
  /** Called whenever the user transitions into another room (via doorway portal, room chip, or mini-plan) */
  onSelectRoom: (room: CatalogRoom) => void;
  /**
   * Called in live-3D mode (Selvi / GLB) to drive the underlying 3D camera directly.
   * Called with `null` on unmount so normal 3D controls resume cleanly.
   */
  onApplyCamera?: (pose: PanoCameraPose | null) => void;
  /** Optional callback to open the full interactive floor plan overlay */
  onOpenFullPlan?: () => void;
  /** Optional close callback (hidden when `inline` standalone pano viewer is active) */
  onClose?: (finalRoom: CatalogRoom) => void;
  /** True when embedded directly inside `pano-tour-viewer.tsx` rather than portaled over live 3D */
  inline?: boolean;
}) {
  const [activeRoom, setActiveRoom] = useState<CatalogRoom>(currentRoom);
  const [syncedCurrentRoomId, setSyncedCurrentRoomId] = useState<number>(currentRoom.id);
  if (currentRoom.id !== syncedCurrentRoomId) {
    setSyncedCurrentRoomId(currentRoom.id);
    setActiveRoom(currentRoom);
  }
  const [miniPlanOpen, setMiniPlanOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : true,
  );
  const [transitioning, setTransitioning] = useState(false);
  const [photoPeekRoomId, setPhotoPeekRoomId] = useState<number | null>(null);

  // Check whether this room has a real 360° equirectangular panorama image in TourPack
  const activePanoAsset = useMemo(() => {
    if (!project.panoramas || project.panoramas.length === 0) return null;
    return project.panoramas.find((p) => p.roomId === activeRoom.id) ?? null;
  }, [project.panoramas, activeRoom.id]);

  const unitRooms = useMemo(
    () => orderUnitRoomsForStrip(project.rooms, activeRoom.unit),
    [project.rooms, activeRoom.unit],
  );

  const miniPlan = useMemo(
    () => buildMiniPlanData(project.rooms, activeRoom.unit),
    [project.rooms, activeRoom.unit],
  );

  const portals = useMemo(
    () =>
      computeRoomDoorwayPortals({
        rooms: project.rooms,
        currentRoom: activeRoom,
        navGrid,
        explicitLinks: activePanoAsset?.links ?? null,
        maxPortals: 6,
      }),
    [project.rooms, activeRoom, navGrid, activePanoAsset],
  );

  const roomRenderPhoto = useMemo(
    () =>
      findRoomRenderPhoto({
        gallery: project.gallery,
        room: activeRoom,
        night,
      }),
    [project.gallery, activeRoom, night],
  );

  const photoPeekOpen = photoPeekRoomId === activeRoom.id && !!roomRenderPhoto;

  // Mutable camera state refs for zero-rerender 60fps smooth drag & projection
  const initialYaw =
    activePanoAsset?.initialYawDeg != null
      ? (activePanoAsset.initialYawDeg * Math.PI) / 180
      : activeRoom.yaw;

  const camRef = useRef({
    x: activeRoom.x,
    y: activeRoom.y,
    z: activeRoom.eye ?? 1.54,
    yaw: initialYaw,
    pitch: -0.06,
    fovDeg: DEFAULT_FOV_DEG,
    velYaw: 0,
    velPitch: 0,
    targetFov: DEFAULT_FOV_DEG,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const sphereHostRef = useRef<HTMLDivElement | null>(null);
  const portalElRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const fovConeRef = useRef<SVGPathElement | null>(null);
  const azimuthLabelRef = useRef<HTMLSpanElement | null>(null);

  const onApplyCameraRef = useRef(onApplyCamera);
  const onSelectRoomRef = useRef(onSelectRoom);
  const onCloseRef = useRef(onClose);
  const portalsRef = useRef(portals);
  const miniPlanRef = useRef(miniPlan);
  const activeRoomRef = useRef(activeRoom);
  const panoramasRef = useRef(project.panoramas);

  useEffect(() => {
    onApplyCameraRef.current = onApplyCamera;
    onSelectRoomRef.current = onSelectRoom;
    onCloseRef.current = onClose;
    portalsRef.current = portals;
    miniPlanRef.current = miniPlan;
    activeRoomRef.current = activeRoom;
    panoramasRef.current = project.panoramas;
  });

  // Room glide animation state
  const glideRef = useRef<{
    active: boolean;
    startMs: number;
    durationMs: number;
    fromX: number;
    fromY: number;
    fromZ: number;
    toX: number;
    toY: number;
    toZ: number;
    fromYaw: number;
    toYaw: number;
    targetRoom: CatalogRoom | null;
    switched: boolean;
  }>({
    active: false,
    startMs: 0,
    durationMs: 420,
    fromX: 0,
    fromY: 0,
    fromZ: 1.54,
    toX: 0,
    toY: 0,
    toZ: 1.54,
    fromYaw: 0,
    toYaw: 0,
    targetRoom: null,
    switched: false,
  });

  const scheduleTickRef = useRef<() => void>(() => {});

  // Update camera coordinates whenever activeRoom changes (without jump if already gliding)
  useEffect(() => {
    const yaw =
      activePanoAsset?.initialYawDeg != null
        ? (activePanoAsset.initialYawDeg * Math.PI) / 180
        : activeRoom.yaw;
    camRef.current.x = activeRoom.x;
    camRef.current.y = activeRoom.y;
    camRef.current.z = activeRoom.eye ?? 1.54;
    camRef.current.yaw = yaw;
    camRef.current.pitch = -0.06;
    camRef.current.velYaw = 0;
    camRef.current.velPitch = 0;
  }, [activeRoom, activePanoAsset]);

  // Trigger smooth doorway glide into a target room
  const transitionToRoom = useCallback((target: CatalogRoom, portalX?: number, portalY?: number) => {
    if (target.id === activeRoomRef.current.id) return;
    const c = camRef.current;
    const towardX = portalX ?? (c.x + target.x) * 0.5;
    const towardY = portalY ?? (c.y + target.y) * 0.5;
    const bearing = Math.atan2(towardX - c.x, towardY - c.y);

    setTransitioning(true);
    glideRef.current = {
      active: true,
      startMs: performance.now(),
      durationMs: 360,
      fromX: c.x,
      fromY: c.y,
      fromZ: c.z,
      toX: c.x + (towardX - c.x) * 0.55,
      toY: c.y + (towardY - c.y) * 0.55,
      toZ: c.z,
      fromYaw: c.yaw,
      toYaw: c.yaw + shortAngleDelta(c.yaw, bearing),
      targetRoom: target,
      switched: false,
    };
    scheduleTickRef.current();
  }, []);

  // Optional Three.js 360° equirectangular sphere renderer when `activePanoAsset` is present
  const sphereStateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    texture: THREE.Texture | null;
    dirty: boolean;
  } | null>(null);

  useEffect(() => {
    const host = sphereHostRef.current;
    if (!activePanoAsset || !host) {
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    host.replaceChildren(canvas);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141210);

    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);

    const camera = new THREE.PerspectiveCamera(DEFAULT_FOV_DEG, w / h, 0.1, 100);
    camera.position.set(0, 0, 0);

    const geo = new THREE.SphereGeometry(40, 48, 32);
    geo.scale(-1, 1, 1);
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mesh = new THREE.Mesh(geo, material);
    scene.add(mesh);

    const state = {
      renderer,
      scene,
      camera,
      mesh,
      material,
      texture: null as THREE.Texture | null,
      dirty: true,
    };
    sphereStateRef.current = state;

    const loader = new THREE.TextureLoader();
    const imgSrc = night && activePanoAsset.nightSrc ? activePanoAsset.nightSrc : activePanoAsset.src;
    let cancelled = false;
    loader.load(
      imgSrc,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        if (state.texture) state.texture.dispose();
        state.texture = tex;
        material.map = tex;
        material.needsUpdate = true;
        state.dirty = true;
        scheduleTickRef.current();
      },
      undefined,
      () => {
        state.dirty = true;
        scheduleTickRef.current();
      },
    );

    const onResize = () => {
      const rw = Math.max(1, host.clientWidth);
      const rh = Math.max(1, host.clientHeight);
      renderer.setSize(rw, rh, false);
      camera.aspect = rw / rh;
      camera.updateProjectionMatrix();
      state.dirty = true;
      scheduleTickRef.current();
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      sphereStateRef.current = null;
      if (state.texture) state.texture.dispose();
      geo.dispose();
      material.dispose();
      renderer.dispose();
      host.replaceChildren();
    };
  }, [activePanoAsset, night]);

  // Project doorway portals + update live Mini Kat Planı cone + push camera pose
  const syncVisuals = useCallback(() => {
    const c = camRef.current;

    // 1. Drive underlying 3D scene OR 360° equirectangular sphere
    if (sphereStateRef.current) {
      const s = sphereStateRef.current;
      s.camera.fov = c.fovDeg;
      s.camera.updateProjectionMatrix();
      // Convert Z-up yaw/pitch into Y-up sphere lookAt
      const cp = Math.cos(c.pitch);
      const lx = Math.sin(c.yaw) * cp;
      const ly = Math.sin(c.pitch);
      const lz = -Math.cos(c.yaw) * cp;
      s.camera.lookAt(lx, ly, lz);
      s.renderer.render(s.scene, s.camera);
    } else if (onApplyCameraRef.current) {
      onApplyCameraRef.current({
        x: c.x,
        y: c.y,
        z: c.z,
        yaw: c.yaw,
        pitch: c.pitch,
        fovDeg: c.fovDeg,
      });
    }

    // 2. Project 3D doorway portals to screen coordinates (zero React state churn)
    const stage = stageRef.current;
    if (stage) {
      const rect = stage.getBoundingClientRect();
      const projected = projectPortalsToViewport({
        portals: portalsRef.current,
        camX: c.x,
        camY: c.y,
        camZ: c.z,
        yaw: c.yaw,
        pitch: c.pitch,
        fovDeg: c.fovDeg,
        width: rect.width,
        height: rect.height,
      });
      const visibleIds = new Set<number>();
      for (const item of projected) {
        visibleIds.add(item.portal.toRoom.id);
        const el = portalElRefs.current.get(item.portal.toRoom.id);
        if (el) {
          el.style.opacity = "1";
          el.style.pointerEvents = "auto";
          el.style.transform = `translate3d(${item.leftPx.toFixed(1)}px, ${item.topPx.toFixed(1)}px, 0) translate(-50%, -50%) scale(${item.scale.toFixed(3)})`;
          const arrowSpan = el.querySelector("[data-arrow]");
          if (arrowSpan && arrowSpan.textContent !== item.arrow) {
            arrowSpan.textContent = item.arrow;
          }
        }
      }
      for (const [id, el] of portalElRefs.current.entries()) {
        if (!visibleIds.has(id)) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
        }
      }
    }

    // 3. Update Mini Kat Planı FOV viewing cone + azimuth readout
    if (fovConeRef.current) {
      const mp = miniPlanRef.current;
      const room = activeRoomRef.current;
      const { nx, ny } = mp.toSvg(room.x, room.y);
      const halfAngle = ((c.fovDeg * 0.5) * Math.PI) / 180;
      const coneLen = 22;
      // In Mini Kat Planı SVG: +X right, -Y up (matches +Y north in world)
      const a1 = c.yaw - halfAngle;
      const a2 = c.yaw + halfAngle;
      const x1 = nx + Math.sin(a1) * coneLen;
      const y1 = ny - Math.cos(a1) * coneLen;
      const x2 = nx + Math.sin(a2) * coneLen;
      const y2 = ny - Math.cos(a2) * coneLen;
      fovConeRef.current.setAttribute(
        "d",
        `M ${nx.toFixed(1)} ${ny.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${coneLen} ${coneLen} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`,
      );
    }

    if (azimuthLabelRef.current) {
      azimuthLabelRef.current.textContent = formatAzimuthDegrees(c.yaw);
    }
  }, []);

  const rafIdRef = useRef(0);
  const lastTsRef = useRef(0);
  const mountedRef = useRef(true);

  const markDirty = useCallback(() => {
    scheduleTickRef.current();
  }, []);

  // Re-sync whenever active room, portals, or mini-plan visibility updates
  useEffect(() => {
    scheduleTickRef.current();
  }, [activeRoom, portals, miniPlanOpen]);

  // Demand-driven animation loop (0 idle rAF ticks when camera is still!)
  useEffect(() => {
    mountedRef.current = true;

    const tick = (now: number) => {
      rafIdRef.current = 0;
      if (!mountedRef.current) return;
      const prevTs = lastTsRef.current || now - 16;
      const dt = Math.min(0.05, Math.max(0.004, (now - prevTs) / 1000));
      lastTsRef.current = now;
      const c = camRef.current;
      const g = glideRef.current;
      let keepGoing = false;

      if (g.active && g.targetRoom) {
        keepGoing = true;
        const t = clamp((now - g.startMs) / g.durationMs, 0, 1);

        if (!g.switched) {
          const approachT = clamp(t / 0.72, 0, 1);
          const ease = approachT * approachT * (3 - 2 * approachT);
          c.x = g.fromX + (g.toX - g.fromX) * ease;
          c.y = g.fromY + (g.toY - g.fromY) * ease;
          c.z = g.fromZ + (g.toZ - g.fromZ) * ease;
          c.yaw = g.fromYaw + (g.toYaw - g.fromYaw) * ease;

          if (t >= 0.72) {
            g.switched = true;
            const dest = g.targetRoom;
            const destPano = panoramasRef.current?.find((p) => p.roomId === dest.id);
            const destYaw =
              destPano?.initialYawDeg != null
                ? (destPano.initialYawDeg * Math.PI) / 180
                : dest.yaw;
            c.x = dest.x;
            c.y = dest.y;
            c.z = dest.eye ?? 1.54;
            c.yaw = destYaw;
            c.pitch = -0.06;
            c.velYaw = 0;
            c.velPitch = 0;
            setActiveRoom(dest);
            onSelectRoomRef.current(dest);
          }
        }

        if (t >= 1) {
          g.active = false;
          setTransitioning(false);
        }
      } else {
        // Apply silky inertial damping after drag release
        if (Math.abs(c.velYaw) > 0.0002 || Math.abs(c.velPitch) > 0.0002) {
          c.yaw += c.velYaw * dt;
          c.pitch = clamp(c.pitch + c.velPitch * dt, MIN_PITCH_RAD, MAX_PITCH_RAD);
          const damp = Math.exp(-7.5 * dt);
          c.velYaw *= damp;
          c.velPitch *= damp;
          if (Math.abs(c.velYaw) < 0.0004) c.velYaw = 0;
          if (Math.abs(c.velPitch) < 0.0004) c.velPitch = 0;
          if (c.velYaw !== 0 || c.velPitch !== 0) keepGoing = true;
        }
      }

      // Smooth FOV zoom interpolation
      const fovDiff = c.targetFov - c.fovDeg;
      if (Math.abs(fovDiff) > 0.05) {
        c.fovDeg += fovDiff * Math.min(1, dt * 11);
        keepGoing = true;
      } else if (c.fovDeg !== c.targetFov) {
        c.fovDeg = c.targetFov;
      }

      if (sphereStateRef.current?.dirty) {
        sphereStateRef.current.dirty = false;
      }

      syncVisuals();

      if (keepGoing && mountedRef.current) {
        rafIdRef.current = requestAnimationFrame(tick);
      } else {
        lastTsRef.current = 0;
      }
    };

    const scheduleTick = () => {
      if (!mountedRef.current || rafIdRef.current !== 0) return;
      rafIdRef.current = requestAnimationFrame(tick);
    };
    scheduleTickRef.current = scheduleTick;

    window.addEventListener("resize", scheduleTick);
    scheduleTick();

    return () => {
      mountedRef.current = false;
      window.removeEventListener("resize", scheduleTick);
      if (rafIdRef.current !== 0) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (onApplyCameraRef.current) {
        onApplyCameraRef.current(null);
      }
    };
  }, [syncVisuals]);

  // Pointer drag (360° look) & wheel FOV zoom on the stage
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    lastX: number;
    lastY: number;
    lastTs: number;
  }>({ active: false, pointerId: -1, lastX: 0, lastY: 0, lastTs: 0 });

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    camRef.current.velYaw = 0;
    camRef.current.velPitch = 0;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTs: performance.now(),
    };
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (!d.active || d.pointerId !== e.pointerId) return;
      const now = performance.now();
      const dt = Math.max(0.008, (now - d.lastTs) / 1000);
      const dx = e.clientX - d.lastX;
      const dy = e.clientY - d.lastY;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      d.lastTs = now;

      // Natural 360° panorama grab feel (drag left -> look right into room)
      const sens = (camRef.current.fovDeg / DEFAULT_FOV_DEG) * 0.0038;
      const dYaw = -dx * sens;
      const dPitch = -dy * sens * 0.85;
      camRef.current.yaw += dYaw;
      camRef.current.pitch = clamp(
        camRef.current.pitch + dPitch,
        MIN_PITCH_RAD,
        MAX_PITCH_RAD,
      );
      camRef.current.velYaw = clamp(dYaw / dt, -3.5, 3.5);
      camRef.current.velPitch = clamp(dPitch / dt, -2.0, 2.0);
      markDirty();
    },
    [markDirty],
  );

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId === e.pointerId) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const delta = e.deltaY > 0 ? 5 : -5;
      camRef.current.targetFov = clamp(
        camRef.current.targetFov + delta,
        MIN_FOV_DEG,
        MAX_FOV_DEG,
      );
      markDirty();
    },
    [markDirty],
  );

  const zoomIn = useCallback(() => {
    camRef.current.targetFov = clamp(
      camRef.current.targetFov - 8,
      MIN_FOV_DEG,
      MAX_FOV_DEG,
    );
    markDirty();
  }, [markDirty]);

  const zoomOut = useCallback(() => {
    camRef.current.targetFov = clamp(
      camRef.current.targetFov + 8,
      MIN_FOV_DEG,
      MAX_FOV_DEG,
    );
    markDirty();
  }, [markDirty]);

  const resetHorizon = useCallback(() => {
    const room = activeRoomRef.current;
    camRef.current.velYaw = 0;
    camRef.current.velPitch = 0;
    camRef.current.pitch = -0.05;
    camRef.current.yaw = room.yaw;
    camRef.current.targetFov = DEFAULT_FOV_DEG;
    markDirty();
  }, [markDirty]);

  // Keyboard shortcuts inside 360° Gez
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape" && onCloseRef.current) {
        e.preventDefault();
        onCloseRef.current(activeRoomRef.current);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        camRef.current.velYaw = -1.6;
        scheduleTickRef.current();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        camRef.current.velYaw = 1.6;
        scheduleTickRef.current();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        zoomOut();
      } else if (e.code === "KeyR") {
        e.preventDefault();
        resetHorizon();
      } else if (e.code === "KeyV") {
        e.preventDefault();
        onChangeRenderLook(nextRenderLookPreset(renderLook));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zoomIn, zoomOut, resetHorizon, onChangeRenderLook, renderLook]);

  const lookConfig = RENDER_LOOK_PRESETS[renderLook];
  const unitName = formatTourUnitName(activeRoom.unit, project.unitLabels);
  const formattedArea = `${activeRoom.area.toLocaleString("tr-TR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} m²`;

  const content = (
    <div
      className={`${styles.root} ${inline ? styles.rootInline : ""}`}
      data-testid="pano-walk-overlay"
      data-render-look={renderLook}
      role="region"
      aria-label="360° Oda Gezintisi"
    >
      {/* Optional real 360° equirectangular sphere host */}
      {activePanoAsset && (
        <div
          ref={sphereHostRef}
          className={styles.sphereHost}
          style={{
            filter:
              lookConfig.canvasFilter !== "none" ? lookConfig.canvasFilter : undefined,
          }}
        />
      )}

      {/* Subtle architectural optical vignette */}
      {lookConfig.vignetteOpacity > 0 && (
        <div
          className={styles.opticalVeil}
          style={{
            background: lookConfig.toneOverlay,
            opacity: 1,
          }}
        />
      )}

      {/* Interactive 360° drag surface */}
      <div
        ref={stageRef}
        className={styles.stage}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        data-testid="pano-drag-stage"
      />

      {/* Smooth doorway glide veil */}
      <div
        className={`${styles.transitionVeil} ${transitioning ? styles.transitionVeilActive : ""}`}
        aria-hidden="true"
      />

      <div className={styles.topScrim} aria-hidden="true" />
      <div className={styles.bottomScrim} aria-hidden="true" />

      {/* Floating 3D doorway transition portals */}
      <div className={styles.portalLayer} data-testid="pano-portal-layer">
        {portals.map((portal) => (
          <button
            key={portal.toRoom.id}
            type="button"
            ref={(el) => {
              if (el) portalElRefs.current.set(portal.toRoom.id, el);
              else portalElRefs.current.delete(portal.toRoom.id);
            }}
            className={styles.portalBtn}
            style={{ opacity: 0, pointerEvents: "none" }}
            data-testid={`pano-portal-${portal.toRoom.id}`}
            onClick={() => transitionToRoom(portal.toRoom, portal.x, portal.y)}
            title={`${portal.label} odasına geç`}
          >
            <span className={styles.portalDot} aria-hidden="true" />
            <span>{portal.label}</span>
            <span className={styles.portalArrow} data-arrow aria-hidden="true">
              ↗
            </span>
          </button>
        ))}
      </div>

      {/* Top Controls Row */}
      <div className={styles.topRow}>
        <div className={styles.topLeft}>
          {onClose && !inline && (
            <button
              type="button"
              className={styles.backBtn}
              data-testid="pano-close-btn"
              onClick={() => onClose(activeRoom)}
            >
              <ArrowLeft size={15} />
              <span>Gezintiye Dön</span>
            </button>
          )}

          {/* Desktop Render Look segmented selector */}
          <div
            className={styles.lookGroup}
            role="group"
            aria-label="Render görünümü"
            data-testid="pano-render-look-group"
          >
            {RENDER_LOOK_ORDER.map((presetId) => {
              const cfg = RENDER_LOOK_PRESETS[presetId];
              const isActive = presetId === renderLook;
              return (
                <button
                  key={presetId}
                  type="button"
                  className={`${styles.lookBtn} ${isActive ? styles.lookBtnActive : ""}`}
                  data-testid={`pano-look-${presetId}`}
                  onClick={() => onChangeRenderLook(presetId)}
                  title={cfg.description}
                >
                  {presetId === "render" && <Sparkles size={12} />}
                  <span>{cfg.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Mobile compact cycle render look button */}
          <button
            type="button"
            className={`${styles.iconPillBtn} ${styles.mobileLookBtn}`}
            data-testid="pano-mobile-look-btn"
            onClick={() => onChangeRenderLook(nextRenderLookPreset(renderLook))}
            title={lookConfig.description}
          >
            <Sparkles size={13} />
            <span>{lookConfig.shortLabel}</span>
          </button>

          {roomRenderPhoto && (
            <button
              type="button"
              className={`${styles.iconPillBtn} ${photoPeekOpen ? styles.iconPillBtnActive : ""}`}
              data-testid="pano-photo-peek-btn"
              onClick={() =>
                setPhotoPeekRoomId((prev) =>
                  prev === activeRoom.id ? null : activeRoom.id,
                )
              }
              title="Bu odanın stüdyo render fotoğrafını gör"
            >
              <ImageIcon size={13} />
              <span>Render Foto</span>
            </button>
          )}

          {onToggleNight && (
            <button
              type="button"
              className={styles.iconPillBtn}
              data-testid="pano-night-btn"
              onClick={onToggleNight}
              title={night ? "Gündüz ışığına geç" : "Akşam ışığına geç"}
            >
              {night ? <Sun size={13} /> : <Moon size={13} />}
              <span>{night ? "Gündüz" : "Akşam"}</span>
            </button>
          )}
        </div>

        {/* Top-Right Mimar Öner Controls: [Kat planı | + | − | Hizala] + Live Mini Kat Planı */}
        <div className={styles.topRight}>
          <div className={styles.viewControlBar} data-testid="pano-view-controls">
            <button
              type="button"
              className={`${styles.ctrlBtn} ${miniPlanOpen ? styles.ctrlBtnActive : ""}`}
              data-testid="pano-miniplan-toggle"
              onClick={() => setMiniPlanOpen((v) => !v)}
              title="Mini kat planını göster / gizle"
            >
              <MapIcon size={13} />
              <span>Kat planı</span>
            </button>
            <span className={styles.ctrlSep} aria-hidden="true" />
            <button
              type="button"
              className={styles.ctrlBtn}
              data-testid="pano-zoom-in"
              onClick={zoomIn}
              aria-label="Yakınlaştır"
              title="Yakınlaştır (+)"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              className={styles.ctrlBtn}
              data-testid="pano-zoom-out"
              onClick={zoomOut}
              aria-label="Uzaklaştır"
              title="Uzaklaştır (−)"
            >
              <Minus size={14} />
            </button>
            <span className={styles.ctrlSep} aria-hidden="true" />
            <button
              type="button"
              className={styles.ctrlBtn}
              data-testid="pano-horizon-reset"
              onClick={resetHorizon}
              title="Bakış açısını ve ufku hizala (R)"
            >
              <Compass size={13} />
              <span className={styles.ctrlLabelHideMobile}>Hizala</span>
            </button>
          </div>

          {miniPlanOpen && (
            <div className={styles.miniPlanCard} data-testid="pano-miniplan-card">
              <div className={styles.miniPlanHeader}>
                <span>{unitName}</span>
                <span ref={azimuthLabelRef} className={styles.miniPlanAzimuth}>
                  {formatAzimuthDegrees(initialYaw)}
                </span>
              </div>

              <svg
                className={styles.miniPlanSvg}
                viewBox="0 0 100 100"
                role="img"
                aria-label={`${unitName} mini kat planı`}
              >
                {/* Live rotating camera FOV viewing cone */}
                <path
                  ref={fovConeRef}
                  d="M 50 50 L 40 30 L 60 30 Z"
                  fill="rgba(226, 193, 133, 0.28)"
                  stroke="rgba(226, 193, 133, 0.65)"
                  strokeWidth="0.7"
                />
                {/* Subtle connection lines from active room to doorway portals */}
                {portals.map((p) => {
                  const a = miniPlan.toSvg(activeRoom.x, activeRoom.y);
                  const b = miniPlan.toSvg(p.toRoom.x, p.toRoom.y);
                  return (
                    <line
                      key={`link-${p.toRoom.id}`}
                      x1={a.nx}
                      y1={a.ny}
                      x2={b.nx}
                      y2={b.ny}
                      stroke="rgba(226, 193, 133, 0.32)"
                      strokeWidth="0.9"
                      strokeDasharray="2 2"
                    />
                  );
                })}
                {/* Clickable room nodes */}
                {miniPlan.nodes.map((node) => {
                  const isCurrent = node.room.id === activeRoom.id;
                  const isDoorwayNeighbor = portals.some(
                    (p) => p.toRoom.id === node.room.id,
                  );
                  return (
                    <g
                      key={node.room.id}
                      style={{ cursor: "pointer" }}
                      onClick={() => transitionToRoom(node.room)}
                    >
                      <title>{`${node.room.label} (${node.room.area.toFixed(1)} m²)`}</title>
                      <rect
                        x={node.nx - node.radius * 0.85}
                        y={node.ny - node.radius * 0.72}
                        width={node.radius * 1.7}
                        height={node.radius * 1.44}
                        rx="2.6"
                        fill={
                          isCurrent
                            ? "rgba(226, 193, 133, 0.88)"
                            : isDoorwayNeighbor
                              ? "rgba(255, 255, 255, 0.22)"
                              : "rgba(255, 255, 255, 0.1)"
                        }
                        stroke={
                          isCurrent
                            ? "#fff6e5"
                            : isDoorwayNeighbor
                              ? "rgba(226, 193, 133, 0.58)"
                              : "rgba(255, 255, 255, 0.18)"
                        }
                        strokeWidth={isCurrent ? "1.1" : "0.7"}
                      />
                      <circle
                        cx={node.nx}
                        cy={node.ny}
                        r={isCurrent ? 2.4 : 1.5}
                        fill={isCurrent ? "#181512" : "rgba(255, 255, 255, 0.68)"}
                      />
                    </g>
                  );
                })}
              </svg>

              <div className={styles.miniPlanFooter}>
                <span className={styles.miniPlanHint}>Odaya tıkla</span>
                {onOpenFullPlan && (
                  <button
                    type="button"
                    className={styles.miniPlanExpandBtn}
                    onClick={onOpenFullPlan}
                  >
                    Büyük Plan →
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Optional Room Studio Render Photo Peek Card */}
      {photoPeekOpen && roomRenderPhoto && (
        <div className={styles.photoPeek} data-testid="pano-photo-peek">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={roomRenderPhoto.src}
            alt={roomRenderPhoto.title}
            className={styles.photoPeekImg}
          />
          <div className={styles.photoPeekMeta}>
            <div>
              <div className={styles.photoPeekTag}>Mimari Render</div>
              <div>{roomRenderPhoto.title}</div>
            </div>
            <button
              type="button"
              className={styles.photoPeekClose}
              onClick={() => setPhotoPeekRoomId(null)}
              aria-label="Render fotoğrafını kapat"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Editorial Room Title & Quick-Room Pill Strip */}
      <div className={styles.bottomArea}>
        <div className={styles.roomEditorial}>
          <div className={styles.roomTitleBlock}>
            <span className={styles.roomKicker}>
              {unitName} · {lookConfig.label}
            </span>
            <div className={styles.roomTitleRow}>
              <h2 className={styles.roomTitle} data-testid="pano-room-title">
                {activeRoom.label}
              </h2>
              <span className={styles.roomArea}>{formattedArea}</span>
            </div>
          </div>

          <span className={styles.dragHint}>
            Sürükle: 360° bak · Kapı okuna tıkla: odaya geç
          </span>
        </div>

        <div className={styles.roomStripWrap}>
          <div
            className={styles.roomStrip}
            role="tablist"
            aria-label="Odalar arasında hızlı geçiş"
            data-testid="pano-room-strip"
          >
            {unitRooms.map((room) => {
              const isCurrent = room.id === activeRoom.id;
              return (
                <button
                  key={room.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  className={`${styles.roomChip} ${isCurrent ? styles.roomChipActive : ""}`}
                  data-testid={`pano-room-chip-${room.id}`}
                  onClick={() => transitionToRoom(room)}
                >
                  {room.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  if (inline) return content;
  if (typeof document === "undefined") return null;
  return createPortal(content, document.body);
}
