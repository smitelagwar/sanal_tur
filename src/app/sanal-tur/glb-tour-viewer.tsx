"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  ChevronDown,
  CircleHelp,
  Compass,
  Images,
  Layers,
  Minus,
  Moon,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useBelgeAccountOptional } from "@/components/belge-hesap/account-provider";
import {
  getDefaultRoom,
  roomDisplayLocation,
  unitDisplayName,
  unitShortName,
  type CatalogRoom,
  type TourProject,
} from "@/lib/sanal-tur/catalog";
import {
  classifyGlbMesh,
  computeGlbLocalTransform,
  computeNearestRoom,
  formatGlbPieceLabel,
  isMovableGlbRole,
  parseGlbLayoutDraft,
  roomToWorldPosition,
  serializeGlbLayoutDraft,
  summarizeGlbSurfaceAreas,
  worldToRoomCoords,
  type GlbLayoutDraft,
  type GlbSurfaceSummary,
} from "@/lib/sanal-tur/glb-scene-adapter";
import type { PublicShareContext } from "@/lib/sanal-tur/share";
import { tourStorageKey } from "@/lib/sanal-tur/tour-pack";
import {
  readSahneSettings,
  writeRememberedRoom,
} from "@/lib/sanal-tur/settings";
import { SahnePlanSvg } from "./sahne/plan-svg";
import { TourShareModal } from "./share-modal";
import { CinemaOverlay } from "./cinema-overlay";
import { PanoWalkOverlay, type PanoCameraPose } from "./pano-walk-overlay";
import {
  nextRenderLookPreset,
  RENDER_LOOK_PRESETS,
  type RenderLookPreset,
} from "@/lib/sanal-tur/pano-walk";
import {
  createGlbArchvizEnvironment,
  type GlbArchvizEnvHandle,
} from "./glb-archviz-env";
import type { TourMode } from "./editor-bar";
import {
  clamp,
  computeDollhouseBounds,
  computeDollhouseCameraPosition,
  DOLLHOUSE_DEFAULT_CUT_HEIGHT,
  DOLLHOUSE_MAX_CUT_HEIGHT,
  DOLLHOUSE_MAX_POLAR,
  DOLLHOUSE_MIN_CUT_HEIGHT,
  DOLLHOUSE_MIN_POLAR,
  getDollhouseViewPreset,
  type Bounds3D,
  type CinemaPoseSample,
  type CinemaStop,
  type DollhouseOrbitState,
  type DollhousePreset,
  type DollhouseScope,
} from "@/lib/sanal-tur/dollhouse-cinema";
import dollhouseStyles from "./dollhouse.module.css";
import styles from "./tour.module.css";

type MovableEntry = {
  id: string;
  label: string;
  object: THREE.Object3D;
  originPos: [number, number, number];
  originRot: [number, number, number];
};

type PanelKind = "plan" | "metraj" | "gallery" | "help" | null;

function computeGeometryAreaM2(
  mesh: THREE.Mesh,
  role: ReturnType<typeof classifyGlbMesh>,
): number {
  const geom = mesh.geometry;
  const pos = geom.getAttribute("position");
  if (!pos) return 0;
  mesh.updateWorldMatrix(true, false);
  const idx = geom.getIndex();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let primaryArea = 0;
  let oppositeArea = 0;
  let totalArea = 0;

  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  for (let i = 0; i < triCount; i++) {
    const i0 = idx ? idx.getX(i * 3) : i * 3;
    const i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    const len = cross.length();
    if (len < 1e-8) continue;
    const triArea = len * 0.5;
    const ny = cross.y / len;
    totalArea += triArea;

    if (role === "floor") {
      if (ny > 0.5) primaryArea += triArea;
      else if (ny < -0.5) oppositeArea += triArea;
    } else if (role === "ceiling") {
      if (ny < -0.5) primaryArea += triArea;
      else if (ny > 0.5) oppositeArea += triArea;
    } else if (role === "wall") {
      if (Math.abs(ny) < 0.5) primaryArea += triArea;
    }
  }

  if (role === "floor" || role === "ceiling") {
    return primaryArea > 0 ? primaryArea : oppositeArea;
  }
  if (role === "wall") {
    return primaryArea > 0 ? primaryArea : totalArea;
  }
  return totalArea;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) {
            value.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

export default function GlbTourViewer({
  project,
  initialRoomId,
  mode,
  versionId,
  initialNight = false,
  initialShowHint = true,
  returnHref = "/sanal-tur",
  publicShare,
  initialView = "walk",
}: {
  project: TourProject;
  initialRoomId?: number;
  mode: TourMode;
  versionId?: string;
  initialNight?: boolean;
  initialShowHint?: boolean;
  returnHref?: string;
  publicShare?: PublicShareContext;
  initialView?: "walk" | "dollhouse" | "cinema" | "pano";
}) {
  const account = useBelgeAccountOptional();
  const ownerId = account?.user?.id;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const initialRoom = useMemo(() => {
    if (initialRoomId !== undefined) {
      const found = project.rooms.find((r) => r.id === initialRoomId);
      if (found) return found;
    }
    return getDefaultRoom(project);
  }, [project, initialRoomId]);

  const glbConfig = project.glb;
  const upAxis: "y" | "z" = glbConfig?.upAxis ?? "y";
  const eyeHeight = glbConfig?.eyeHeight ?? 1.6;
  const walkSpeed = glbConfig?.walkSpeed ?? 2.35;

  const [activeMode, setActiveMode] = useState<TourMode>(
    publicShare ? "original" : mode,
  );
  const [room, setRoom] = useState<CatalogRoom>(initialRoom);
  const [planUnit, setPlanUnit] = useState<number>(initialRoom.unit);
  const [night, setNight] = useState(initialNight);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [dollhouseOpen, setDollhouseOpen] = useState(
    initialView === "dollhouse",
  );
  const [dollhousePreset, setDollhousePreset] =
    useState<DollhousePreset>("isometric");
  const [dollhouseCutHeight, setDollhouseCutHeight] = useState<number>(
    DOLLHOUSE_DEFAULT_CUT_HEIGHT,
  );
  const [dollhouseShowWhisper, setDollhouseShowWhisper] = useState(true);
  const [cinemaOpen, setCinemaOpen] = useState(initialView === "cinema");
  const [panoOpen, setPanoOpen] = useState(initialView === "pano");
  const [renderLook, setRenderLook] = useState<RenderLookPreset>("render");
  const [cinemaScope, setCinemaScope] = useState<DollhouseScope>("unit");
  const [cinemaUnit, setCinemaUnit] = useState<number>(initialRoom.unit);
  const panoPoseRef = useRef<PanoCameraPose | null>(null);
  const [galleryIdx, setGalleryIdx] = useState(0);
  const [showHint, setShowHint] = useState(initialShowHint);
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [surfaceSummary, setSurfaceSummary] =
    useState<GlbSurfaceSummary | null>(null);
  const [movableCount, setMovableCount] = useState(0);

  const [draft, setDraft] = useState<GlbLayoutDraft>(() => {
    if (typeof window === "undefined") return {};
    try {
      return parseGlbLayoutDraft(
        window.localStorage.getItem(tourStorageKey(project.slug, "guest")),
      );
    } catch {
      return {};
    }
  });
  const [undoStack, setUndoStack] = useState<GlbLayoutDraft[]>([]);
  const [versionLayout, setVersionLayout] = useState<GlbLayoutDraft | null>(
    null,
  );

  const draftRef = useRef<GlbLayoutDraft>(draft);
  const undoStackRef = useRef<GlbLayoutDraft[]>(undoStack);
  const cloudVersionRef = useRef<number>(0);
  const activeModeRef = useRef<TourMode>(activeMode);
  const roomRef = useRef<CatalogRoom>(room);
  const selectedPieceIdRef = useRef<string | null>(selectedPieceId);

  const movablesRef = useRef<Map<string, MovableEntry>>(new Map());
  const ceilingMeshesRef = useRef<THREE.Mesh[]>([]);
  const sceneMaterialsRef = useRef<
    { material: THREE.Material; origPlanes: THREE.Plane[] | null }[]
  >([]);
  const clipPlaneRef = useRef<THREE.Plane>(
    new THREE.Plane(new THREE.Vector3(0, -1, 0), DOLLHOUSE_DEFAULT_CUT_HEIGHT),
  );
  const initialDollhouseBounds = useMemo(
    () => computeDollhouseBounds(project.rooms),
    [project.rooms],
  );
  const initialDollhouseOrbit = useMemo(
    () => getDollhouseViewPreset(initialDollhouseBounds, "isometric"),
    [initialDollhouseBounds],
  );
  const dollhouseBoundsRef = useRef<Bounds3D>(initialDollhouseBounds);
  const dollhouseOrbitRef = useRef<DollhouseOrbitState>({
    ...initialDollhouseOrbit,
  });
  const dollhouseTargetOrbitRef = useRef<DollhouseOrbitState>({
    ...initialDollhouseOrbit,
  });
  const dollhouseOpenRef = useRef(dollhouseOpen);
  const cinemaOpenRef = useRef(cinemaOpen);
  const cinemaPoseRef = useRef<CinemaPoseSample | null>(null);
  const glbPinElsRef = useRef<Map<number, HTMLButtonElement>>(new Map());
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const selectionBoxRef = useRef<THREE.BoxHelper | null>(null);
  const yawRef = useRef<number>(initialRoom.yaw);
  const pitchRef = useRef<number>(0);
  const keysRef = useRef<Set<string>>(new Set());
  const nightRef = useRef(night);
  const renderLookRef = useRef<RenderLookPreset>(renderLook);
  const glbArchEnvRef = useRef<GlbArchvizEnvHandle | null>(null);
  const lightsRef = useRef<{
    ambient: THREE.AmbientLight;
    hemi: THREE.HemisphereLight;
    sun: THREE.DirectionalLight;
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
  } | null>(null);

  const canToggleEdit =
    !publicShare &&
    mode !== "version" &&
    project.capabilities.furnitureEditor;
  const canEdit = canToggleEdit && activeMode === "personal";

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    undoStackRef.current = undoStack;
  }, [undoStack]);

  useEffect(() => {
    activeModeRef.current = activeMode;
  }, [activeMode]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    selectedPieceIdRef.current = selectedPieceId;
  }, [selectedPieceId]);

  const syncSelectionBox = useCallback((pieceId: string | null) => {
    const box = selectionBoxRef.current;
    if (!box) return;
    if (!pieceId || activeModeRef.current !== "personal") {
      box.visible = false;
      return;
    }
    const entry = movablesRef.current.get(pieceId);
    if (!entry || !entry.object.visible) {
      box.visible = false;
      return;
    }
    box.setFromObject(entry.object);
    box.visible = true;
  }, []);

  const applyLayoutToScene = useCallback(
    (layoutToApply: GlbLayoutDraft) => {
      for (const entry of movablesRef.current.values()) {
        const res = computeGlbLocalTransform(
          entry.originPos,
          entry.originRot,
          layoutToApply[entry.id],
          upAxis,
        );
        entry.object.visible = res.visible;
        entry.object.position.set(res.pos[0], res.pos[1], res.pos[2]);
        entry.object.rotation.set(res.rot[0], res.rot[1], res.rot[2]);
        entry.object.updateMatrixWorld(true);
      }
      syncSelectionBox(selectedPieceIdRef.current);
    },
    [syncSelectionBox, upAxis],
  );

  // Sync scene whenever mode, draft, or loaded version changes
  useEffect(() => {
    if (activeMode === "original") {
      applyLayoutToScene({});
      syncSelectionBox(null);
    } else if (activeMode === "version") {
      applyLayoutToScene(versionLayout ?? {});
      syncSelectionBox(null);
    } else {
      applyLayoutToScene(draft);
    }
  }, [activeMode, draft, versionLayout, applyLayoutToScene, syncSelectionBox]);

  useEffect(() => {
    syncSelectionBox(selectedPieceId);
  }, [selectedPieceId, syncSelectionBox]);

  // Load saved cloud layout (signed-in) or read-only version snapshot
  useEffect(() => {
    if (publicShare || !ownerId) return;
    let cancelled = false;

    if (mode === "version" && versionId) {
      fetch(`/api/sanal-tur/surumler/${encodeURIComponent(versionId)}`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((json: { layout?: GlbLayoutDraft } | null) => {
          if (!cancelled && json?.layout) {
            setVersionLayout(json.layout);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    fetch(
      `/api/sanal-tur?projectId=${encodeURIComponent(project.id)}`,
      { cache: "no-store" },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          json: {
            version?: number;
            hasLayout?: boolean;
            layout?: GlbLayoutDraft;
          } | null,
        ) => {
          if (cancelled || !json) return;
          cloudVersionRef.current = json.version ?? 0;
          if (json.hasLayout && json.layout) {
            draftRef.current = json.layout;
            setDraft(json.layout);
          }
        },
      )
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [mode, ownerId, project.id, publicShare, versionId]);

  const persistDraft = useCallback(
    (next: GlbLayoutDraft) => {
      try {
        window.localStorage.setItem(
          tourStorageKey(project.slug, "guest"),
          serializeGlbLayoutDraft(next),
        );
      } catch {
        // ignore quota error
      }
      if (!publicShare && ownerId) {
        fetch("/api/sanal-tur", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: ownerId,
            projectId: project.id,
            version: cloudVersionRef.current,
            layout: next,
            lastRoomId: roomRef.current.id,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((json: { version?: number } | null) => {
            if (typeof json?.version === "number") {
              cloudVersionRef.current = json.version;
            }
          })
          .catch(() => {});
      }
    },
    [ownerId, project.id, project.slug, publicShare],
  );

  const commitDraft = useCallback(
    (updater: (prev: GlbLayoutDraft) => GlbLayoutDraft) => {
      const prev = draftRef.current;
      const next = updater(prev);
      draftRef.current = next;
      const nextStack = [...undoStackRef.current.slice(-24), prev];
      undoStackRef.current = nextStack;
      setDraft(next);
      setUndoStack(nextStack);
      applyLayoutToScene(next);
      persistDraft(next);
    },
    [applyLayoutToScene, persistDraft],
  );

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const last = stack[stack.length - 1];
    const remaining = stack.slice(0, -1);
    undoStackRef.current = remaining;
    draftRef.current = last;
    setUndoStack(remaining);
    setDraft(last);
    applyLayoutToScene(last);
    persistDraft(last);
  }, [applyLayoutToScene, persistDraft]);

  const handleRotateSelected = useCallback(
    (deltaDeg = 90) => {
      const id = selectedPieceIdRef.current;
      if (!id) return;
      commitDraft((prev) => {
        const cur = prev[id] ?? {};
        return {
          ...prev,
          [id]: {
            ...cur,
            ryDeg: (((cur.ryDeg ?? 0) + deltaDeg) % 360 + 360) % 360,
          },
        };
      });
    },
    [commitDraft],
  );

  const handleNudgeSelected = useCallback(
    (forwardStep: number, rightStep: number) => {
      const id = selectedPieceIdRef.current;
      if (!id) return;
      const sinY = Math.sin(yawRef.current);
      const cosY = Math.cos(yawRef.current);
      const stepDx = -sinY * forwardStep + cosY * rightStep;
      const stepDz = -cosY * forwardStep - sinY * rightStep;
      commitDraft((prev) => {
        const cur = prev[id] ?? {};
        return {
          ...prev,
          [id]: {
            ...cur,
            dx: Math.round(((cur.dx ?? 0) + stepDx) * 100) / 100,
            dz: Math.round(((cur.dz ?? 0) + stepDz) * 100) / 100,
          },
        };
      });
    },
    [commitDraft],
  );

  const handleResetSelected = useCallback(() => {
    const id = selectedPieceIdRef.current;
    if (!id) return;
    commitDraft((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }, [commitDraft]);

  const handleDeleteSelected = useCallback(() => {
    const id = selectedPieceIdRef.current;
    if (!id) return;
    commitDraft((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? {}), deleted: true },
    }));
    selectedPieceIdRef.current = null;
    setSelectedPieceId(null);
    setSelectedLabel(null);
  }, [commitDraft]);

  const teleportToRoom = useCallback(
    (target: CatalogRoom) => {
      setRoom(target);
      setPlanUnit(target.unit);
      setPanel(null);
      if (readSahneSettings().rememberLastRoom) {
        writeRememberedRoom(project.id, target.id);
      }
      if (cameraRef.current) {
        const [wx, wy, wz] = roomToWorldPosition(target, eyeHeight, upAxis);
        cameraRef.current.position.set(wx, wy, wz);
        yawRef.current = target.yaw;
        pitchRef.current = 0;
      }
    },
    [eyeHeight, project.id, upAxis],
  );

  useEffect(() => {
    nightRef.current = night;
    renderLookRef.current = renderLook;
    const refs = lightsRef.current;
    if (!refs) return;
    const dayExp = glbConfig?.dayExposure ?? 1.08;
    const nightExp = glbConfig?.nightExposure ?? 0.72;
    const lookCfg = RENDER_LOOK_PRESETS[renderLook];
    refs.scene.background = new THREE.Color(
      dollhouseOpenRef.current
        ? night
          ? 0x0e0d0c
          : 0x171513
        : night
          ? 0x10131c
          : 0xe9e6df,
    );
    refs.ambient.intensity = night ? 0.35 : 0.75;
    refs.hemi.intensity = night ? 0.45 : 0.9;
    refs.sun.intensity = night ? 0.5 : 1.35;
    refs.sun.color.setHex(night ? 0xffcf99 : lookCfg.glbSunHex);
    if (glbArchEnvRef.current) {
      glbArchEnvRef.current.applyPreset(
        renderLook,
        night,
        dayExp,
        nightExp,
        dollhouseOpenRef.current,
      );
    } else {
      refs.renderer.toneMappingExposure =
        (night ? nightExp : dayExp) * lookCfg.glbExposureMult;
    }
  }, [night, renderLook, glbConfig?.dayExposure, glbConfig?.nightExposure]);

  // Synchronize GLB Dollhouse cutaway state (clipping planes, ceiling visibility, camera FOV & studio backdrop)
  useEffect(() => {
    dollhouseOpenRef.current = dollhouseOpen;
    const refs = lightsRef.current;
    const cam = cameraRef.current;
    if (!refs || !cam) return;

    if (dollhouseOpen) {
      cinemaPoseRef.current = null;
      refs.renderer.localClippingEnabled = true;
      clipPlaneRef.current.constant = dollhouseCutHeight;
      for (const mesh of ceilingMeshesRef.current) {
        mesh.visible = false;
      }
      for (const entry of sceneMaterialsRef.current) {
        entry.material.clippingPlanes = [clipPlaneRef.current];
        entry.material.needsUpdate = true;
      }
      refs.scene.background = new THREE.Color(
        nightRef.current ? 0x0e0d0c : 0x171513,
      );
      cam.fov = 48;
      cam.updateProjectionMatrix();
      const presetState = getDollhouseViewPreset(
        dollhouseBoundsRef.current,
        dollhousePreset,
        cam.aspect,
        48,
      );
      dollhouseOrbitRef.current = { ...presetState };
      dollhouseTargetOrbitRef.current = { ...presetState };
    } else {
      refs.renderer.localClippingEnabled = false;
      for (const mesh of ceilingMeshesRef.current) {
        mesh.visible = true;
      }
      for (const entry of sceneMaterialsRef.current) {
        entry.material.clippingPlanes = entry.origPlanes;
        entry.material.needsUpdate = true;
      }
      refs.scene.background = new THREE.Color(
        nightRef.current ? 0x10131c : 0xe9e6df,
      );
      cam.fov = 62;
      cam.rotation.order = "YXZ";
      cam.updateProjectionMatrix();
      const [wx, wy, wz] = roomToWorldPosition(
        roomRef.current,
        eyeHeight,
        upAxis,
      );
      cam.position.set(wx, wy, wz);
      yawRef.current = roomRef.current.yaw;
      pitchRef.current = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dollhouseOpen, eyeHeight, upAxis, busy]);

  // Smoothly animate GLB dollhouse camera when user switches preset (3B Maket / Üstten / Çapraz)
  useEffect(() => {
    if (!dollhouseOpen) return;
    const cam = cameraRef.current;
    dollhouseTargetOrbitRef.current = getDollhouseViewPreset(
      dollhouseBoundsRef.current,
      dollhousePreset,
      cam?.aspect ?? 16 / 9,
      48,
    );
  }, [dollhouseOpen, dollhousePreset]);

  useEffect(() => {
    cinemaOpenRef.current = cinemaOpen;
    if (!cinemaOpen) {
      cinemaPoseRef.current = null;
    }
  }, [cinemaOpen]);

  const openGlbDollhouse = useCallback(() => {
    cinemaPoseRef.current = null;
    panoPoseRef.current = null;
    setCinemaOpen(false);
    setPanoOpen(false);
    setPanel(null);
    setShareOpen(false);
    selectedPieceIdRef.current = null;
    setSelectedPieceId(null);
    setSelectedLabel(null);
    setDollhouseShowWhisper(true);
    setDollhouseOpen(true);
  }, []);

  const openGlbCinema = useCallback(
    (scope: DollhouseScope = "unit", startUnit: number = roomRef.current.unit) => {
      panoPoseRef.current = null;
      setPanoOpen(false);
      setDollhouseOpen(false);
      setPanel(null);
      setShareOpen(false);
      selectedPieceIdRef.current = null;
      setSelectedPieceId(null);
      setSelectedLabel(null);
      setCinemaScope(scope);
      setCinemaUnit(startUnit);
      setCinemaOpen(true);
    },
    [],
  );

  const openGlbPano = useCallback(() => {
    cinemaPoseRef.current = null;
    setCinemaOpen(false);
    setDollhouseOpen(false);
    setPanel(null);
    setShareOpen(false);
    selectedPieceIdRef.current = null;
    setSelectedPieceId(null);
    setSelectedLabel(null);
    setPanoOpen(true);
  }, []);

  const handleGlbPanoApplyCamera = useCallback((pose: PanoCameraPose | null) => {
    panoPoseRef.current = pose;
    const cam = cameraRef.current;
    if (!pose && cam && Math.abs(cam.fov - 62) > 0.1) {
      cam.fov = 62;
      cam.updateProjectionMatrix();
    }
  }, []);

  const handleGlbPanoClose = useCallback(
    (finalRoom: CatalogRoom) => {
      panoPoseRef.current = null;
      setPanoOpen(false);
      const cam = cameraRef.current;
      if (cam) {
        cam.fov = 62;
        cam.updateProjectionMatrix();
      }
      teleportToRoom(finalRoom);
    },
    [teleportToRoom],
  );

  const handleGlbCinemaGoToStop = useCallback(
    (stop: CinemaStop) => {
      teleportToRoom(stop.room);
    },
    [teleportToRoom],
  );

  const handleGlbCinemaApplyPose = useCallback(
    (pose: CinemaPoseSample | null) => {
      cinemaPoseRef.current = pose;
    },
    [],
  );

  const handleGlbCinemaClose = useCallback(
    (finalRoom: CatalogRoom | null) => {
      cinemaPoseRef.current = null;
      setCinemaOpen(false);
      if (finalRoom) teleportToRoom(finalRoom);
    },
    [teleportToRoom],
  );

  // Mount Three.js WebGLRenderer + load TourPack GLB once per project sceneUrl
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !glbConfig?.sceneUrl) {
      queueMicrotask(() => {
        setError("Bu paket için geçerli bir 3B GLB dosyası tanımlanmamış.");
        setBusy(false);
      });
      return;
    }

    let disposed = false;
    let loadedRoot: THREE.Object3D | null = null;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => {
        setError("WebGL 2 destekli bir tarayıcı gerekli.");
        setBusy(false);
      });
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = nightRef.current
      ? (glbConfig.nightExposure ?? 0.72)
      : (glbConfig.dayExposure ?? 1.08);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(nightRef.current ? 0x10131c : 0xe9e6df);

    const camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.08,
      240,
    );
    const [startX, startY, startZ] = roomToWorldPosition(
      initialRoom,
      eyeHeight,
      upAxis,
    );
    camera.position.set(startX, startY, startZ);
    camera.rotation.order = "YXZ";
    cameraRef.current = camera;

    const ambient = new THREE.AmbientLight(
      0xffffff,
      nightRef.current ? 0.35 : 0.75,
    );
    const hemi = new THREE.HemisphereLight(
      0xf6f3ec,
      0x403a33,
      nightRef.current ? 0.45 : 0.9,
    );
    const sun = new THREE.DirectionalLight(
      nightRef.current ? 0xffcf99 : 0xfff8ee,
      nightRef.current ? 0.5 : 1.35,
    );
    sun.position.set(12, 18, 10);
    scene.add(ambient, hemi, sun);

    const selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0xd9b46e);
    selectionBox.visible = false;
    scene.add(selectionBox);
    selectionBoxRef.current = selectionBox;
    lightsRef.current = { ambient, hemi, sun, renderer, scene };

    const glbArchEnv = createGlbArchvizEnvironment({
      renderer,
      scene,
      ambientLight: ambient,
      sunLight: sun,
      hemiLight: hemi,
      glbConfig,
    });
    glbArchEnv.applyPreset(
      renderLookRef.current,
      nightRef.current,
      glbConfig.dayExposure ?? 1.08,
      glbConfig.nightExposure ?? 0.72,
      dollhouseOpenRef.current,
    );
    glbArchEnvRef.current = glbArchEnv;

    const loader = new GLTFLoader();
    loader.load(
      glbConfig.sceneUrl,
      (gltf) => {
        if (disposed) {
          disposeObject3D(gltf.scene);
          return;
        }
        const root = gltf.scene;
        loadedRoot = root;
        if (upAxis === "z") {
          root.rotation.x = -Math.PI / 2;
        }
        scene.add(root);

        const movables = new Map<string, MovableEntry>();
        const ceilings: THREE.Mesh[] = [];
        const uniqueMats = new Set<THREE.Material>();
        const areaSamples: {
          role: ReturnType<typeof classifyGlbMesh>;
          areaM2: number;
        }[] = [];
        let idx = 0;

        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const labelSource = obj.name || obj.parent?.name || `piece_${idx}`;
          const role = classifyGlbMesh(labelSource);
          const areaM2 = computeGeometryAreaM2(obj, role);
          areaSamples.push({ role, areaM2 });

          if (role === "ceiling") {
            ceilings.push(obj);
          }
          const mats = Array.isArray(obj.material)
            ? obj.material
            : [obj.material];
          for (const m of mats) {
            if (m) uniqueMats.add(m);
          }

          if (isMovableGlbRole(role)) {
            const id =
              `glb-${idx}-${labelSource.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(
                0,
                80,
              );
            obj.userData.glbPieceId = id;
            movables.set(id, {
              id,
              label: formatGlbPieceLabel(labelSource),
              object: obj,
              originPos: [obj.position.x, obj.position.y, obj.position.z],
              originRot: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
            });
          }
          idx++;
        });

        ceilingMeshesRef.current = ceilings;
        sceneMaterialsRef.current = Array.from(uniqueMats).map((material) => ({
          material,
          origPlanes: material.clippingPlanes ?? null,
        }));

        // Compute real 3D bounding box for crisp dollhouse framing
        const box = new THREE.Box3().setFromObject(root);
        if (!box.isEmpty()) {
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          dollhouseBoundsRef.current = {
            minX: box.min.x,
            maxX: box.max.x,
            minY: box.min.z,
            maxY: box.max.z,
            minZ: box.min.y,
            maxZ: box.max.y,
            centerX: center.x,
            centerY: center.z,
            centerZ: box.min.y + Math.min(1.1, size.y * 0.36),
            spanX: Math.max(4, size.x),
            spanY: Math.max(4, size.z),
            spanZ: Math.max(2.4, size.y),
            radius: Math.max(3, Math.hypot(size.x * 0.5, size.z * 0.5)),
          };
        }

        movablesRef.current = movables;
        setMovableCount(movables.size);
        setSurfaceSummary(summarizeGlbSurfaceAreas(areaSamples));
        glbArchEnv.upgradeLoadedRoot(
          root,
          Array.from(movables.values()).map((entry) => entry.object),
        );
        if (activeModeRef.current === "personal") {
          applyLayoutToScene(draftRef.current);
        } else {
          applyLayoutToScene({});
        }
        setBusy(false);
      },
      undefined,
      () => {
        if (!disposed) {
          setError(`3B sahne yüklenemedi (${glbConfig.sceneUrl}).`);
          setBusy(false);
        }
      },
    );

    const onResize = () => {
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    };
    window.addEventListener("resize", onResize);

    // Drag-to-look (Walk) OR Drag-to-orbit/pan (Dollhouse) + click-to-select furniture
    let dragging = false;
    let dragMode: "orbit" | "pan" = "orbit";
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const projVec = new THREE.Vector3();

    const onPointerDown = (e: PointerEvent) => {
      if (dollhouseOpenRef.current) {
        if (e.button === 2 || e.shiftKey) {
          dragMode = "pan";
        } else if (e.button === 0 || e.pointerType !== "mouse") {
          dragMode = "orbit";
        } else {
          return;
        }
        dragging = true;
        downX = e.clientX;
        downY = e.clientY;
        lastX = e.clientX;
        lastY = e.clientY;
        setDollhouseShowWhisper(false);
        return;
      }
      if (e.button !== 0 && e.pointerType === "mouse") return;
      dragging = true;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const moveX = e.clientX - lastX;
      const moveY = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (dollhouseOpenRef.current) {
        const tgt = dollhouseTargetOrbitRef.current;
        if (dragMode === "orbit") {
          tgt.azimuth -= moveX * 0.006;
          tgt.polar = clamp(
            tgt.polar - moveY * 0.005,
            DOLLHOUSE_MIN_POLAR,
            DOLLHOUSE_MAX_POLAR,
          );
        } else {
          const panScale = tgt.distance * 0.0014;
          const cosA = Math.cos(tgt.azimuth);
          const sinA = Math.sin(tgt.azimuth);
          tgt.targetX -= (moveX * cosA + moveY * sinA) * panScale;
          tgt.targetY -= (-moveX * sinA + moveY * cosA) * panScale;
        }
        return;
      }
      yawRef.current -= moveX * 0.0036;
      pitchRef.current = Math.max(
        -1.35,
        Math.min(1.35, pitchRef.current - moveY * 0.003),
      );
    };
    const onWheel = (e: WheelEvent) => {
      if (!dollhouseOpenRef.current) return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.12 : 0.89;
      dollhouseTargetOrbitRef.current.distance = clamp(
        dollhouseTargetOrbitRef.current.distance * factor,
        4.5,
        64,
      );
      setDollhouseShowWhisper(false);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (dollhouseOpenRef.current || cinemaOpenRef.current) return;
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved < 6 && activeModeRef.current === "personal" && loadedRoot) {
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        // Raycast full scene root so hidden furniture behind solid walls cannot be picked
        const hits = raycaster.intersectObject(loadedRoot, true);
        const firstVisible = hits.find((h) => {
          let cur: THREE.Object3D | null = h.object;
          while (cur) {
            if (!cur.visible) return false;
            cur = cur.parent;
          }
          return true;
        });
        let foundId: string | null = null;
        let cur: THREE.Object3D | null = firstVisible?.object ?? null;
        while (cur) {
          if (typeof cur.userData?.glbPieceId === "string") {
            foundId = cur.userData.glbPieceId;
            break;
          }
          cur = cur.parent;
        }
        if (foundId) {
          const entry = movablesRef.current.get(foundId);
          selectedPieceIdRef.current = foundId;
          setSelectedPieceId(foundId);
          setSelectedLabel(entry?.label ?? "Eşya");
        } else {
          selectedPieceIdRef.current = null;
          setSelectedPieceId(null);
          setSelectedLabel(null);
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      keysRef.current.add(e.code);

      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        if (activeModeRef.current === "personal") {
          e.preventDefault();
          handleUndo();
        }
        return;
      }

      if (e.code === "KeyO") {
        e.preventDefault();
        if (dollhouseOpenRef.current) setDollhouseOpen(false);
        else openGlbDollhouse();
        return;
      }
      if (e.code === "KeyP") {
        e.preventDefault();
        if (cinemaOpenRef.current) {
          cinemaPoseRef.current = null;
          setCinemaOpen(false);
        } else {
          openGlbCinema("unit", roomRef.current.unit);
        }
        return;
      }

      if (dollhouseOpenRef.current || cinemaOpenRef.current) {
        if (e.code === "Escape") {
          setDollhouseOpen(false);
          cinemaPoseRef.current = null;
          setCinemaOpen(false);
        }
        return;
      }

      if (e.code === "KeyM") setPanel((p) => (p === "plan" ? null : "plan"));
      else if (e.code === "KeyJ")
        setPanel((p) => (p === "metraj" ? null : "metraj"));
      else if (e.code === "KeyN") setNight((n) => !n);
      else if (e.code === "KeyH")
        setPanel((p) => (p === "help" ? null : "help"));
      else if (e.code === "KeyB" && canToggleEdit) {
        setActiveMode((m) => (m === "personal" ? "original" : "personal"));
      } else if (
        activeModeRef.current === "personal" &&
        selectedPieceIdRef.current
      ) {
        if (e.code === "KeyR") {
          e.preventDefault();
          handleRotateSelected(90);
        } else if (e.code === "KeyQ") {
          e.preventDefault();
          handleRotateSelected(-90);
        } else if (e.code === "Delete" || e.code === "Backspace") {
          e.preventDefault();
          handleDeleteSelected();
        } else if (e.code === "Digit0") {
          e.preventDefault();
          handleResetSelected();
        }
      }

      if (e.code === "Escape") {
        setPanel(null);
        setShareOpen(false);
        selectedPieceIdRef.current = null;
        setSelectedPieceId(null);
        setSelectedLabel(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    let rafId = 0;
    let lastTime = performance.now();
    let roomCheckAccum = 0;

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (dollhouseOpenRef.current) {
        const cur = dollhouseOrbitRef.current;
        const tgt = dollhouseTargetOrbitRef.current;
        cur.targetX = THREE.MathUtils.damp(cur.targetX, tgt.targetX, 9, dt);
        cur.targetY = THREE.MathUtils.damp(cur.targetY, tgt.targetY, 9, dt);
        cur.targetZ = THREE.MathUtils.damp(cur.targetZ, tgt.targetZ, 9, dt);
        cur.azimuth = THREE.MathUtils.damp(cur.azimuth, tgt.azimuth, 9, dt);
        cur.polar = THREE.MathUtils.damp(cur.polar, tgt.polar, 9, dt);
        cur.distance = THREE.MathUtils.damp(cur.distance, tgt.distance, 9, dt);

        const [cx, cy, cz] = computeDollhouseCameraPosition(cur, "y");
        camera.position.set(cx, cy, cz);
        camera.lookAt(cur.targetX, cur.targetZ, cur.targetY);
        camera.updateMatrixWorld();

        const w = window.innerWidth;
        const h = window.innerHeight;
        for (const r of project.rooms) {
          const el = glbPinElsRef.current.get(r.id);
          if (!el) continue;
          const [wx, wy, wz] = roomToWorldPosition(r, 1.15, upAxis);
          projVec.set(wx, wy, wz).project(camera);
          const visible =
            projVec.z >= -1 &&
            projVec.z <= 1 &&
            Math.abs(projVec.x) <= 1.04 &&
            Math.abs(projVec.y) <= 1.04;
          if (!visible) {
            el.style.opacity = "0";
            el.style.pointerEvents = "none";
          } else {
            const sx = (projVec.x * 0.5 + 0.5) * w;
            const sy = (-projVec.y * 0.5 + 0.5) * h;
            el.style.opacity = "1";
            el.style.pointerEvents = "auto";
            el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -50%)`;
          }
        }
      } else if (cinemaPoseRef.current) {
        const pose = cinemaPoseRef.current;
        const [wx, wy, wz] = roomToWorldPosition(
          { x: pose.x, y: pose.y, eye: pose.z },
          pose.z,
          upAxis,
        );
        camera.position.set(wx, wy, wz);
        camera.rotation.order = "YXZ";
        camera.rotation.y = pose.yaw;
        camera.rotation.x = pose.pitch;
        camera.rotation.z = 0;
      } else if (panoPoseRef.current) {
        const pose = panoPoseRef.current;
        const [wx, wy, wz] = roomToWorldPosition(
          { x: pose.x, y: pose.y, eye: pose.z },
          pose.z,
          upAxis,
        );
        camera.position.set(wx, wy, wz);
        camera.rotation.order = "YXZ";
        camera.rotation.y = pose.yaw;
        camera.rotation.x = pose.pitch;
        camera.rotation.z = 0;
        if (Math.abs(camera.fov - pose.fovDeg) > 0.05) {
          camera.fov = pose.fovDeg;
          camera.updateProjectionMatrix();
        }
      } else {
        const keys = keysRef.current;
        const speed =
          (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 1.7 : 1) *
          walkSpeed;
        const fwd =
          (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) -
          (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
        const strafe =
          (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
          (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);

        if (fwd !== 0 || strafe !== 0) {
          const sinY = Math.sin(yawRef.current);
          const cosY = Math.cos(yawRef.current);
          const dx = (-sinY * fwd + cosY * strafe) * speed * dt;
          const dz = (-cosY * fwd - sinY * strafe) * speed * dt;
          camera.position.x += dx;
          camera.position.z += dz;
          roomCheckAccum += dt;
          if (roomCheckAccum > 0.35) {
            roomCheckAccum = 0;
            const [rx, ry] = worldToRoomCoords(
              camera.position.x,
              camera.position.z,
              upAxis,
            );
            const nearest = computeNearestRoom(project.rooms, rx, ry);
            if (nearest) {
              setRoom((prev) => (prev.id === nearest.id ? prev : nearest));
            }
          }
        }

        camera.rotation.order = "YXZ";
        camera.rotation.y = yawRef.current;
        camera.rotation.x = pitchRef.current;
        camera.rotation.z = 0;
      }

      glbArchEnv.renderFrame(
        camera,
        renderLookRef.current,
        nightRef.current,
        dollhouseOpenRef.current,
      );
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      if (loadedRoot) {
        disposeObject3D(loadedRoot);
      }
      ceilingMeshesRef.current = [];
      sceneMaterialsRef.current = [];
      glbArchEnv.dispose();
      glbArchEnvRef.current = null;
      selectionBox.dispose();
      selectionBoxRef.current = null;
      lightsRef.current = null;
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.slug, glbConfig?.sceneUrl]);

  const activeSlide = project.gallery[galleryIdx] ?? project.gallery[0];
  const activeRenderLook = RENDER_LOOK_PRESETS[renderLook];
  const portalTarget = typeof document !== "undefined" ? document.body : null;

  return (
    <div
      className={styles.studio}
      data-testid="glb-tour-viewer"
      data-ready={!busy && !error}
      data-mode={activeMode}
      data-pieces={movableCount}
      data-dollhouse={dollhouseOpen}
      data-cinema={cinemaOpen}
      data-pano={panoOpen}
      data-render-look={renderLook}
    >
      <canvas
        ref={canvasRef}
        className={styles.view}
        aria-label={`${project.title} 3B sanal tur sahnesi`}
        tabIndex={0}
      />
      {!panoOpen && !dollhouseOpen && activeRenderLook.vignetteOpacity > 0 && (
        <div
          className={styles.renderLookVeil}
          style={{ background: activeRenderLook.toneOverlay }}
          aria-hidden="true"
        />
      )}

      {(busy || error) && (
        <div className={styles.cover}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={project.coverImage}
            alt=""
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
          <div role="status">
            {error ? (
              <>
                <strong>3B sahne açılamadı</strong>
                <p>{error}</p>
                <button type="button" onClick={() => location.reload()}>
                  Yeniden dene
                </button>
              </>
            ) : (
              <>
                <i />
                3B sahne yükleniyor…
              </>
            )}
          </div>
        </div>
      )}

      <header className={styles.header}>
        <div className={styles.brand}>
          {!publicShare && (
            <Link prefetch={false} href={returnHref} aria-label="Kataloğa dön">
              <ArrowLeft />
            </Link>
          )}
          <button
            type="button"
            className={styles.roomChip}
            onClick={() => {
              setPlanUnit(room.unit);
              setPanel("plan");
            }}
            aria-label="Kat planını aç ve oda değiştir"
            disabled={busy || !!error}
          >
            <span className={styles.roomChipUnit}>
              {unitShortName(room.unit, project.unitLabels)}
            </span>
            <strong>{room.label}</strong>
            <span className={styles.roomChipArea}>
              {room.area.toLocaleString("tr-TR", {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{" "}
              m²
            </span>
            <ChevronDown size={15} />
          </button>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.actionFeatureBtn} ${styles.actionFeatureHighlight}`}
            aria-label="360° Oda Gezintisi (G)"
            title="360° Oda Gezintisi (G)"
            data-testid="tour-pano-btn"
            disabled={busy || !!error}
            onClick={openGlbPano}
          >
            <Compass size={16} />
            <span className={styles.actionFeatureLabel}>360° Gez</span>
          </button>
          <button
            type="button"
            className={styles.actionFeatureBtn}
            aria-label="3B Kuşbakışı Maket (O)"
            title="3B Kuşbakışı Maket (O)"
            data-testid="tour-dollhouse-btn"
            disabled={busy || !!error}
            onClick={openGlbDollhouse}
          >
            <Box size={16} />
            <span className={styles.actionFeatureLabel}>3B Maket</span>
          </button>
          <button
            type="button"
            className={styles.actionFeatureBtn}
            aria-label="Sinematik Otomatik Tur (P)"
            title="Sinematik Otomatik Tur (P)"
            data-testid="tour-cinema-btn"
            disabled={busy || !!error}
            onClick={() => openGlbCinema("unit", room.unit)}
          >
            <Play size={16} />
            <span className={styles.actionFeatureLabel}>Otomatik Tur</span>
          </button>
          <button
            type="button"
            className={renderLook !== "original" ? styles.actionFeatureActive : undefined}
            aria-label={`Görünüm: ${activeRenderLook.label} (V)`}
            title={`Görünüm: ${activeRenderLook.label} (V)`}
            data-testid="tour-render-look-btn"
            disabled={busy || !!error}
            onClick={() => setRenderLook((prev) => nextRenderLookPreset(prev))}
          >
            <Sparkles size={16} />
          </button>
          {canToggleEdit && (
            <button
              type="button"
              aria-label={
                activeMode === "personal"
                  ? "Orijinal görünüme geç (B)"
                  : "Düzenleme moduna geç (B)"
              }
              title={
                activeMode === "personal"
                  ? "Düzenleme aktif — Orijinal ile karşılaştır (B)"
                  : "Eşyaları düzenle (B)"
              }
              data-testid="glb-toggle-edit-btn"
              onClick={() => {
                setActiveMode((m) =>
                  m === "personal" ? "original" : "personal",
                );
                selectedPieceIdRef.current = null;
                setSelectedPieceId(null);
                setSelectedLabel(null);
              }}
              style={
                activeMode === "personal"
                  ? {
                      background: "rgba(217, 180, 110, 0.24)",
                      color: "#f5d79b",
                      border: "1px solid rgba(217, 180, 110, 0.55)",
                    }
                  : undefined
              }
            >
              <Pencil size={18} />
            </button>
          )}
          {project.capabilities.metraj && (
            <button
              type="button"
              aria-label="Otomatik 3B Metraj (J)"
              title="Otomatik 3B Metraj (J)"
              onClick={() =>
                setPanel((p) => (p === "metraj" ? null : "metraj"))
              }
            >
              <Layers size={18} />
            </button>
          )}
          <button
            type="button"
            aria-label="Render galerisi"
            title="Render galerisi"
            onClick={() => setPanel("gallery")}
          >
            <Images size={18} />
          </button>
          <button
            type="button"
            aria-label={night ? "Gündüz ışığı" : "Akşam ışığı"}
            title="Gündüz / Akşam (N)"
            onClick={() => setNight((n) => !n)}
          >
            {night ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {project.capabilities.shareQr && (
            <button
              type="button"
              aria-label="Paylaş ve QR kod"
              title="Paylaş ve QR kod"
              onClick={() => setShareOpen(true)}
            >
              <Share2 size={18} />
            </button>
          )}
          <button
            type="button"
            aria-label="Kontroller (H)"
            title="Kontroller (H)"
            onClick={() => setPanel("help")}
          >
            <CircleHelp size={18} />
          </button>
        </div>
      </header>

      {/* Portal-isolated overlays & modals so tour.module.css (.studio svg / button) never distorts them */}
      {portalTarget &&
        createPortal(
          <>
            {showHint && !busy && !error && !dollhouseOpen && !cinemaOpen && (
              <div
                role="note"
                style={{
                  position: "fixed",
                  bottom: 20,
                  left: "50%",
                  transform: "translateX(-50%)",
                  background: "rgba(20, 18, 16, 0.88)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "#f5f1e8",
                  padding: "9px 15px",
                  borderRadius: 10,
                  fontSize: 13,
                  fontFamily: "var(--font-plex-sans), Arial, sans-serif",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  zIndex: 25,
                  maxWidth: "calc(100vw - 32px)",
                }}
              >
                <span>
                  W A S D ile yürüyün · Sürükleyerek 360° bakın
                  {canEdit
                    ? " · Eşyalara tıklayıp taşıyın, döndürün veya kaldırın"
                    : canToggleEdit
                      ? " · Kalem simgesi (B) ile eşya düzenleyin"
                      : ""}
                </span>
                <button
                  type="button"
                  aria-label="İpucunu kapat"
                  onClick={() => setShowHint(false)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#d9b46e",
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                    padding: 2,
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {canEdit && selectedPieceId && !dollhouseOpen && !cinemaOpen && (
              <div
                data-testid="glb-piece-toolbar"
                style={{
                  position: "fixed",
                  bottom: showHint ? 70 : 24,
                  left: "50%",
                  transform: "translateX(-50%)",
                  background: "rgba(22, 20, 18, 0.95)",
                  border: "1px solid rgba(217,180,110,0.38)",
                  color: "#fff",
                  padding: "10px 14px",
                  borderRadius: 12,
                  fontFamily: "var(--font-plex-sans), Arial, sans-serif",
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  justifyContent: "center",
                  gap: 8,
                  zIndex: 30,
                  maxWidth: "calc(100vw - 24px)",
                }}
              >
                <strong style={{ fontSize: 13, marginRight: 4 }}>
                  {selectedLabel}
                </strong>
                <div style={{ display: "inline-flex", gap: 4 }}>
                  <button
                    type="button"
                    aria-label="İleri kaydır (15 cm)"
                    title="İleri kaydır"
                    onClick={() => handleNudgeSelected(0.15, 0)}
                    style={toolbarBtnStyle}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Geri kaydır (15 cm)"
                    title="Geri kaydır"
                    onClick={() => handleNudgeSelected(-0.15, 0)}
                    style={toolbarBtnStyle}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Sola kaydır (15 cm)"
                    title="Sola kaydır"
                    onClick={() => handleNudgeSelected(0, -0.15)}
                    style={toolbarBtnStyle}
                  >
                    <ArrowLeft size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Sağa kaydır (15 cm)"
                    title="Sağa kaydır"
                    onClick={() => handleNudgeSelected(0, 0.15)}
                    style={toolbarBtnStyle}
                  >
                    <ArrowRight size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleRotateSelected(90)}
                  style={toolbarBtnStyle}
                >
                  <RotateCw size={14} /> 90°
                </button>
                <button
                  type="button"
                  onClick={handleResetSelected}
                  style={toolbarBtnStyle}
                  title="İlk konuma sıfırla (0)"
                >
                  <RotateCcw size={14} /> Sıfırla
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  style={{
                    ...toolbarBtnStyle,
                    border: "1px solid rgba(239,68,68,0.45)",
                    background: "rgba(239,68,68,0.18)",
                    color: "#fecaca",
                  }}
                >
                  <Trash2 size={14} /> Kaldır
                </button>
              </div>
            )}

            {canEdit && undoStack.length > 0 && !dollhouseOpen && !cinemaOpen && (
              <button
                type="button"
                data-testid="glb-undo-btn"
                onClick={handleUndo}
                style={{
                  position: "fixed",
                  right: 20,
                  bottom: showHint ? 72 : 24,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "9px 14px",
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "rgba(22, 20, 18, 0.94)",
                  color: "#f5f1e8",
                  fontFamily: "var(--font-plex-sans), Arial, sans-serif",
                  fontSize: 13,
                  cursor: "pointer",
                  zIndex: 31,
                }}
              >
                <Undo2 size={15} /> Geri al
              </button>
            )}

            {panel && (
              <div
                role="dialog"
                aria-modal="true"
                data-testid={`glb-panel-${panel}`}
                style={{
                  position: "fixed",
                  inset: 0,
                  background: "rgba(12, 11, 10, 0.72)",
                  display: "grid",
                  placeItems: "center",
                  padding: 20,
                  zIndex: 60,
                  fontFamily: "var(--font-plex-sans), Arial, sans-serif",
                }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) setPanel(null);
                }}
              >
                <div
                  style={{
                    width: "min(720px, 100%)",
                    maxHeight: "86svh",
                    overflowY: "auto",
                    background: "#1c1916",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 16,
                    padding: 22,
                    color: "#f5f1e8",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 16,
                    }}
                  >
                    <h2 style={{ margin: 0, fontSize: 19, fontWeight: 600 }}>
                      {panel === "plan"
                        ? "Kat Planı ve Odalar"
                        : panel === "metraj"
                          ? "Otomatik 3B Yüzey Metrajı"
                          : panel === "gallery"
                            ? (activeSlide?.title ?? "Galeri")
                            : "Kontroller"}
                    </h2>
                    <button
                      type="button"
                      aria-label="Kapat"
                      onClick={() => setPanel(null)}
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "#fff",
                        cursor: "pointer",
                        padding: 4,
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <X size={20} />
                    </button>
                  </div>

                  {panel === "plan" && (
                    <div style={{ display: "grid", gap: 16 }}>
                      <div
                        style={
                          {
                            background: "#12100e",
                            borderRadius: 12,
                            padding: 12,
                            color: "#f5f1e8",
                            "--accent": "#d9b46e",
                          } as React.CSSProperties
                        }
                      >
                        <SahnePlanSvg
                          project={project}
                          unit={planUnit}
                          room={room}
                          interactive
                          onSelectUnit={(u) => setPlanUnit(u)}
                        />
                      </div>
                      <div
                        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
                      >
                        {project.units.map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => setPlanUnit(u)}
                            style={{
                              padding: "7px 13px",
                              borderRadius: 8,
                              border: "1px solid rgba(255,255,255,0.16)",
                              background:
                                u === planUnit
                                  ? "#d9b46e"
                                  : "rgba(255,255,255,0.06)",
                              color: u === planUnit ? "#191714" : "#fff",
                              cursor: "pointer",
                              fontSize: 13,
                              fontWeight: u === planUnit ? 600 : 400,
                            }}
                          >
                            {unitDisplayName(u, project.unitLabels)}
                          </button>
                        ))}
                      </div>
                      <div style={{ display: "grid", gap: 8 }}>
                        {project.rooms
                          .filter((r) => r.unit === planUnit)
                          .map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => teleportToRoom(r)}
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                padding: "11px 14px",
                                borderRadius: 10,
                                border:
                                  r.id === room.id
                                    ? "1px solid #d9b46e"
                                    : "1px solid rgba(255,255,255,0.1)",
                                background: "rgba(255,255,255,0.04)",
                                color: "#fff",
                                cursor: "pointer",
                                fontSize: 14,
                              }}
                            >
                              <span>
                                {r.label} (
                                {unitDisplayName(r.unit, project.unitLabels)})
                              </span>
                              <span style={{ opacity: 0.75 }}>
                                {r.area.toLocaleString("tr-TR", {
                                  minimumFractionDigits: 1,
                                  maximumFractionDigits: 1,
                                })}{" "}
                                m²
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}

                  {panel === "metraj" && (
                    <div style={{ display: "grid", gap: 12 }}>
                      <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>
                        {project.title} ·{" "}
                        {roomDisplayLocation(room, project.unitLabels)} (3B
                        mimari yüzey geometrisinden hesaplandı)
                      </p>
                      {surfaceSummary ? (
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns:
                              "repeat(auto-fit, minmax(140px, 1fr))",
                            gap: 10,
                          }}
                        >
                          {[
                            ["Zemin", surfaceSummary.floorM2],
                            ["Duvar", surfaceSummary.wallM2],
                            ["Tavan", surfaceSummary.ceilingM2],
                            ["Kapı / Pencere", surfaceSummary.openingsM2],
                          ].map(([label, val]) => (
                            <div
                              key={String(label)}
                              style={{
                                padding: 12,
                                borderRadius: 10,
                                background: "rgba(255,255,255,0.05)",
                              }}
                            >
                              <div style={{ fontSize: 12, opacity: 0.7 }}>
                                {label}
                              </div>
                              <strong style={{ fontSize: 18 }}>
                                {Number(val).toLocaleString("tr-TR", {
                                  minimumFractionDigits: 1,
                                  maximumFractionDigits: 1,
                                })}{" "}
                                m²
                              </strong>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p style={{ margin: 0, fontSize: 13 }}>
                          3B sahne yüklendikten sonra otomatik metraj burada
                          görünür.
                        </p>
                      )}
                    </div>
                  )}

                  {panel === "gallery" && activeSlide && (
                    <div style={{ display: "grid", gap: 12 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeSlide.src}
                        alt={activeSlide.title}
                        style={{
                          width: "100%",
                          borderRadius: 10,
                          maxHeight: "56svh",
                          objectFit: "cover",
                        }}
                      />
                      {project.gallery.length > 1 && (
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setGalleryIdx(
                                (i) =>
                                  (i - 1 + project.gallery.length) %
                                  project.gallery.length,
                              )
                            }
                            style={toolbarBtnStyle}
                          >
                            Önceki
                          </button>
                          <span>
                            {galleryIdx + 1} / {project.gallery.length}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setGalleryIdx(
                                (i) => (i + 1) % project.gallery.length,
                              )
                            }
                            style={toolbarBtnStyle}
                          >
                            Sonraki
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {panel === "help" && (
                    <div
                      style={{
                        display: "grid",
                        gap: 10,
                        fontSize: 14,
                        lineHeight: 1.55,
                      }}
                    >
                      <p style={{ margin: 0 }}>
                        <b>Yürüyüş & Bakış:</b> W A S D veya ok tuşlarıyla
                        yürüyün, Shift ile hızlanın, ekranda sürükleyerek 360°
                        etrafınıza bakın.
                      </p>
                      <p style={{ margin: 0 }}>
                        <b>Kısayollar:</b> O 3B kuşbakışı maket · P sinematik
                        otomatik tur · M kat planı · J 3B metraj · N
                        gündüz/akşam ışığı · B düzenle/orijinal karşılaştır · H
                        yardım.
                      </p>
                      <p style={{ margin: 0 }}>
                        <b>Eşya Düzenleme:</b> Düzenleme modunda hareketli
                        mobilya ve vitrifiyelere tıklayıp ok düğmeleriyle
                        kaydırabilir, Q/R ile 90° döndürebilir, 0 ile
                        sıfırlayabilir, Delete ile kaldırabilir veya Ctrl+Z ile
                        geri alabilirsiniz.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>,
          portalTarget,
        )}

      {dollhouseOpen && !busy && !error && portalTarget &&
        createPortal(
          <div
            className={dollhouseStyles.backdrop}
            style={{ background: "transparent", pointerEvents: "none" }}
            role="region"
            aria-label="3B Kuşbakışı Maket"
            data-testid="dollhouse-overlay"
            data-preset={dollhousePreset}
          >
            <div className={dollhouseStyles.pinLayer}>
              {project.rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  data-testid={`dollhouse-room-pin-${r.id}`}
                  ref={(el) => {
                    if (el) glbPinElsRef.current.set(r.id, el);
                    else glbPinElsRef.current.delete(r.id);
                  }}
                  className={`${dollhouseStyles.pinBtn} ${
                    r.id === room.id ? dollhouseStyles.pinCurrent : ""
                  }`}
                  style={{ opacity: 0 }}
                  onClick={() => {
                    setDollhouseOpen(false);
                    teleportToRoom(r);
                  }}
                >
                  <span>{r.label}</span>
                  <span className={dollhouseStyles.pinArea}>
                    {r.area.toLocaleString("tr-TR", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}{" "}
                    m²
                  </span>
                </button>
              ))}
            </div>

            <div className={dollhouseStyles.topBar}>
              <div className={dollhouseStyles.topLeft}>
                <button
                  type="button"
                  className={dollhouseStyles.backBtn}
                  data-testid="dollhouse-close-btn"
                  onClick={() => setDollhouseOpen(false)}
                >
                  <ArrowLeft size={16} />
                  <span>İçe Dön</span>
                </button>
                <div className={dollhouseStyles.titleBlock}>
                  <span className={dollhouseStyles.titleMain}>
                    {project.title}
                  </span>
                  <span className={dollhouseStyles.titleMeta}>
                    · 3B Maket
                  </span>
                </div>
              </div>
              <div className={dollhouseStyles.topRight}>
                <button
                  type="button"
                  className={dollhouseStyles.iconBtn}
                  aria-label={night ? "Gündüz ışığı" : "Akşam ışığı"}
                  onClick={() => setNight((n) => !n)}
                >
                  {night ? <Sun size={16} /> : <Moon size={16} />}
                </button>
              </div>
            </div>

            {dollhouseShowWhisper && (
              <div className={dollhouseStyles.whisper} aria-hidden="true">
                Döndürmek için sürükleyin · İçine girmek için bir odaya tıklayın
              </div>
            )}

            <div className={dollhouseStyles.dockWrap}>
              <div className={dollhouseStyles.dock}>
                <div
                  className={dollhouseStyles.segGroup}
                  role="group"
                  aria-label="Kamera açısı"
                >
                  {(
                    [
                      ["isometric", "3B Maket"],
                      ["top", "Üstten"],
                      ["showcase", "Çapraz"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`dollhouse-preset-${id}`}
                      className={`${dollhouseStyles.segBtn} ${
                        dollhousePreset === id
                          ? dollhouseStyles.segBtnActive
                          : ""
                      }`}
                      onClick={() => setDollhousePreset(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <span
                  className={dollhouseStyles.divider}
                  aria-hidden="true"
                />

                <label
                  className={dollhouseStyles.cutControl}
                  title="Duvar kesit yüksekliği"
                >
                  <span>Kesit</span>
                  <input
                    type="range"
                    className={dollhouseStyles.cutSlider}
                    min={DOLLHOUSE_MIN_CUT_HEIGHT}
                    max={DOLLHOUSE_MAX_CUT_HEIGHT}
                    step={0.05}
                    value={dollhouseCutHeight}
                    aria-label="Duvar kesit yüksekliği"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setDollhouseCutHeight(v);
                      clipPlaneRef.current.constant = v;
                    }}
                  />
                  <span className={dollhouseStyles.cutValue}>
                    {dollhouseCutHeight.toLocaleString("tr-TR", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                    m
                  </span>
                </label>

                <div className={dollhouseStyles.iconGroup}>
                  <button
                    type="button"
                    className={dollhouseStyles.iconBtn}
                    aria-label="Uzaklaş"
                    onClick={() => {
                      dollhouseTargetOrbitRef.current.distance = clamp(
                        dollhouseTargetOrbitRef.current.distance * 1.18,
                        4.5,
                        64,
                      );
                    }}
                  >
                    <Minus size={15} />
                  </button>
                  <button
                    type="button"
                    className={dollhouseStyles.iconBtn}
                    aria-label="Yakınlaş"
                    onClick={() => {
                      dollhouseTargetOrbitRef.current.distance = clamp(
                        dollhouseTargetOrbitRef.current.distance * 0.84,
                        4.5,
                        64,
                      );
                    }}
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    type="button"
                    className={dollhouseStyles.iconBtn}
                    aria-label="Açıyı sıfırla"
                    onClick={() => {
                      const cam = cameraRef.current;
                      dollhouseTargetOrbitRef.current = getDollhouseViewPreset(
                        dollhouseBoundsRef.current,
                        dollhousePreset,
                        cam?.aspect ?? 16 / 9,
                        48,
                      );
                    }}
                  >
                    <RotateCcw size={15} />
                  </button>
                </div>

                <span
                  className={dollhouseStyles.divider}
                  aria-hidden="true"
                />

                <button
                  type="button"
                  className={dollhouseStyles.primaryBtn}
                  data-testid="dollhouse-start-cinema-btn"
                  onClick={() => openGlbCinema("unit", room.unit)}
                >
                  <Play size={14} />
                  <span>Otomatik Tur</span>
                </button>
              </div>
            </div>
          </div>,
          portalTarget,
        )}

      {cinemaOpen && !busy && !error && (
        <CinemaOverlay
          project={project}
          initialUnit={cinemaUnit}
          initialScope={cinemaScope}
          night={night}
          onToggleNight={() => setNight((n) => !n)}
          onGoToStop={handleGlbCinemaGoToStop}
          onApplyPose={handleGlbCinemaApplyPose}
          onOpenDollhouse={openGlbDollhouse}
          onClose={handleGlbCinemaClose}
        />
      )}

      {panoOpen && !busy && !error && (
        <PanoWalkOverlay
          project={project}
          currentRoom={room}
          renderLook={renderLook}
          onChangeRenderLook={setRenderLook}
          night={night}
          onToggleNight={() => setNight((n) => !n)}
          onSelectRoom={(nextRoom) => teleportToRoom(nextRoom)}
          onApplyCamera={handleGlbPanoApplyCamera}
          onOpenFullPlan={() => {
            panoPoseRef.current = null;
            setPanoOpen(false);
            setPlanUnit(room.unit);
            setPanel("plan");
          }}
          onClose={handleGlbPanoClose}
        />
      )}

      {shareOpen && (
        <TourShareModal
          project={project}
          currentRoom={room}
          initialScope="room"
          initialLighting={night ? "night" : "day"}
          lockedPublicShare={publicShare}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}

const toolbarBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  padding: "6px 10px",
  borderRadius: 8,
  border: "1px solid rgba(255,255,255,0.18)",
  background: "rgba(255,255,255,0.08)",
  color: "#fff",
  cursor: "pointer",
  fontSize: 12,
};
