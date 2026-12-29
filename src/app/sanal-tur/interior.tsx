"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  Box,
  ChevronDown,
  CircleHelp,
  Compass,
  Expand,
  Images,
  Moon,
  Play,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type { Room, Pose, Tour } from "./tour";
import type { SofaEnhancerHandle } from "./sofas";
import type { HeroFurnitureEnhancerHandle } from "./hero-furniture";
import type { MajorFurnitureEnhancerHandle } from "./major-furniture";
import type { ArchvizRealismHandle } from "./archviz-realism";
import type { Layout } from "./layout-data";
import { useBelgeAccountOptional } from "@/components/belge-hesap/account-provider";
import {
  MUSTAFA_SELVI_PROJECT,
  unitDisplayName,
  unitShortName,
  type TourProject,
} from "@/lib/sanal-tur/catalog";
import { tourStorageKey } from "@/lib/sanal-tur/tour-pack";
import {
  readSahneSettings,
  writeRememberedRoom,
  writeSahneSettings,
} from "@/lib/sanal-tur/settings";
import {
  formatRenderQualityBadge,
  nextRenderQualitySetting,
  RENDER_QUALITY_META,
  type RenderQualitySetting,
  type ResolvedQualityProfile,
} from "@/lib/sanal-tur/render-quality";
import {
  resolveWorkspaceShortcut,
  type WorkspaceOverlay,
  type WorkspaceSlot,
} from "@/lib/sanal-tur/fps-workspace";
import { playFpsSound } from "@/lib/sanal-tur/fps-audio";
import { EditorBar, type TourMode } from "./editor-bar";
import { LaserTools, type LaserFpsHudState } from "./laser-tools";
import { CabinetTools, type CabinetFpsHudState } from "./cabinet-tools";
import { MetrajPanel } from "./metraj-panel";
import { TourShareModal } from "./share-modal";
import { DollhouseOverlay } from "./dollhouse-overlay";
import { CinemaOverlay } from "./cinema-overlay";
import { PanoWalkOverlay, type PanoCameraPose } from "./pano-walk-overlay";
import type {
  CinemaPoseSample,
  CinemaStop,
  DollhouseScope,
} from "@/lib/sanal-tur/dollhouse-cinema";
import {
  SELVI_ENTRANCE_PORTALS,
  type WalkNavGrid,
} from "@/lib/sanal-tur/walkthrough-path";
import {
  nextRenderLookPreset,
  RENDER_LOOK_PRESETS,
  type NavGridLike,
  type RenderLookPreset,
} from "@/lib/sanal-tur/pano-walk";
import type { PublicShareContext } from "@/lib/sanal-tur/share";
import type { CabinetBridge } from "@/lib/sanal-tur/cabinet-bridge";
import styles from "./tour.module.css";

type Panel = "plan" | "help" | "gallery" | null;

type VersionSnapshot = {
  id: string;
  name: string;
  kind: "named" | "recovery";
  lastRoomId: number | null;
  changeCount: number;
  layout: Layout;
};
function area(room: Room) {
  return (
    room.area.toLocaleString("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + " m²"
  );
}

function Floor({
  grid,
  rooms,
  room,
  unit,
  choose,
}: {
  grid: Uint8Array;
  rooms: Room[];
  room: Room;
  unit: number;
  choose: (room: Room) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext("2d")!,
      img = ctx.createImageData(1190, 590);
    const palette = [
      [245, 241, 233],
      [45, 52, 49],
      [181, 164, 138],
      [213, 206, 192],
      [189, 208, 194],
      [220, 138, 82],
    ];
    for (let i = 0; i < grid.length; i++) {
      const id = grid[i] & 127;
      const color =
        palette[
          id === 99
            ? 1
            : id === 100
              ? 2
              : id === room.id
                ? 5
                : rooms[id - 1]?.unit === unit
                  ? 4
                  : id
                    ? 3
                    : 0
        ];
      const j = ((i % 1190) + (589 - Math.floor(i / 1190)) * 1190) * 4;
      img.data[j] = color[0];
      img.data[j + 1] = color[1];
      img.data[j + 2] = color[2];
      img.data[j + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.font = "bold 23px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const [num, x, y] of [
      [11, 278, 153],
      [12, 588, 145],
      [13, 916, 153],
      [10, 278, 436],
      [15, 588, 445],
      [14, 916, 436],
    ]) {
      ctx.fillStyle = num === unit ? "#225749" : "#3d413d";
      ctx.beginPath();
      ctx.roundRect(x - 36, y - 21, 72, 42, 12);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText("D" + num, x, y);
    }
  }, [grid, room, rooms, unit]);
  return (
    <canvas
      ref={ref}
      width={1190}
      height={590}
      aria-label="İkinci kat planı"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 1190,
          y = 589 - ((e.clientY - r.top) / r.height) * 590;
        for (let d = 0; d <= 25; d += 2)
          for (let a = 0; a < 6.28; a += 0.39) {
            const i =
              Math.round(x + d * Math.cos(a)) +
              1190 * Math.round(y + d * Math.sin(a));
            const target = rooms[(grid[i] & 127) - 1];
            if (target) {
              choose(target);
              return;
            }
          }
      }}
    />
  );
}

export default function Interior({
  project = MUSTAFA_SELVI_PROJECT,
  rooms,
  initialRoomId,
  mode = "personal",
  versionId,
  initialCompare = false,
  initialNight = false,
  returnHref = "/sanal-tur",
  publicShare,
  initialView = "walk",
}: {
  project?: TourProject;
  rooms: Room[];
  initialRoomId?: number;
  mode?: TourMode;
  versionId?: string;
  initialCompare?: boolean;
  initialNight?: boolean;
  initialShowHint?: boolean;
  returnHref?: string;
  projectTitle?: string;
  projectFloor?: string;
  publicShare?: PublicShareContext;
  initialView?: "walk" | "dollhouse" | "cinema" | "pano";
}) {
  const first = useMemo(
    () =>
      (initialRoomId ? rooms.find((r) => r.id === initialRoomId) : undefined) ??
      rooms.find((r) => r.unit === 10 && r.label === "Salon") ??
      rooms[0],
    [initialRoomId, rooms],
  );

  const [activeMode, setActiveMode] = useState<TourMode>(mode);
  const [compareOriginal, setCompareOriginal] = useState(initialCompare);
  const [versionMeta, setVersionMeta] = useState<VersionSnapshot | null>(null);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreErr, setRestoreErr] = useState<string | null>(null);
  const [editorModalOpen, setEditorModalOpen] = useState(false);

  const [room, setRoom] = useState(first);
  const [unit, setUnit] = useState(first.unit);
  const [panel, setPanel] = useState<Panel>(null);
  const [image, setImage] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [night, setNight] = useState(false);
  const [app, setApp] = useState<Tour | null>(null);

  // Unified House Flipper FPS workspace state
  const cabinetBridgeRef = useRef<CabinetBridge | null>(null);
  const [slot, setSlot] = useState<WorkspaceSlot>("move");
  const [metrajOpen, setMetrajOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [dollhouseOpen, setDollhouseOpen] = useState(
    initialView === "dollhouse",
  );
  const [cinemaOpen, setCinemaOpen] = useState(initialView === "cinema");
  const [panoOpen, setPanoOpen] = useState(initialView === "pano");
  const [renderLook, setRenderLook] = useState<RenderLookPreset>("render");
  const renderLookRef = useRef<RenderLookPreset>(renderLook);
  const [renderQuality, setRenderQuality] = useState<RenderQualitySetting>("auto");
  const renderQualityRef = useRef<RenderQualitySetting>("auto");
  const [resolvedQuality, setResolvedQuality] = useState<ResolvedQualityProfile | null>(null);
  const archvizRef = useRef<ArchvizRealismHandle | null>(null);
  const [cinemaScope, setCinemaScope] = useState<DollhouseScope>("unit");
  const [cinemaUnit, setCinemaUnit] = useState<number>(first.unit);
  const cinemaPoseRef = useRef<CinemaPoseSample | null>(null);
  const panoPoseRef = useRef<PanoCameraPose | null>(null);
  const baseFovRef = useRef<number | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [catalogToggleSeq, setCatalogToggleSeq] = useState(0);
  const [laserCycleSeq, setLaserCycleSeq] = useState(0);
  const [levelToggleSeq, setLevelToggleSeq] = useState(0);
  const [levelStep, setLevelStep] = useState<{
    seq: number;
    deltaCm: number;
  } | null>(null);
  const [laserHud, setLaserHud] = useState<LaserFpsHudState>({
    subTool: "measure",
    liveDistanceText: null,
    feedback: "",
    levelMode: "off",
    levelKotCm: 110,
    levelColor: "green",
    hasAnchor: false,
    noteComposing: false,
    unitItemCount: 0,
  });
  const [cabinetHud, setCabinetHud] = useState<CabinetFpsHudState>({
    armedLabel: null,
    moving: false,
    selectedLabel: null,
    count: 0,
  });

  const account = useBelgeAccountOptional()!;
  const [grid, setGrid] = useState<Uint8Array>();
  const [locked, setLocked] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    tour = useRef<Tour | null>(null),
    stick = useRef<HTMLSpanElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<Panel>(null);
  const initialNightApplied = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    const pose = (_p: Pose) => {
      void _p;
    };
    const error = () => {
      if (!abort.signal.aborted) {
        setBusy(false);
        setFailed(true);
      }
    };
    const view = canvas.current!;
    const opts = { signal: abort.signal };
    document.addEventListener(
      "pointerlockchange",
      () => {
        const active = document.pointerLockElement === view;
        setLocked(active);
      },
      opts,
    );
    view.addEventListener("webglcontextlost", error, { signal: abort.signal });
    import("./tour")
      .then(async ({ createTour }) => {
        if (abort.signal.aborted) return;
        const instance = await createTour(
          view,
          rooms,
          first,
          abort.signal,
          (r) => {
            setRoom(r);
            setUnit(r.unit);
          },
          pose,
          setGrid,
          setBusy,
          error,
        );
        if (abort.signal.aborted) return;
        tour.current = instance;
        if (
          first.unit === 0 ||
          first.label === "WC" ||
          first.label === "Kiler" ||
          first.area < 7
        ) {
          await instance.go(first);
          if (abort.signal.aborted) return;
        }
        if (initialNight && !initialNightApplied.current) {
          initialNightApplied.current = true;
          setNight(instance.toggle());
        }
        setApp(instance);
        instance.pause(!!panelRef.current);
        pose(first);
      })
      .catch(error);
    return () => {
      abort.abort();
      tour.current = null;
    };
  }, [first, rooms, initialNight]);

  // Mount ultra-realistic procedural sofas over the low-poly sofa meshes
  useEffect(() => {
    if (!app) return;
    let cancelled = false;
    let handle: SofaEnhancerHandle | null = null;
    void import("./sofas").then(({ createSofaEnhancer }) => {
      if (cancelled) return;
      handle = createSofaEnhancer(app);
      archvizRef.current?.scan();
    });
    return () => {
      cancelled = true;
      handle?.dispose();
    };
  }, [app]);

  // Mount high-poly sculpted hero furniture & decor (dining/kitchen chairs, Calacatta marble tables, lamps, poufs, art books, vases)
  useEffect(() => {
    if (!app) return;
    let cancelled = false;
    let handle: HeroFurnitureEnhancerHandle | null = null;
    void import("./hero-furniture").then(({ createHeroFurnitureEnhancer }) => {
      if (cancelled) return;
      handle = createHeroFurnitureEnhancer(app, {
        onEnhanced: () => {
          archvizRef.current?.scan();
        },
      });
    });
    return () => {
      cancelled = true;
      handle?.dispose();
    };
  }, [app]);

  // Mount sculpted major architectural furniture (beds, curtains, dining/study/vanity tables, appliances, TV walls, vanities, nightstands, wardrobes & kitchen trim)
  useEffect(() => {
    if (!app) return;
    let cancelled = false;
    let handle: MajorFurnitureEnhancerHandle | null = null;
    void import("./major-furniture").then(({ createMajorFurnitureEnhancer }) => {
      if (cancelled) return;
      handle = createMajorFurnitureEnhancer(app, {
        onEnhanced: () => {
          archvizRef.current?.scan();
        },
      });
    });
    return () => {
      cancelled = true;
      handle?.dispose();
    };
  }, [app]);

  // Hydrate persisted render quality preference on client mount (avoids SSR mismatch)
  useEffect(() => {
    const saved = readSahneSettings().renderQuality;
    renderQualityRef.current = saved;
    setRenderQuality(saved);
    archvizRef.current?.setQuality(saved);
  }, []);

  // Mount photorealistic ArchViz PBR shader + grounded furniture contact shadows + adaptive HDR post pipeline
  useEffect(() => {
    if (!app) return;
    let cancelled = false;
    let handle: ArchvizRealismHandle | null = null;
    void import("./archviz-realism").then(({ createArchvizRealismEnhancer }) => {
      if (cancelled) return;
      handle = createArchvizRealismEnhancer(app, renderLookRef.current, {
        initialQuality: renderQualityRef.current,
        onQualityResolved: (profile) => {
          if (!cancelled) setResolvedQuality(profile);
        },
      });
      archvizRef.current = handle;
      setResolvedQuality(handle.getResolvedQuality());
    });
    return () => {
      cancelled = true;
      if (archvizRef.current === handle) {
        archvizRef.current = null;
      }
      handle?.dispose();
    };
  }, [app]);

  // Live-sync RenderLookPreset (Mimari Render / Gün Işığı / Altın Saat / Orijinal) directly on the GPU
  useEffect(() => {
    renderLookRef.current = renderLook;
    archvizRef.current?.setPreset(renderLook);
  }, [renderLook]);

  // Live-sync RenderQualitySetting (Otomatik / Dengeli / Yüksek / Ultra) directly on the GPU
  useEffect(() => {
    renderQualityRef.current = renderQuality;
    archvizRef.current?.setQuality(renderQuality);
  }, [renderQuality]);

  const handleCycleRenderQuality = useCallback(() => {
    setRenderQuality((prev) => {
      const next = nextRenderQualitySetting(prev);
      const current = readSahneSettings();
      writeSahneSettings({ ...current, renderQuality: next });
      return next;
    });
    playFpsSound("tool");
  }, []);

  // Non-invasive cinematic camera & 3D entrance door auto-open via scene.onBeforeRender (zero edits to protected tour.ts)
  useEffect(() => {
    if (!app) return;
    const { camera: tourCamera, scene } = app.projection();
    const prevOnBeforeRender = scene.onBeforeRender;

    // Locate the 6 Selvi entrance door pivots once from scene.children (exact hinge coords from tour.ts)
    const doorPivots = SELVI_ENTRANCE_PORTALS.map((portal) => {
      const hingeX = portal.x - portal.dy * 0.45;
      const hingeY = portal.y + portal.dx * 0.45;
      const pivot = scene.children.find(
        (child) =>
          child.type === "Group" &&
          Math.abs(child.position.x - hingeX) < 0.03 &&
          Math.abs(child.position.y - hingeY) < 0.03 &&
          Math.abs(child.position.z) < 0.03,
      );
      return pivot
        ? {
            pivot,
            x: portal.x,
            y: portal.y,
            angle: Math.atan2(-portal.dx, portal.dy),
          }
        : null;
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const smoothstepRange = (x: number, min: number, max: number) => {
      if (x <= min) return 0;
      if (x >= max) return 1;
      const t = (x - min) / (max - min);
      return t * t * (3 - 2 * t);
    };

    scene.onBeforeRender = function (
      renderer,
      sc,
      cam,
      geometry,
      material,
      group,
    ) {
      if (prevOnBeforeRender) {
        prevOnBeforeRender.call(
          this,
          renderer,
          sc,
          cam,
          geometry,
          material,
          group,
        );
      }
      const pose = cinemaPoseRef.current;
      const panoPose = panoPoseRef.current;
      if (pose && cam === tourCamera) {
        cam.position.set(pose.x, pose.y, pose.z);
        cam.lookAt(
          pose.x + Math.sin(pose.yaw),
          pose.y + Math.cos(pose.yaw),
          pose.z + Math.tan(pose.pitch),
        );
        cam.updateMatrixWorld(true);
        cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

        // Physically swing the 3D apartment entrance door open as the handheld camera walks up to it!
        for (const door of doorPivots) {
          const distance = Math.hypot(door.x - pose.x, door.y - pose.y);
          door.pivot.rotation.z =
            door.angle +
            Math.PI * 0.5 * (1 - smoothstepRange(distance, 0.78, 1.56));
          door.pivot.updateMatrixWorld(true);
        }
      } else if (panoPose && cam === tourCamera) {
        const persp = cam as unknown as {
          fov?: number;
          updateProjectionMatrix?: () => void;
        };
        if (typeof persp.fov === "number" && typeof persp.updateProjectionMatrix === "function") {
          if (baseFovRef.current === null) baseFovRef.current = persp.fov;
          if (Math.abs(persp.fov - panoPose.fovDeg) > 0.05) {
            persp.fov = panoPose.fovDeg;
            persp.updateProjectionMatrix();
          }
        }
        cam.position.set(panoPose.x, panoPose.y, panoPose.z);
        cam.lookAt(
          panoPose.x + Math.sin(panoPose.yaw),
          panoPose.y + Math.cos(panoPose.yaw),
          panoPose.z + Math.tan(panoPose.pitch),
        );
        cam.updateMatrixWorld(true);
        cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      } else if (baseFovRef.current !== null && cam === tourCamera) {
        const persp = cam as unknown as {
          fov?: number;
          updateProjectionMatrix?: () => void;
        };
        if (typeof persp.fov === "number" && typeof persp.updateProjectionMatrix === "function") {
          persp.fov = baseFovRef.current;
          persp.updateProjectionMatrix();
        }
        baseFovRef.current = null;
      }
    };
    return () => {
      scene.onBeforeRender = prevOnBeforeRender;
    };
  }, [app]);

  // Load read-only version snapshot in version mode (ZERO writes)
  useEffect(() => {
    if (activeMode !== "version" || !versionId) return;
    if (account.status === "loading" || !account.user?.id) return;
    let cancelled = false;
    fetch(`/api/sanal-tur/surumler/${encodeURIComponent(versionId)}`, {
      cache: "no-store",
    })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((json: VersionSnapshot) => {
        if (!cancelled) {
          setVersionError(null);
          setVersionMeta(json);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVersionError("Kayıtlı sürüm bulunamadı veya bu hesaba ait değil.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeMode, versionId, account.status, account.user?.id]);

  const effectiveVersionError =
    activeMode === "version" &&
    account.status !== "loading" &&
    !account.user?.id
      ? "Kayıtlı sürümü görmek için hesabınızla giriş yapın."
      : versionError;

  // Apply read-only version layout or original {} on same camera
  useEffect(() => {
    if (!app || activeMode !== "version" || !versionMeta) return;
    app.editor.enable(false);
    app.editor.load(compareOriginal ? {} : versionMeta.layout, () => {});
    app.redraw();
  }, [app, activeMode, versionMeta, compareOriginal]);

  // Persist remembered room (for catalog only, never auto-starts 3D) and touch-room in personal mode
  useEffect(() => {
    if (busy) return;
    if (readSahneSettings().rememberLastRoom) {
      writeRememberedRoom(project.id, room.id);
    }
    if (activeMode === "personal" && account.user?.id) {
      fetch("/api/sanal-tur/surumler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "touch-room",
          projectId: project.id,
          lastRoomId: room.id,
        }),
      }).catch(() => {});
    }
  }, [project.id, room.id, busy, activeMode, account.user?.id]);

  // Unified Desktop FPS Keyboard Shortcut Router (1-5, Tab/I, J, M, L, [/], V, N, H/?)
  useEffect(() => {
    function isTypingTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Escape") {
        if (document.pointerLockElement === canvas.current) {
          document.exitPointerLock();
          return;
        }
        if (shareOpen) {
          event.preventDefault();
          setShareOpen(false);
          return;
        }
        if (metrajOpen) {
          event.preventDefault();
          setMetrajOpen(false);
          return;
        }
        return;
      }

      const overlay: WorkspaceOverlay =
        dollhouseOpen
          ? "dollhouse"
          : cinemaOpen
            ? "cinema"
            : panoOpen
              ? "pano"
              : panel === "plan"
                ? "plan"
                : panel === "help"
                  ? "help"
                  : panel === "gallery"
                    ? "gallery"
                    : metrajOpen
                      ? "metraj"
                      : catalogOpen
                        ? "catalog"
                        : "none";

      const allowTabCloseCatalog =
        overlay === "catalog" && event.code === "Tab";
      const blocked =
        busy ||
        failed ||
        shareOpen ||
        account.dialogOpen ||
        restoreOpen ||
        editorModalOpen ||
        laserHud.noteComposing ||
        (!allowTabCloseCatalog && isTypingTarget(event.target));

      const action = resolveWorkspaceShortcut({
        code: event.code,
        key: event.key,
        repeat: event.repeat,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        activeSlot: slot,
        levelActive: laserHud.levelMode !== "off",
        blocked,
        overlay,
      });

      if (!action) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      switch (action.type) {
        case "slot": {
          setMetrajOpen(false);
          if (action.slot === "cabinet") {
            const isLocked = document.pointerLockElement === canvas.current;
            if (isLocked && (slot === "cabinet" || !cabinetHud.armedLabel)) {
              document.exitPointerLock();
            }
          }
          setSlot(action.slot);
          playFpsSound("tool");
          break;
        }
        case "toggle-catalog": {
          if (activeMode !== "version") {
            setMetrajOpen(false);
            setCatalogToggleSeq((n) => n + 1);
          }
          break;
        }
        case "toggle-metraj": {
          const next = !metrajOpen;
          if (next && document.pointerLockElement) {
            document.exitPointerLock();
          }
          setMetrajOpen(next);
          playFpsSound("tool");
          break;
        }
        case "toggle-plan": {
          if (panel === "plan") {
            setPanel(null);
          } else {
            if (document.pointerLockElement) document.exitPointerLock();
            setUnit(room.unit);
            setPanel("plan");
          }
          break;
        }
        case "toggle-help": {
          if (panel === "help") {
            setPanel(null);
          } else {
            if (document.pointerLockElement) document.exitPointerLock();
            setPanel("help");
          }
          break;
        }
        case "toggle-level": {
          setLevelToggleSeq((n) => n + 1);
          playFpsSound("tool");
          break;
        }
        case "step-level": {
          setLevelStep((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            deltaCm: action.deltaCm,
          }));
          break;
        }
        case "cycle-laser-subtool": {
          setLaserCycleSeq((n) => n + 1);
          playFpsSound("tool");
          break;
        }
        case "toggle-night": {
          setNight(tour.current?.toggle() ?? false);
          break;
        }
        case "toggle-compare": {
          if (activeMode === "original") {
            setCompareOriginal(false);
            setActiveMode("personal");
            playFpsSound("tool");
          } else if (activeMode === "personal" || activeMode === "version") {
            if (tour.current?.editor.carrying) tour.current.editor.clear();
            setCompareOriginal((prev) => !prev);
            playFpsSound("tool");
          }
          break;
        }
        case "toggle-dollhouse": {
          if (dollhouseOpen) {
            setDollhouseOpen(false);
          } else {
            if (document.pointerLockElement) document.exitPointerLock();
            if (tour.current?.editor.carrying) tour.current.editor.clear();
            cinemaPoseRef.current = null;
            panoPoseRef.current = null;
            setCinemaOpen(false);
            setPanoOpen(false);
            setPanel(null);
            setMetrajOpen(false);
            setShareOpen(false);
            setDollhouseOpen(true);
          }
          break;
        }
        case "toggle-cinema": {
          if (cinemaOpen) {
            cinemaPoseRef.current = null;
            setCinemaOpen(false);
            tour.current?.redraw();
          } else {
            if (document.pointerLockElement) document.exitPointerLock();
            if (tour.current?.editor.carrying) tour.current.editor.clear();
            panoPoseRef.current = null;
            setPanoOpen(false);
            setDollhouseOpen(false);
            setPanel(null);
            setMetrajOpen(false);
            setShareOpen(false);
            setCinemaScope("unit");
            setCinemaUnit(room.unit);
            setCinemaOpen(true);
          }
          break;
        }
        case "toggle-pano": {
          if (panoOpen) {
            panoPoseRef.current = null;
            setPanoOpen(false);
            tour.current?.redraw();
          } else {
            if (document.pointerLockElement) document.exitPointerLock();
            if (tour.current?.editor.carrying) tour.current.editor.clear();
            cinemaPoseRef.current = null;
            setCinemaOpen(false);
            setDollhouseOpen(false);
            setPanel(null);
            setMetrajOpen(false);
            setShareOpen(false);
            setPanoOpen(true);
          }
          break;
        }
        case "cycle-render-look": {
          setRenderLook((prev) => nextRenderLookPreset(prev));
          playFpsSound("tool");
          break;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    panel,
    metrajOpen,
    shareOpen,
    dollhouseOpen,
    cinemaOpen,
    panoOpen,
    catalogOpen,
    busy,
    failed,
    account.dialogOpen,
    restoreOpen,
    editorModalOpen,
    laserHud.noteComposing,
    laserHud.levelMode,
    cabinetHud.armedLabel,
    slot,
    room.unit,
    activeMode,
  ]);

  useEffect(() => {
    panelRef.current = panel;
    app?.pause(
      !!panel ||
        dollhouseOpen ||
        shareOpen ||
        account.dialogOpen ||
        restoreOpen ||
        editorModalOpen ||
        metrajOpen,
    );
    const modal = dialog.current!;
    if (panel) {
      if (!modal.open) modal.showModal();
    } else modal.close();
  }, [
    panel,
    app,
    dollhouseOpen,
    shareOpen,
    account.dialogOpen,
    restoreOpen,
    editorModalOpen,
    metrajOpen,
  ]);

  const appRedraw = useCallback(() => {
    tour.current?.redraw();
  }, []);

  async function handleConfirmVersionRestore() {
    if (!versionMeta || !account.user?.id) return;
    setRestoreBusy(true);
    setRestoreErr(null);
    try {
      const curRes = await fetch(
        `/api/sanal-tur?projectId=${encodeURIComponent(project.id)}`,
        { cache: "no-store" },
      );
      if (!curRes.ok) throw new Error("Güncel sürüm bilgisi alınamadı.");
      const curJson = (await curRes.json()) as { version: number };
      const res = await fetch("/api/sanal-tur/surumler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          projectId: project.id,
          source: "version",
          versionId: versionMeta.id,
          expectedVersion: curJson.version,
          lastRoomId: room.id,
        }),
      });
      if (res.status === 409) {
        setRestoreErr(
          "Güncel düzeniniz başka bir yerde değişmiş. Lütfen tekrar deneyin.",
        );
        return;
      }
      if (!res.ok) throw new Error("Geri yükleme tamamlanamadı.");
      try {
        window.localStorage.removeItem(
          tourStorageKey(project.slug, "account", account.user.id),
        );
      } catch {
        // ignore
      }
      setRestoreOpen(false);
      setCompareOriginal(false);
      setActiveMode("personal");
    } catch (e) {
      setRestoreErr(
        e instanceof Error ? e.message : "Sürümden devam edilemedi.",
      );
    } finally {
      setRestoreBusy(false);
    }
  }

  function choose(next: Room) {
    setPanel(null);
    void tour.current?.go(next);
  }
  const pad = useRef<HTMLButtonElement>(null);
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);
  function releaseStick() {
    origin.current = null;
    tour.current?.stick(0, 0);
    if (stick.current) stick.current.style.transform = "none";
    if (pad.current) {
      pad.current.style.transform = "none";
      delete pad.current.dataset.active;
    }
  }
  useEffect(() => {
    window.addEventListener("blur", releaseStick);
    window.addEventListener("resize", releaseStick);
    return () => {
      window.removeEventListener("blur", releaseStick);
      window.removeEventListener("resize", releaseStick);
    };
  }, []);
  useEffect(() => {
    if (
      panel ||
      busy ||
      metrajOpen ||
      shareOpen ||
      catalogOpen ||
      dollhouseOpen ||
      cinemaOpen ||
      panoOpen
    )
      releaseStick();
  }, [panel, busy, metrajOpen, shareOpen, catalogOpen, dollhouseOpen, cinemaOpen, panoOpen]);
  function startStick(e: PointerEvent<HTMLDivElement>) {
    if (origin.current || !pad.current || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = pad.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2,
      cy = rect.top + rect.height / 2;
    const fixed = Math.hypot(e.clientX - cx, e.clientY - cy) <= rect.width / 2;
    const x = fixed ? cx : e.clientX,
      y = fixed ? cy : e.clientY;
    origin.current = { id: e.pointerId, x, y };
    pad.current.style.transform =
      "translate(" + (x - cx) + "px," + (y - cy) + "px)";
    pad.current.dataset.active = "true";
    moveStick(e);
  }
  function moveStick(e: PointerEvent<HTMLDivElement>) {
    const start = origin.current;
    if (!start || start.id !== e.pointerId || !stick.current) return;
    let dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (Math.abs(dx) < Math.abs(dy) * 0.31) dx = 0;
    if (Math.abs(dy) < Math.abs(dx) * 0.31) dy = 0;
    const length = Math.hypot(dx, dy);
    const power = Math.min(1, Math.max(0, (length - 5) / 34));
    const x = (dx * power) / (length || 1),
      y = (dy * power) / (length || 1);
    stick.current.style.transform =
      "translate(" + x * 34 + "px," + y * 34 + "px)";
    tour.current?.stick(x, -y);
  }
  function endStick(e: PointerEvent<HTMLDivElement>) {
    if (origin.current?.id === e.pointerId) releaseStick();
  }
  const showPlan = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    setUnit(room.unit);
    setPanel("plan");
  };
  const gallerySlides = project.gallery;
  const activeSlide = gallerySlides[image] ?? gallerySlides[0];
  const photo = (d: number) =>
    setImage(
      (i) =>
        (i + d + Math.max(1, gallerySlides.length)) %
        Math.max(1, gallerySlides.length),
    );

  const handleSelectSlot = useCallback((next: WorkspaceSlot) => {
    setMetrajOpen(false);
    setSlot(next);
  }, []);

  const handleToggleMetraj = useCallback(() => {
    setMetrajOpen((prev) => {
      const next = !prev;
      if (next && document.pointerLockElement) document.exitPointerLock();
      return next;
    });
  }, []);

  const openDollhouse = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    if (tour.current?.editor.carrying) tour.current.editor.clear();
    cinemaPoseRef.current = null;
    panoPoseRef.current = null;
    setCinemaOpen(false);
    setPanoOpen(false);
    setPanel(null);
    setMetrajOpen(false);
    setShareOpen(false);
    setDollhouseOpen(true);
  }, []);

  const openCinema = useCallback(
    (scope: DollhouseScope = "unit", startUnit: number = room.unit) => {
      if (document.pointerLockElement) document.exitPointerLock();
      if (tour.current?.editor.carrying) tour.current.editor.clear();
      panoPoseRef.current = null;
      setPanoOpen(false);
      setDollhouseOpen(false);
      setPanel(null);
      setMetrajOpen(false);
      setShareOpen(false);
      setCinemaScope(scope);
      setCinemaUnit(startUnit);
      setCinemaOpen(true);
    },
    [room.unit],
  );

  const openPanoWalk = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    if (tour.current?.editor.carrying) tour.current.editor.clear();
    cinemaPoseRef.current = null;
    setCinemaOpen(false);
    setDollhouseOpen(false);
    setPanel(null);
    setMetrajOpen(false);
    setShareOpen(false);
    setPanoOpen(true);
  }, []);

  const walkthroughNavGrid = useMemo<WalkNavGrid | null>(
    () => (grid ? { data: grid, width: 1190, height: 590, scale: 25 } : null),
    [grid],
  );

  const panoNavGrid = useMemo<NavGridLike | null>(
    () => (grid ? { grid, width: 1190, height: 590, scale: 25 } : null),
    [grid],
  );

  const handlePanoSelectRoom = useCallback(
    (nextRoom: Room) => {
      setRoom(nextRoom);
      setUnit(nextRoom.unit);
      if (nextRoom.unit === room.unit) {
        tour.current?.redraw();
        return;
      }
      void tour.current?.go(nextRoom);
    },
    [room.unit],
  );

  const handlePanoApplyCamera = useCallback((pose: PanoCameraPose | null) => {
    panoPoseRef.current = pose;
    tour.current?.redraw();
  }, []);

  const handlePanoClose = useCallback((finalRoom: Room) => {
    panoPoseRef.current = null;
    setPanoOpen(false);
    void tour.current?.go(finalRoom);
  }, []);

  const handleCinemaGoToStop = useCallback(
    (stop: CinemaStop, meta?: { isWalkthrough?: boolean }) => {
      if (meta?.isWalkthrough && stop.room.unit === room.unit) {
        setRoom(stop.room);
        setUnit(stop.room.unit);
        tour.current?.redraw();
        return;
      }
      void tour.current?.go(stop.room);
    },
    [room.unit],
  );

  const handleCinemaApplyPose = useCallback((pose: CinemaPoseSample | null) => {
    cinemaPoseRef.current = pose;
    tour.current?.redraw();
  }, []);

  const handleCinemaClose = useCallback((finalRoom: Room | null) => {
    cinemaPoseRef.current = null;
    setCinemaOpen(false);
    if (finalRoom) {
      void tour.current?.go(finalRoom);
    } else {
      tour.current?.redraw();
    }
  }, []);

  const overlayOpen =
    !!panel ||
    dollhouseOpen ||
    cinemaOpen ||
    panoOpen ||
    metrajOpen ||
    shareOpen ||
    account.dialogOpen ||
    restoreOpen ||
    editorModalOpen;

  const activeRenderLook = RENDER_LOOK_PRESETS[renderLook];

  return (
    <div
      className={styles.studio}
      data-ready={!busy && !failed}
      data-locked={locked}
      data-slot={slot}
      data-laser={slot === "laser"}
      data-cabinet={slot === "cabinet"}
      data-metraj={metrajOpen}
      data-dollhouse={dollhouseOpen}
      data-cinema={cinemaOpen}
      data-pano={panoOpen}
      data-render-look={renderLook}
      data-mobile-sheet={mobileSheetOpen}
      data-overlay={overlayOpen || catalogOpen}
    >
      <canvas
        className={styles.view}
        ref={canvas}
        aria-label="Üç boyutlu daire turu"
        tabIndex={0}
      />
      {!panoOpen && !dollhouseOpen && activeRenderLook.vignetteOpacity > 0 && (
        <div
          className={styles.renderLookVeil}
          style={{ background: activeRenderLook.toneOverlay }}
          aria-hidden="true"
        />
      )}
      {(busy || failed) && (
        <div className={styles.cover}>
          <Image src={project.coverImage} alt="" fill unoptimized priority />
          <div role="status">
            {failed ? (
              <>
                <strong>3B görünüm açılamadı</strong>
                <p>WebGL 2 destekli bir tarayıcıda yeniden deneyin.</p>
                <button onClick={() => location.reload()}>
                  Yeniden dene
                </button>{" "}
                <button onClick={() => setPanel("gallery")}>
                  Renderları gör
                </button>
              </>
            ) : (
              <>
                <i />
                Sahne hazırlanıyor
              </>
            )}
          </div>
        </div>
      )}
      {/* Minimal unboxed room whisper when locked in FPS mode */}
      {!busy && !failed && locked && (
        <div className={styles.fpsRoomBadge} aria-hidden="true">
          {unitShortName(room.unit, project.unitLabels)} · {room.label}
          {compareOriginal ? " · Orijinal (B: Düzenime dön)" : ""}
        </div>
      )}

      {/* Streamlined Top Header (ZERO competing mode buttons — all tools live in the unified bottom dock!) */}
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
            onClick={showPlan}
            aria-label="Kat planını aç ve oda değiştir"
            title="Kat planı (M)"
            disabled={busy || failed}
          >
            <span className={styles.roomChipUnit}>
              {unitShortName(room.unit, project.unitLabels)}
            </span>
            <strong>{room.label}</strong>
            <span className={styles.roomChipArea}>{area(room)}</span>
            <ChevronDown size={15} />
          </button>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.actionFeatureBtn} ${styles.actionFeatureHighlight}`}
            aria-label="360° Oda Gezintisi (G)"
            title="360° Oda Gezintisi — kapı geçişli render turu (G)"
            data-testid="tour-pano-btn"
            disabled={busy || failed}
            onClick={openPanoWalk}
          >
            <Compass />
            <span className={styles.actionFeatureLabel}>360° Gez</span>
          </button>
          <button
            type="button"
            className={styles.actionFeatureBtn}
            aria-label="3B Kuşbakışı Maket (O)"
            title="3B Kuşbakışı Maket (O)"
            data-testid="tour-dollhouse-btn"
            disabled={busy || failed}
            onClick={openDollhouse}
          >
            <Box />
            <span className={styles.actionFeatureLabel}>3B Maket</span>
          </button>
          <button
            type="button"
            className={styles.actionFeatureBtn}
            aria-label="Sinematik Otomatik Tur (P)"
            title="Sinematik Otomatik Tur (P)"
            data-testid="tour-cinema-btn"
            disabled={busy || failed}
            onClick={() => openCinema("unit", room.unit)}
          >
            <Play />
            <span className={styles.actionFeatureLabel}>Otomatik Tur</span>
          </button>
          {!publicShare && (
            <Link prefetch={false} href="/sanal-tur?sekme=gorusmelerim">
              Canlı Tur
            </Link>
          )}
          <button
            type="button"
            className={renderLook !== "original" ? styles.actionFeatureActive : undefined}
            aria-label={`Görünüm: ${activeRenderLook.label} (V)`}
            title={`Görünüm: ${activeRenderLook.label} — değiştirmek için tıkla (V)`}
            data-testid="tour-render-look-btn"
            disabled={busy || failed}
            onClick={() => setRenderLook((prev) => nextRenderLookPreset(prev))}
          >
            <Sparkles />
          </button>
          <button
            type="button"
            className={`${styles.actionFeatureBtn} ${renderQuality !== "auto" ? styles.actionFeatureActive : ""}`}
            aria-label={`3B kalite: ${RENDER_QUALITY_META[renderQuality].label}`}
            title={`3B kalite: ${RENDER_QUALITY_META[renderQuality].label}${resolvedQuality ? ` (${RENDER_QUALITY_META[resolvedQuality.tier].label})` : ""} — değiştirmek için tıkla`}
            data-testid="tour-quality-btn"
            disabled={busy || failed}
            onClick={handleCycleRenderQuality}
          >
            <SlidersHorizontal />
            <span className={styles.actionFeatureLabel}>
              {formatRenderQualityBadge(renderQuality, resolvedQuality?.tier ?? "high")}
            </span>
          </button>
          <button
            aria-label={night ? "Gündüz" : "Akşam"}
            title={night ? "Gündüz (N)" : "Akşam (N)"}
            disabled={busy || failed}
            onClick={() => setNight(tour.current?.toggle() ?? false)}
          >
            {night ? <Sun /> : <Moon />}
          </button>
          <button
            type="button"
            aria-label="Paylaş ve QR kod"
            title="Paylaş ve QR Kod"
            data-testid="tour-share-btn"
            onClick={() => {
              if (document.pointerLockElement) document.exitPointerLock();
              setMetrajOpen(false);
              setPanel(null);
              setShareOpen(true);
            }}
          >
            <Share2 />
          </button>
          <button
            aria-label="Render galerisi"
            title="Render galerisi"
            onClick={() => setPanel("gallery")}
          >
            <Images />
          </button>
          <button
            aria-label="Kısayollar ve kontroller"
            title="Kısayollar (H)"
            onClick={() => setPanel("help")}
          >
            <CircleHelp />
          </button>
          <button
            title="Tam ekran"
            aria-label="Tam ekran"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else
                void document.documentElement
                  .requestFullscreen?.()
                  .catch(() => setPanel("help"));
            }}
          >
            <Expand />
          </button>
        </div>
      </header>

      {/* Mode & Same-Camera Comparison Banner */}
      {!busy && !failed && !locked && (
        <>
          {activeMode === "original" && (
            <div className={styles.modeBanner} role="status">
              <strong>
                {publicShare ? "Paylaşılan görünüm" : "Orijinal görünüm"}
              </strong>
              <span>
                {publicShare?.note
                  ? publicShare.note
                  : publicShare
                    ? "Salt okunur · Giriş gerektirmez"
                    : "Salt okunur · Kişisel kaydınız etkilenmez"}
              </span>
            </div>
          )}

          {activeMode === "personal" && compareOriginal && (
            <div className={styles.modeBanner} role="status">
              <strong>Karşılaştırma</strong>
              <button
                type="button"
                className={`${styles.modeBtn} ${styles.modeBtnActive}`}
                onClick={() => setCompareOriginal(true)}
              >
                Orijinal
              </button>
              <button
                type="button"
                className={styles.modeBtn}
                onClick={() => setCompareOriginal(false)}
              >
                Güncel düzenim
              </button>
            </div>
          )}

          {activeMode === "version" && (
            <div className={styles.modeBanner} role="status">
              {effectiveVersionError ? (
                <>
                  <span>{effectiveVersionError}</span>
                  {!account.user?.id && (
                    <button
                      type="button"
                      className={`${styles.modeBtn} ${styles.modeBtnActive}`}
                      onClick={() => account.openDialog()}
                    >
                      Giriş yap
                    </button>
                  )}
                </>
              ) : versionMeta ? (
                <>
                  <strong>{versionMeta.name}</strong>
                  <button
                    type="button"
                    className={`${styles.modeBtn} ${compareOriginal ? styles.modeBtnActive : ""}`}
                    onClick={() => setCompareOriginal(true)}
                  >
                    Orijinal
                  </button>
                  <button
                    type="button"
                    className={`${styles.modeBtn} ${!compareOriginal ? styles.modeBtnActive : ""}`}
                    onClick={() => setCompareOriginal(false)}
                  >
                    Seçilen sürüm
                  </button>
                  <button
                    type="button"
                    className={styles.modeBtn}
                    onClick={() => {
                      setRestoreErr(null);
                      setRestoreOpen(true);
                    }}
                  >
                    Bu sürümden devam et
                  </button>
                </>
              ) : (
                <span>Sürüm yükleniyor…</span>
              )}
            </div>
          )}
        </>
      )}

      {restoreOpen && versionMeta && (
        <div
          className={styles.versionModalBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget && !restoreBusy) {
              setRestoreOpen(false);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="restore-version-title"
            className={styles.versionModal}
          >
            <h3 id="restore-version-title">
              “{versionMeta.name}” sürümünden devam edilsin mi?
            </h3>
            <p>
              Bu sürüm güncel kişisel düzeniniz olacak. Mevcut düzeniniz
              otomatik olarak kurtarma kopyası şeklinde saklanacaktır.
            </p>
            {restoreErr && <p style={{ color: "#fca5a5" }}>{restoreErr}</p>}
            <div className={styles.versionModalActions}>
              <button
                type="button"
                className={styles.versionModalSecondary}
                disabled={restoreBusy}
                onClick={() => setRestoreOpen(false)}
              >
                Vazgeç
              </button>
              <button
                type="button"
                className={styles.versionModalPrimary}
                disabled={restoreBusy}
                onClick={() => void handleConfirmVersionRestore()}
              >
                {restoreBusy ? "Geri yükleniyor…" : "Onayla ve düzenle"}
              </button>
            </div>
          </div>
        </div>
      )}

      {app && !busy && !failed && (
        <EditorBar
          projectId={project.id}
          projectSlug={project.slug}
          app={app}
          canvas={canvas.current}
          unit={room.unit}
          fps={app.captureMouse}
          locked={locked}
          editor={app.editor}
          slot={slot}
          onSelectSlot={handleSelectSlot}
          metrajOpen={metrajOpen}
          onToggleMetraj={handleToggleMetraj}
          overlayOpen={overlayOpen}
          onCatalogOpenChange={setCatalogOpen}
          onMobileSheetChange={setMobileSheetOpen}
          externalToggleCatalogSeq={catalogToggleSeq}
          laserHud={laserHud}
          cabinetHud={cabinetHud}
          cabinetBridgeRef={cabinetBridgeRef}
          onToggleLevelLaser={() => setLevelToggleSeq((n) => n + 1)}
          mode={activeMode}
          currentRoomId={room.id}
          compareOriginal={compareOriginal}
          onToggleCompare={() => setCompareOriginal((v) => !v)}
          onSwitchToPersonal={() => {
            setCompareOriginal(false);
            setActiveMode("personal");
          }}
          onModalChange={setEditorModalOpen}
          appRedraw={appRedraw}
        />
      )}
      {app && canvas.current && (
        <LaserTools
          projectSlug={project.slug}
          app={app}
          canvas={canvas.current}
          room={room}
          rooms={rooms}
          open={slot === "laser"}
          onClose={() => setSlot("move")}
          onOpenPlan={showPlan}
          fpsLocked={locked}
          onRequestFpsLock={app.captureMouse}
          externalCycleSubToolSeq={laserCycleSeq}
          externalLevelToggleSeq={levelToggleSeq}
          externalLevelStep={levelStep}
          onHudStateChange={setLaserHud}
        />
      )}
      {app && canvas.current && (
        <CabinetTools
          projectSlug={project.slug}
          app={app}
          canvas={canvas.current}
          room={room}
          rooms={rooms}
          open={slot === "cabinet"}
          onClose={() => setSlot("move")}
          onOpenPlan={showPlan}
          fpsLocked={locked}
          onRequestFpsLock={app.captureMouse}
          onHudStateChange={setCabinetHud}
          bridgeRef={cabinetBridgeRef}
        />
      )}
      {metrajOpen && grid && (
        <MetrajPanel
          projectSlug={project.slug}
          grid={grid}
          rooms={rooms}
          currentRoom={room}
          onClose={() => setMetrajOpen(false)}
          onGoToRoom={choose}
        />
      )}
      {!failed && !busy && (
        <div
          className={styles.moveZone}
          onPointerDown={startStick}
          onPointerMove={moveStick}
          onPointerUp={endStick}
          onPointerCancel={endStick}
          onLostPointerCapture={endStick}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            ref={pad}
            type="button"
            className={styles.pad}
            aria-label="Yürümek için sürükle"
          >
            <i />
            <i />
            <i />
            <i />
            <span ref={stick} />
          </button>
        </div>
      )}
      <dialog
        ref={dialog}
        aria-label={
          panel === "gallery"
            ? "Render galerisi"
            : panel === "help"
              ? "Kontroller"
              : "Kat planı"
        }
        className={styles.dialog}
        onCancel={() => setPanel(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setPanel(null);
        }}
        onKeyDown={(e) => {
          if (
            panel === "gallery" &&
            ["ArrowLeft", "ArrowRight"].includes(e.key)
          )
            photo(e.key === "ArrowRight" ? 1 : -1);
        }}
      >
        <section
          className={
            panel === "gallery"
              ? styles.gallery
              : panel === "plan"
                ? styles.plan
                : styles.help
          }
        >
          <button
            className={styles.close}
            onClick={() => setPanel(null)}
            aria-label="Kapat"
          >
            <X />
          </button>
          {panel === "plan" && grid && (
            <>
              <small>MUSTAFA SELVİ &nbsp; / &nbsp; 02</small>
              <h2>Kat planı</h2>
              <p>
                {app?.editor.carrying
                  ? "Aynı dairede oda seçerek eşyayı yanında götür. Başka daireye geçmek taşımayı iptal eder."
                  : "Plandan bir odaya dokunun veya listeden seçim yapın."}
              </p>
              <div className={styles.planGrid}>
                <Floor
                  grid={grid}
                  room={room}
                  rooms={rooms}
                  unit={unit}
                  choose={choose}
                />
                <div>
                  <select
                    aria-label="Daire"
                    value={unit}
                    onChange={(e) => setUnit(+e.target.value)}
                  >
                    {project.units.map((u) => (
                      <option key={u} value={u}>
                        {unitDisplayName(u, project.unitLabels)}
                      </option>
                    ))}
                  </select>
                  <div className={styles.list}>
                    {rooms
                      .filter((r) => r.unit === unit)
                      .map((r) => (
                        <button
                          key={r.id}
                          aria-current={r === room}
                          onClick={() => choose(r)}
                        >
                          {r.label}
                          <span>{area(r)}</span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>
              <p>
                Alanlar modeldeki zemin yüzeylerinden alınmıştır. Turda iç
                kapılar açık kabul edilir.
              </p>
            </>
          )}
          {panel === "help" && (
            <>
              <small>FPS SANAL TUR · KISAYOLLAR</small>
              <h2>Kontroller</h2>
              <p>
                <b>FPS Dolaşma (Masaüstü)</b> Sahneye tıklayıp fareyle 360°
                etrafınıza bakın. W A S D ile yürüyün, Shift ile hızlanın. Esc
                ile imleci serbest bırakın.
              </p>
              <p>
                <b>Araç Çubuğu (1–5)</b> 1 Taşı · 2 Kopyala · 3 Sil · 4 Lazer &amp;
                Ölçüm · 5 Özel Dolap &amp; Cihaz. Tab (veya I) ile 1.168 eşyalık
                kataloğu, J ile Otomatik Metraj özetini, M ile Kat Planını, O
                ile 3B Kuşbakışı Maketi, P ile Sinematik Otomatik Turu açın.
              </p>
              <p>
                <b>Eşya Düzenleme</b> Düzenleme ekranı açmadan eşyaya bakın —
                üzerinde yumuşak ışık yanar. Sol Tık veya E ile elinize alın, Q /
                R ile bakarken ya da taşırken anında 90° döndürün, tekerlekle
                mesafeyi ayarlayın (Shift+Tekerlek döndürür), Sol Tıkla bırakın
                (Shift+Tık çoklu yerleştirir), Sağ Tıkla iptal edin. C kopyalar,
                Del siler, 0 ilk konumuna alır, B önce/sonra karşılaştırır,
                Ctrl+Z geri alır.
              </p>
              <p>
                <b>Lazer &amp; 360° Kot</b> 4 ile ölçüm moduna geçin, V ile
                Ölçüm / İşaret / Duvar Notu / Ok arasında geçiş yapın. L tuşu her
                araçta 360° yatay kot lazerini açar/kapatır; [ ve ] ile yüksekliği
                ±10 cm ayarlayın.
              </p>
              <p>
                <b>Mobil Dokunmatik</b> Sol alttaki çubukla yürüyün, ekranda
                parmağınızı kaydırarak 360° etrafınıza bakın. Herhangi bir eşyaya
                dokunduğunuzda hafif ışık yanar ve altta Taşı, 90°, Kopyala ve
                Sil paneli açılır.
              </p>
            </>
          )}
          {panel === "gallery" && activeSlide && (
            <>
              <Image
                src={activeSlide.src}
                alt={activeSlide.title}
                width={1920}
                height={1200}
                unoptimized
              />
              <div>
                <button
                  aria-label="Önceki render"
                  onClick={() => photo(-1)}
                >
                  <ArrowLeft />
                </button>
                <div>
                  <small>
                    THREE.JS &nbsp; / &nbsp; {image + 1} – {gallerySlides.length}
                  </small>
                  <h2>{activeSlide.title}</h2>
                </div>
                <button
                  aria-label="Sonraki render"
                  onClick={() => photo(1)}
                >
                  <ArrowLeft style={{ transform: "rotate(180deg)" }} />
                </button>
              </div>
            </>
          )}
        </section>
      </dialog>
      {shareOpen && (
        <TourShareModal
          project={project}
          currentRoom={room}
          initialScope={publicShare?.scope ?? "room"}
          initialLighting={night ? "night" : "day"}
          lockedPublicShare={publicShare}
          onClose={() => setShareOpen(false)}
        />
      )}
      {dollhouseOpen && !busy && !failed && (
        <DollhouseOverlay
          project={project}
          currentRoom={room}
          night={night}
          onToggleNight={() => setNight(tour.current?.toggle() ?? false)}
          onEnterRoom={(nextRoom) => {
            setDollhouseOpen(false);
            void tour.current?.go(nextRoom);
          }}
          onStartCinema={(scope, targetUnit) => openCinema(scope, targetUnit)}
          onClose={() => setDollhouseOpen(false)}
        />
      )}
      {cinemaOpen && !busy && !failed && (
        <CinemaOverlay
          project={project}
          initialUnit={cinemaUnit}
          initialScope={cinemaScope}
          navGrid={walkthroughNavGrid}
          entrancePortals={SELVI_ENTRANCE_PORTALS}
          night={night}
          onToggleNight={() => {
            setNight(tour.current?.toggle() ?? false);
            tour.current?.redraw();
          }}
          onGoToStop={handleCinemaGoToStop}
          onApplyPose={handleCinemaApplyPose}
          onOpenDollhouse={openDollhouse}
          onClose={handleCinemaClose}
        />
      )}
      {panoOpen && !busy && !failed && (
        <PanoWalkOverlay
          project={project}
          currentRoom={room}
          navGrid={panoNavGrid}
          renderLook={renderLook}
          onChangeRenderLook={setRenderLook}
          night={night}
          onToggleNight={() => {
            setNight(tour.current?.toggle() ?? false);
            tour.current?.redraw();
          }}
          onSelectRoom={handlePanoSelectRoom}
          onApplyCamera={handlePanoApplyCamera}
          onOpenFullPlan={() => {
            panoPoseRef.current = null;
            setPanoOpen(false);
            showPlan();
          }}
          onClose={handlePanoClose}
        />
      )}
    </div>
  );
}
