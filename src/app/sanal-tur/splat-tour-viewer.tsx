"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as THREE from "three";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Compass,
  Map as MapIcon,
  Moon,
  Pause,
  Play,
  Share2,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import {
  getDefaultRoom,
  type CatalogRoom,
  type TourProject,
} from "@/lib/sanal-tur/catalog";
import { formatTourUnitName } from "@/lib/sanal-tur/tour-pack";
import {
  nextRenderLookPreset,
  orderUnitRoomsForStrip,
  RENDER_LOOK_PRESETS,
  type RenderLookPreset,
} from "@/lib/sanal-tur/pano-walk";
import { roomToWorldPosition } from "@/lib/sanal-tur/glb-scene-adapter";
import {
  createSplatSortScratch,
  parseSplatAuto,
  sortSplatsByDepth,
  SPLAT_FRAGMENT_SHADER,
  SPLAT_TEX_WIDTH,
  SPLAT_VERTEX_SHADER,
  type SplatCloudData,
  type SplatSortScratch,
} from "@/lib/sanal-tur/gaussian-splat";
import { SahnePlanSvg } from "./sahne/plan-svg";
import { TourShareModal } from "./share-modal";

type SplatLookUniforms = {
  exposureMult: number;
  warmth: number;
  saturation: number;
  contrast: number;
};

const SPLAT_LOOK_GRADE: Record<RenderLookPreset, SplatLookUniforms> = {
  render: { exposureMult: 0.97, warmth: 0.14, saturation: 1.06, contrast: 1.06 },
  daylight: { exposureMult: 1.02, warmth: -0.06, saturation: 1.04, contrast: 1.04 },
  golden: { exposureMult: 0.98, warmth: 0.52, saturation: 1.12, contrast: 1.07 },
  original: { exposureMult: 1.0, warmth: 0.0, saturation: 1.0, contrast: 1.0 },
};

function detectSoftwareGl(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): boolean {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return false;
    const rendererStr = String(
      gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "",
    );
    return /SwiftShader|llvmpipe|Software/i.test(rendererStr);
  } catch {
    return false;
  }
}

function buildSplatGpuTextures(cloud: SplatCloudData): {
  texPos: THREE.DataTexture;
  texCovA: THREE.DataTexture;
  texCovB: THREE.DataTexture;
  texColor: THREE.DataTexture;
} {
  const count = Math.max(1, cloud.count);
  const texHeight = Math.max(1, Math.ceil(count / SPLAT_TEX_WIDTH));
  const texPixels = SPLAT_TEX_WIDTH * texHeight;

  const posBuf = new Float32Array(texPixels * 4);
  const covABuf = new Float32Array(texPixels * 4);
  const covBBuf = new Float32Array(texPixels * 4);
  const colBuf = new Uint8Array(texPixels * 4);

  for (let i = 0; i < cloud.count; i++) {
    const p = i * 3;
    const c = i * 6;
    const o4 = i * 4;

    posBuf[o4] = cloud.positions[p];
    posBuf[o4 + 1] = cloud.positions[p + 1];
    posBuf[o4 + 2] = cloud.positions[p + 2];
    posBuf[o4 + 3] = 1;

    covABuf[o4] = cloud.cov3d[c];
    covABuf[o4 + 1] = cloud.cov3d[c + 1];
    covABuf[o4 + 2] = cloud.cov3d[c + 2];
    covABuf[o4 + 3] = cloud.cov3d[c + 3];

    covBBuf[o4] = cloud.cov3d[c + 4];
    covBBuf[o4 + 1] = cloud.cov3d[c + 5];
    covBBuf[o4 + 2] = 0;
    covBBuf[o4 + 3] = 1;

    colBuf[o4] = cloud.colors[o4];
    colBuf[o4 + 1] = cloud.colors[o4 + 1];
    colBuf[o4 + 2] = cloud.colors[o4 + 2];
    colBuf[o4 + 3] = cloud.colors[o4 + 3];
  }

  const makeFloatTex = (data: Float32Array) => {
    const t = new THREE.DataTexture(
      data,
      SPLAT_TEX_WIDTH,
      texHeight,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };

  const texColor = new THREE.DataTexture(
    colBuf,
    SPLAT_TEX_WIDTH,
    texHeight,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texColor.minFilter = THREE.NearestFilter;
  texColor.magFilter = THREE.NearestFilter;
  texColor.generateMipmaps = false;
  texColor.needsUpdate = true;

  return {
    texPos: makeFloatTex(posBuf),
    texCovA: makeFloatTex(covABuf),
    texCovB: makeFloatTex(covBBuf),
    texColor,
  };
}

export function SplatTourViewer({
  project,
  initialRoomId,
  initialNight = false,
  backHref = "/sanal-tur",
}: {
  project: TourProject;
  initialRoomId?: number;
  initialNight?: boolean;
  backHref?: string;
}) {
  const splatConfig = project.splat;
  const eyeHeight = splatConfig?.eyeHeight ?? 1.6;
  const walkSpeed = splatConfig?.walkSpeed ?? 2.35;

  const defaultRoom = useMemo(() => {
    if (initialRoomId != null) {
      const exact = project.rooms.find((r) => r.id === initialRoomId);
      if (exact) return exact;
    }
    return getDefaultRoom(project);
  }, [project, initialRoomId]);

  const [currentRoom, setCurrentRoom] = useState<CatalogRoom>(defaultRoom);
  const [renderLook, setRenderLook] = useState<RenderLookPreset>("render");
  const [night, setNight] = useState(initialNight);
  const [planOpen, setPlanOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [roomMenuOpen, setRoomMenuOpen] = useState(false);
  const [autoTour, setAutoTour] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [splatCount, setSplatCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderLookRef = useRef<RenderLookPreset>(renderLook);
  const nightRef = useRef<boolean>(night);
  const autoTourRef = useRef<boolean>(autoTour);

  const camPosRef = useRef<THREE.Vector3>(
    new THREE.Vector3(...roomToWorldPosition(defaultRoom, eyeHeight, "y")),
  );
  const yawRef = useRef<number>(defaultRoom.yaw);
  const pitchRef = useRef<number>(0);
  const transitionRef = useRef<{
    active: boolean;
    targetPos: THREE.Vector3;
    targetYaw: number;
    targetPitch: number;
  }>({
    active: false,
    targetPos: new THREE.Vector3(
      ...roomToWorldPosition(defaultRoom, eyeHeight, "y"),
    ),
    targetYaw: defaultRoom.yaw,
    targetPitch: 0,
  });

  const keysRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const requestRenderRef = useRef<() => void>(() => {});
  const syncMaterialUniformsRef = useRef<() => void>(() => {});
  const loadCloudUrlRef = useRef<(url: string) => void>(() => {});
  const loadedUrlRef = useRef<string | null>(null);

  const unitRooms = useMemo(
    () => orderUnitRoomsForStrip(project.rooms, currentRoom.unit),
    [project.rooms, currentRoom.unit],
  );

  const totalUnitArea = useMemo(
    () => unitRooms.reduce((sum, r) => sum + r.area, 0),
    [unitRooms],
  );

  const flyToRoom = useCallback(
    (room: CatalogRoom) => {
      const [wx, wy, wz] = roomToWorldPosition(room, eyeHeight, "y");
      setCurrentRoom(room);
      setRoomMenuOpen(false);
      transitionRef.current = {
        active: true,
        targetPos: new THREE.Vector3(wx, wy, wz),
        targetYaw: room.yaw,
        targetPitch: 0,
      };
      requestRenderRef.current();
    },
    [eyeHeight],
  );

  useEffect(() => {
    renderLookRef.current = renderLook;
    nightRef.current = night;
    syncMaterialUniformsRef.current();
    if (splatConfig) {
      const desiredUrl =
        night && splatConfig.nightSplatUrl
          ? splatConfig.nightSplatUrl
          : splatConfig.splatUrl;
      if (loadedUrlRef.current && desiredUrl !== loadedUrlRef.current) {
        loadCloudUrlRef.current(desiredUrl);
      }
    }
    requestRenderRef.current();
  }, [renderLook, night, splatConfig]);

  useEffect(() => {
    autoTourRef.current = autoTour;
    if (!autoTour || unitRooms.length === 0) return;
    requestRenderRef.current();

    const timer = window.setInterval(() => {
      setCurrentRoom((prev) => {
        const idx = unitRooms.findIndex((r) => r.id === prev.id);
        const nextRoom = unitRooms[(idx + 1) % unitRooms.length] ?? prev;
        const [wx, wy, wz] = roomToWorldPosition(nextRoom, eyeHeight, "y");
        transitionRef.current = {
          active: true,
          targetPos: new THREE.Vector3(wx, wy, wz),
          targetYaw: nextRoom.yaw,
          targetPitch: 0,
        };
        requestRenderRef.current();
        return nextRoom;
      });
    }, 5200);

    return () => window.clearInterval(timer);
  }, [autoTour, unitRooms, eyeHeight]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !splatConfig?.splatUrl) {
      queueMicrotask(() => {
        setError(
          "Bu paket için geçerli bir .splat veya .ply dosyası tanımlanmamış.",
        );
        setBusy(false);
      });
      return;
    }

    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => {
        setError("WebGL 2 destekli bir tarayıcı gerekli.");
        setBusy(false);
      });
      return;
    }

    const gl = renderer.getContext();
    const isWebGL2 =
      typeof WebGL2RenderingContext !== "undefined" &&
      gl instanceof WebGL2RenderingContext;
    if (!isWebGL2) {
      renderer.dispose();
      queueMicrotask(() => {
        setError("3D Gaussian Splatting görüntüleyici WebGL 2 gerektirir.");
        setBusy(false);
      });
      return;
    }

    const isSwGl = detectSoftwareGl(gl);
    const maxDpr = isSwGl ? 0.72 : Math.min(window.devicePixelRatio || 1, 2);
    const initW = Math.max(1, canvas.clientWidth || window.innerWidth);
    const initH = Math.max(1, canvas.clientHeight || window.innerHeight - 56);
    renderer.setPixelRatio(maxDpr);
    renderer.setSize(initW, initH, false);
    renderer.setClearColor(
      new THREE.Color(splatConfig.background ?? "#141210"),
      1,
    );

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, initW / initH, 0.05, 200);
    camera.rotation.order = "YXZ";
    camera.position.copy(camPosRef.current);
    camera.rotation.set(pitchRef.current, yawRef.current, 0, "YXZ");
    camera.updateMatrixWorld(true);

    const baseQuad = new THREE.PlaneGeometry(2, 2);
    const instancedGeo = new THREE.InstancedBufferGeometry();
    instancedGeo.index = baseQuad.index;
    instancedGeo.attributes.position = baseQuad.attributes.position;
    baseQuad.dispose();

    let indexBuffer = new Float32Array(1);
    let indexAttr = new THREE.InstancedBufferAttribute(indexBuffer, 1);
    indexAttr.setUsage(THREE.DynamicDrawUsage);
    instancedGeo.setAttribute("aSplatIndex", indexAttr);
    instancedGeo.instanceCount = 0;

    const makeEmptyTex = (isFloat: boolean) => {
      const t = new THREE.DataTexture(
        isFloat ? new Float32Array(4) : new Uint8Array(4),
        1,
        1,
        THREE.RGBAFormat,
        isFloat ? THREE.FloatType : THREE.UnsignedByteType,
      );
      t.needsUpdate = true;
      return t;
    };

    let gpuTextures = {
      texPos: makeEmptyTex(true),
      texCovA: makeEmptyTex(true),
      texCovB: makeEmptyTex(true),
      texColor: makeEmptyTex(false),
    };

    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SPLAT_VERTEX_SHADER,
      fragmentShader: SPLAT_FRAGMENT_SHADER,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTexPos: { value: gpuTextures.texPos },
        uTexCovA: { value: gpuTextures.texCovA },
        uTexCovB: { value: gpuTextures.texCovB },
        uTexColor: { value: gpuTextures.texColor },
        uViewport: {
          value: new THREE.Vector2(
            Math.max(1, canvas.width),
            Math.max(1, canvas.height),
          ),
        },
        uSplatScale: { value: splatConfig.splatScale ?? 1.0 },
        uMaxRadiusPx: { value: isSwGl ? 150.0 : 520.0 },
        uExposure: { value: splatConfig.dayExposure ?? 1.05 },
        uWarmth: { value: 0.16 },
        uSaturation: { value: 1.08 },
        uContrast: { value: 1.06 },
        uNightTint: { value: 0.0 },
      },
    });

    const splatMesh = new THREE.Mesh(instancedGeo, material);
    splatMesh.frustumCulled = false;
    scene.add(splatMesh);

    let activeCloud: SplatCloudData | null = null;
    let sortScratch: SplatSortScratch | null = null;
    let lastSortDirX = NaN;
    let lastSortDirY = NaN;
    let lastSortDirZ = NaN;
    let lastSortPosX = NaN;
    let lastSortPosY = NaN;
    let lastSortPosZ = NaN;
    let forceResort = true;

    const syncUniforms = () => {
      const look = SPLAT_LOOK_GRADE[renderLookRef.current];
      const isNight = nightRef.current;
      const baseExp = isNight
        ? (splatConfig.nightExposure ?? 0.78)
        : (splatConfig.dayExposure ?? 1.05);
      material.uniforms.uExposure.value = baseExp * look.exposureMult;
      material.uniforms.uWarmth.value = look.warmth;
      material.uniforms.uSaturation.value = look.saturation;
      material.uniforms.uContrast.value = look.contrast;
      material.uniforms.uNightTint.value =
        isNight && !splatConfig.nightSplatUrl ? 0.65 : 0.0;
    };
    syncMaterialUniformsRef.current = syncUniforms;
    syncUniforms();

    let rafId = 0;
    let lastTime = performance.now();

    const resortIfNeeded = () => {
      if (!activeCloud || !sortScratch || activeCloud.count === 0) return;
      camera.updateMatrixWorld(true);
      const m = camera.matrixWorldInverse.elements;
      const dirX = m[2];
      const dirY = m[6];
      const dirZ = m[10];
      const px = camera.position.x;
      const py = camera.position.y;
      const pz = camera.position.z;

      const dotDir =
        dirX * lastSortDirX + dirY * lastSortDirY + dirZ * lastSortDirZ;
      const moveSq =
        (px - lastSortPosX) ** 2 +
        (py - lastSortPosY) ** 2 +
        (pz - lastSortPosZ) ** 2;

      if (!forceResort && dotDir > 0.9992 && moveSq < 0.0025) {
        return;
      }

      const visible = sortSplatsByDepth(
        activeCloud.positions,
        activeCloud.count,
        m,
        indexBuffer,
        sortScratch,
      );
      indexAttr.needsUpdate = true;
      instancedGeo.instanceCount = visible;

      lastSortDirX = dirX;
      lastSortDirY = dirY;
      lastSortDirZ = dirZ;
      lastSortPosX = px;
      lastSortPosY = py;
      lastSortPosZ = pz;
      forceResort = false;
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let keepAnimating = false;

      const tr = transitionRef.current;
      if (tr.active) {
        // Snap smoothly (faster on software WebGL so transitions finish cleanly)
        const rate = isSwGl ? 18 : 7.5;
        const alpha = 1 - Math.exp(-dt * rate);
        camPosRef.current.lerp(tr.targetPos, alpha);

        let dYaw = tr.targetYaw - yawRef.current;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        yawRef.current += dYaw * alpha;
        pitchRef.current += (tr.targetPitch - pitchRef.current) * alpha;

        if (
          camPosRef.current.distanceToSquared(tr.targetPos) < 0.0009 &&
          Math.abs(dYaw) < 0.008 &&
          Math.abs(tr.targetPitch - pitchRef.current) < 0.008
        ) {
          camPosRef.current.copy(tr.targetPos);
          yawRef.current = tr.targetYaw;
          pitchRef.current = tr.targetPitch;
          tr.active = false;
        } else {
          keepAnimating = true;
        }
      }

      const keys = keysRef.current;
      if (keys.size > 0) {
        tr.active = false;
        const fwd =
          (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) -
          (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
        const strafe =
          (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
          (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
        const turn = (keys.has("KeyQ") ? 1 : 0) - (keys.has("KeyE") ? 1 : 0);

        if (turn !== 0) {
          yawRef.current += turn * dt * 1.45;
        }
        if (fwd !== 0 || strafe !== 0) {
          const sinY = Math.sin(yawRef.current);
          const cosY = Math.cos(yawRef.current);
          const step = walkSpeed * dt;
          camPosRef.current.x += (-sinY * fwd + cosY * strafe) * step;
          camPosRef.current.z += (-cosY * fwd - sinY * strafe) * step;
        }
        keepAnimating = true;
      }

      if (autoTourRef.current && !tr.active && !dragRef.current.active) {
        yawRef.current += dt * 0.16;
        keepAnimating = true;
      }

      camera.position.copy(camPosRef.current);
      camera.rotation.set(pitchRef.current, yawRef.current, 0, "YXZ");

      resortIfNeeded();
      renderer.render(scene, camera);

      if (keepAnimating && !disposed) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const scheduleRender = () => {
      if (disposed || rafId !== 0) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(drawFrame);
    };
    requestRenderRef.current = scheduleRender;

    const loadSplatUrl = async (url: string) => {
      loadedUrlRef.current = url;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`3B tarama yüklenemedi (HTTP ${res.status}).`);
        }
        const buf = await res.arrayBuffer();
        if (disposed) return;

        const cloud = parseSplatAuto(buf, url, {
          upAxis: splatConfig.upAxis ?? "y",
          scale: splatConfig.scale ?? 1,
          offset: splatConfig.offset,
          rotationDeg: splatConfig.rotationDeg,
          maxSplats: isSwGl
            ? Math.min(splatConfig.maxSplats ?? 30000, 30000)
            : (splatConfig.maxSplats ?? 600000),
        });
        if (disposed) return;
        if (cloud.count === 0) {
          throw new Error("Gaussian splat dosyası boş veya okunamadı.");
        }

        const nextTex = buildSplatGpuTextures(cloud);
        gpuTextures.texPos.dispose();
        gpuTextures.texCovA.dispose();
        gpuTextures.texCovB.dispose();
        gpuTextures.texColor.dispose();
        gpuTextures = nextTex;
        material.uniforms.uTexPos.value = gpuTextures.texPos;
        material.uniforms.uTexCovA.value = gpuTextures.texCovA;
        material.uniforms.uTexCovB.value = gpuTextures.texCovB;
        material.uniforms.uTexColor.value = gpuTextures.texColor;

        indexBuffer = new Float32Array(cloud.count);
        indexAttr = new THREE.InstancedBufferAttribute(indexBuffer, 1);
        indexAttr.setUsage(THREE.DynamicDrawUsage);
        instancedGeo.setAttribute("aSplatIndex", indexAttr);

        activeCloud = cloud;
        sortScratch = createSplatSortScratch(cloud.count);
        forceResort = true;

        setSplatCount(cloud.count);
        setBusy(false);
        scheduleRender();
      } catch (err) {
        if (disposed) return;
        setError(
          err instanceof Error
            ? err.message
            : "3D Gaussian Splat sahnesi yüklenirken hata oluştu.",
        );
        setBusy(false);
      }
    };
    loadCloudUrlRef.current = (url: string) => {
      void loadSplatUrl(url);
    };

    const initialUrl =
      nightRef.current && splatConfig.nightSplatUrl
        ? splatConfig.nightSplatUrl
        : splatConfig.splatUrl;
    void loadSplatUrl(initialUrl);

    const onResize = () => {
      if (disposed) return;
      const w = Math.max(1, canvas.clientWidth || window.innerWidth);
      const h = Math.max(1, canvas.clientHeight || window.innerHeight - 56);
      renderer.setPixelRatio(maxDpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      material.uniforms.uViewport.value.set(
        Math.max(1, canvas.width),
        Math.max(1, canvas.height),
      );
      forceResort = true;
      scheduleRender();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "KeyQ",
          "KeyE",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
        ].includes(e.code)
      ) {
        e.preventDefault();
        keysRef.current.add(e.code);
        setAutoTour(false);
        scheduleRender();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
      dragRef.current.active = false;
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    return () => {
      disposed = true;
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      scene.remove(splatMesh);
      instancedGeo.dispose();
      material.dispose();
      gpuTextures.texPos.dispose();
      gpuTextures.texCovA.dispose();
      gpuTextures.texCovB.dispose();
      gpuTextures.texColor.dispose();
      renderer.dispose();
    };
  }, [splatConfig, walkSpeed]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      setRoomMenuOpen(false);
      setAutoTour(false);
      transitionRef.current.active = false;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    },
    [],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const d = dragRef.current;
      if (!d.active) return;
      const dx = e.clientX - d.lastX;
      const dy = e.clientY - d.lastY;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      yawRef.current -= dx * 0.0042;
      pitchRef.current = Math.max(
        -Math.PI * 0.42,
        Math.min(Math.PI * 0.42, pitchRef.current - dy * 0.0036),
      );
      requestRenderRef.current();
    },
    [],
  );

  const handlePointerUp = useCallback(() => {
    dragRef.current.active = false;
  }, []);

  const holdMoveKey = useCallback((code: string, pressed: boolean) => {
    if (pressed) {
      setAutoTour(false);
      keysRef.current.add(code);
      requestRenderRef.current();
    } else {
      keysRef.current.delete(code);
    }
  }, []);

  const lookInfo = RENDER_LOOK_PRESETS[renderLook];

  return (
    <div
      className="fixed inset-0 flex flex-col bg-[#141210] text-[#f6f2eb] select-none overflow-hidden"
      data-splat-ready={!busy && !error ? "1" : "0"}
      data-splat-count={splatCount}
    >
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#181613] px-3 sm:px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={backHref}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-2.5 sm:px-3 text-xs font-medium text-[#f6f2eb] hover:border-[#e2c185]/60 transition-colors"
            aria-label="Projelere dön"
          >
            <ArrowLeft size={14} />
            <span className="hidden sm:inline">Projeler</span>
          </Link>
          <div className="hidden sm:block min-w-0">
            <div className="truncate font-serif text-base leading-tight text-[#fbf8f2]">
              {project.title}
            </div>
            <div className="truncate text-[11px] text-[#f6f2eb]/65">
              {project.floorLabel} ·{" "}
              {formatTourUnitName(currentRoom.unit, project.unitLabels)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setRoomMenuOpen((v) => !v)}
              aria-expanded={roomMenuOpen}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-[#221f1a] px-3 text-xs font-medium text-[#fbf8f2] hover:border-[#e2c185]/60 transition-colors"
            >
              <Compass size={13} className="text-[#e2c185]" />
              <span className="max-w-[110px] sm:max-w-[160px] truncate">
                {currentRoom.label}
              </span>
              <ChevronDown size={13} />
            </button>
            {roomMenuOpen && (
              <div className="absolute left-0 top-10 z-40 w-56 rounded-xl border border-white/15 bg-[#1b1916] p-1.5 shadow-2xl">
                {unitRooms.map((r) => {
                  const active = r.id === currentRoom.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => flyToRoom(r)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? "bg-[#e2c185] font-semibold text-[#181512]"
                          : "text-[#f6f2eb]/85 hover:bg-white/10"
                      }`}
                    >
                      <span className="truncate">{r.label}</span>
                      <span className="ml-2 shrink-0 tabular-nums opacity-75">
                        {r.area.toFixed(1)} m²
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setAutoTour((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 sm:px-3 text-xs font-medium transition-colors ${
              autoTour
                ? "border-[#e2c185] bg-[#e2c185] text-[#181512]"
                : "border-white/15 text-[#f6f2eb] hover:border-[#e2c185]/60"
            }`}
            aria-label={
              autoTour ? "Otomatik turu durdur" : "Otomatik turu başlat"
            }
          >
            {autoTour ? <Pause size={13} /> : <Play size={13} />}
            <span className="hidden md:inline">
              {autoTour ? "Durdur" : "Otomatik Tur"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPlanOpen((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 sm:px-3 text-xs font-medium transition-colors ${
              planOpen
                ? "border-[#e2c185] bg-[#e2c185] text-[#181512]"
                : "border-white/15 text-[#f6f2eb] hover:border-[#e2c185]/60"
            }`}
            aria-label="Kat planını aç"
          >
            <MapIcon size={13} />
            <span className="hidden md:inline">Kat Planı</span>
          </button>

          <button
            type="button"
            onClick={() => setRenderLook((prev) => nextRenderLookPreset(prev))}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-2.5 sm:px-3 text-xs font-medium text-[#f6f2eb] hover:border-[#e2c185]/60 transition-colors"
            title={lookInfo.label}
            aria-label={`Görünüm modu: ${lookInfo.label}`}
          >
            <Sparkles size={13} className="text-[#e2c185]" />
            <span className="hidden lg:inline">{lookInfo.label}</span>
          </button>

          <button
            type="button"
            onClick={() => setNight((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-2.5 text-xs font-medium text-[#f6f2eb] hover:border-[#e2c185]/60 transition-colors"
            aria-label={night ? "Gündüz ışığına geç" : "Akşam ışığına geç"}
          >
            {night ? (
              <Sun size={13} className="text-[#e2c185]" />
            ) : (
              <Moon size={13} />
            )}
            <span className="hidden lg:inline">
              {night ? "Gündüz" : "Akşam"}
            </span>
          </button>

          {project.capabilities.shareQr && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-2.5 sm:px-3 text-xs font-medium text-[#f6f2eb] hover:border-[#e2c185]/60 transition-colors"
              aria-label="Paylaş"
            >
              <Share2 size={13} />
              <span className="hidden sm:inline">Paylaş</span>
            </button>
          )}
        </div>
      </header>

      <main className="relative flex-1 min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          data-testid="splat-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="block h-full w-full cursor-grab active:cursor-grabbing touch-none"
        />

        {busy && !error && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-[#141210]/85">
            <div className="rounded-2xl border border-white/15 bg-[#1d1a16] px-6 py-4 text-center shadow-2xl">
              <div className="font-serif text-base text-[#fbf8f2]">
                Fotogerçekçi 3B tarama yükleniyor…
              </div>
              <div className="mt-1 text-xs text-[#f6f2eb]/65">
                {project.title}
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-[#141210]/95 p-6">
            <div className="max-w-md rounded-2xl border border-red-400/30 bg-[#1e1917] p-6 text-center">
              <div className="font-serif text-lg text-[#fbf8f2]">
                Sahne Açılamadı
              </div>
              <p className="mt-2 text-sm text-[#f6f2eb]/75">{error}</p>
              <Link
                href={backHref}
                className="mt-4 inline-flex h-9 items-center rounded-full bg-[#e2c185] px-4 text-xs font-semibold text-[#181512]"
              >
                Projelere Dön
              </Link>
            </div>
          </div>
        )}

        {!busy && !error && (
          <div className="absolute bottom-20 right-4 z-10 grid grid-cols-3 gap-1 sm:hidden">
            <div />
            <button
              type="button"
              aria-label="İleri yürü"
              onPointerDown={() => holdMoveKey("KeyW", true)}
              onPointerUp={() => holdMoveKey("KeyW", false)}
              onPointerLeave={() => holdMoveKey("KeyW", false)}
              className="grid h-10 w-10 place-items-center rounded-lg border border-white/20 bg-[#181613]/90 text-[#fbf8f2] active:bg-[#e2c185] active:text-[#181512]"
            >
              <ArrowUp size={16} />
            </button>
            <div />
            <button
              type="button"
              aria-label="Sola yürü"
              onPointerDown={() => holdMoveKey("KeyA", true)}
              onPointerUp={() => holdMoveKey("KeyA", false)}
              onPointerLeave={() => holdMoveKey("KeyA", false)}
              className="grid h-10 w-10 place-items-center rounded-lg border border-white/20 bg-[#181613]/90 text-[#fbf8f2] active:bg-[#e2c185] active:text-[#181512]"
            >
              <ArrowLeft size={16} />
            </button>
            <button
              type="button"
              aria-label="Geri yürü"
              onPointerDown={() => holdMoveKey("KeyS", true)}
              onPointerUp={() => holdMoveKey("KeyS", false)}
              onPointerLeave={() => holdMoveKey("KeyS", false)}
              className="grid h-10 w-10 place-items-center rounded-lg border border-white/20 bg-[#181613]/90 text-[#fbf8f2] active:bg-[#e2c185] active:text-[#181512]"
            >
              <ArrowDown size={16} />
            </button>
            <button
              type="button"
              aria-label="Sağa yürü"
              onPointerDown={() => holdMoveKey("KeyD", true)}
              onPointerUp={() => holdMoveKey("KeyD", false)}
              onPointerLeave={() => holdMoveKey("KeyD", false)}
              className="grid h-10 w-10 place-items-center rounded-lg border border-white/20 bg-[#181613]/90 text-[#fbf8f2] active:bg-[#e2c185] active:text-[#181512]"
            >
              <ArrowRight size={16} />
            </button>
          </div>
        )}

        {!error && unitRooms.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3">
            <div className="pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full border border-white/15 bg-[#181613]/92 px-2 py-1.5 shadow-2xl">
              {unitRooms.map((r) => {
                const active = r.id === currentRoom.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => flyToRoom(r)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[#e2c185] text-[#181512]"
                        : "text-[#f6f2eb]/80 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {planOpen && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
            <div className="relative grid w-full max-w-4xl max-h-[85vh] grid-cols-1 lg:grid-cols-[1fr_280px] overflow-hidden rounded-2xl border border-white/15 bg-[#f6f2eb] text-[#1c1915] shadow-2xl">
              <button
                type="button"
                onClick={() => setPlanOpen(false)}
                aria-label="Kat planını kapat"
                className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-[#1c1915] text-[#f6f2eb]"
              >
                <X size={15} />
              </button>
              <div className="flex items-center justify-center p-5 overflow-hidden">
                <div className="w-full max-w-xl">
                  <SahnePlanSvg
                    project={project}
                    unit={currentRoom.unit}
                    room={currentRoom}
                    interactive
                    onSelectUnit={(u) => {
                      const first = orderUnitRoomsForStrip(project.rooms, u)[0];
                      if (first) flyToRoom(first);
                    }}
                  />
                </div>
              </div>
              <aside className="flex flex-col border-t lg:border-t-0 lg:border-l border-[#1c1915]/10 bg-[#fbf8f2] p-5 overflow-y-auto">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8c6b32]">
                  {formatTourUnitName(currentRoom.unit, project.unitLabels)}
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <h2 className="font-serif text-xl text-[#1c1915]">Odalar</h2>
                  <span className="text-xs font-medium tabular-nums text-[#1c1915]/70">
                    {totalUnitArea.toFixed(1)} m²
                  </span>
                </div>
                <div className="mt-3 flex flex-col divide-y divide-[#1c1915]/10">
                  {unitRooms.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        flyToRoom(r);
                        setPlanOpen(false);
                      }}
                      className={`flex items-center justify-between py-2.5 text-left text-xs transition-colors ${
                        r.id === currentRoom.id
                          ? "font-semibold text-[#8c6b32]"
                          : "text-[#1c1915]/80 hover:text-[#1c1915]"
                      }`}
                    >
                      <span>{r.label}</span>
                      <span className="tabular-nums opacity-75">
                        {r.area.toFixed(1)} m²
                      </span>
                    </button>
                  ))}
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>

      {shareOpen && (
        <TourShareModal
          project={project}
          currentRoom={currentRoom}
          initialScope="room"
          initialLighting={night ? "night" : "day"}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
