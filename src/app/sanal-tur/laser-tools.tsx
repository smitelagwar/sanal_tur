"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  List,
  Map,
  MapPin,
  Minus,
  Move,
  MoveUpRight,
  Navigation,
  Pencil,
  PenTool,
  Plus,
  Radar,
  Ruler,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import type { Room, Tour } from "./tour";
import {
  LaserEngine,
  type LiveLaserPin,
  type SurfacePick,
} from "./laser-engine";
import {
  buildSurfaceShapePoints,
  computeElevation,
  computeMeasurement,
  createEmptyStore,
  formatCm,
  nextItemCode,
  parseSoloStore,
  pushUndoSnapshot,
  relocateSoloItem,
  serializeSoloStore,
  SURFACE_LABELS,
  type LevelLaserColor,
  type LevelLaserMode,
  type SoloLaserItem,
  type SoloLaserStore,
  type Vec3,
  type WallTextScale,
} from "@/lib/sanal-tur/laser-math";
import {
  nextLaserSubTool,
  type LaserSubTool,
} from "@/lib/sanal-tur/fps-workspace";
import {
  tourExportFilename,
  tourStorageKey,
} from "@/lib/sanal-tur/tour-pack";
import styles from "./laser-tools.module.css";
const MIN_SPAN_M = 0.015;
const DEFAULT_PIN_COLOR = "#ef4444";

/** 5 ultra-clear single-purpose tools */
export type SimpleLaserTool = "pin" | "note" | "measure" | "draw" | "level";

export type LaserFpsHudState = {
  subTool: LaserSubTool;
  liveDistanceText: string | null;
  feedback: string;
  levelMode: LevelLaserMode;
  levelKotCm: number;
  levelColor: LevelLaserColor;
  hasAnchor: boolean;
  noteComposing: boolean;
  unitItemCount: number;
};

type SimpleDrawMode = "pen" | "arrow";

const NOTE_INK_COLORS = [
  { hex: "#111827", label: "Koyu" },
  { hex: "#dc2626", label: "Kırmızı" },
  { hex: "#1d4ed8", label: "Mavi" },
];

const DRAW_COLORS = [
  { hex: "#ef4444", label: "Kırmızı" },
  { hex: "#f59e0b", label: "Sarı" },
  { hex: "#38bdf8", label: "Mavi" },
];

const EDIT_COLORS = [
  { hex: "#111827", label: "Koyu" },
  { hex: "#dc2626", label: "Kırmızı" },
  { hex: "#1d4ed8", label: "Mavi" },
  { hex: "#16a34a", label: "Yeşil" },
  { hex: "#d97706", label: "Amber" },
];

const TEXT_SCALE_OPTIONS: Array<{ value: WallTextScale; label: string; title: string }> = [
  { value: "sm", label: "K", title: "Küçük yazı" },
  { value: "md", label: "O", title: "Orta yazı" },
  { value: "lg", label: "B", title: "Büyük yazı" },
];

const SIMPLE_PRESETS_CM = [
  { cm: 30, label: "30 cm", title: "Priz seviyesi (+30 cm)" },
  { cm: 110, label: "110 cm", title: "Tezgah / anahtar seviyesi (+110 cm)" },
  { cm: 210, label: "210 cm", title: "Kapı üstü seviyesi (+210 cm)" },
];

function unitShort(unit: number): string {
  return unit > 0 ? `D${unit}` : "Ortak";
}

function friendlyItemTitle(item: SoloLaserItem): string {
  if (item.kind === "measure") return "Ölçü";
  if (item.kind === "draw") return item.drawShape === "arrow" ? "Ok" : "Çizim";
  if (item.text.trim().length > 0) return "Duvar Notu";
  return "İşaret";
}

type Props = {
  projectSlug?: string;
  app: Tour;
  canvas: HTMLCanvasElement;
  room: Room;
  rooms: Room[];
  open: boolean;
  onClose: () => void;
  onOpenPlan?: () => void;
  fpsLocked?: boolean;
  onRequestFpsLock?: () => void;
  externalCycleSubToolSeq?: number;
  externalLevelToggleSeq?: number;
  externalLevelStep?: { seq: number; deltaCm: number } | null;
  onHudStateChange?: (state: LaserFpsHudState) => void;
};

export function LaserTools({
  projectSlug = "mustafa-selvi",
  app,
  canvas,
  room,
  rooms,
  open,
  onClose,
  onOpenPlan,
  fpsLocked = false,
  onRequestFpsLock,
  externalCycleSubToolSeq = 0,
  externalLevelToggleSeq = 0,
  externalLevelStep = null,
  onHudStateChange,
}: Props) {
  const storageKey = tourStorageKey(projectSlug, "laser");
  const engineRef = useRef<LaserEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const wasLockedBeforeNoteRef = useRef(false);

  const [store, setStore] = useState<SoloLaserStore>(() => {
    if (typeof window === "undefined") return createEmptyStore();
    try {
      return parseSoloStore(window.localStorage.getItem(storageKey));
    } catch {
      return createEmptyStore();
    }
  });

  // Default to instant 2-point laser measurement (perfect for FPS crosshair)
  const [tool, setTool] = useState<SimpleLaserTool>("measure");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerScope, setDrawerScope] = useState<"unit" | "all">("unit");
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDraftText, setSelectedDraftText] = useState<string>("");
  const [movingItemId, setMovingItemId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<SoloLaserItem[][]>([]);

  // Wall Note inline composer (only shown when tool === "note" and user clicked a surface)
  const [pendingNotePick, setPendingNotePick] = useState<SurfacePick | null>(
    null,
  );
  const [noteText, setNoteText] = useState("");
  const [noteColor, setNoteColor] = useState<string>("#111827");

  // 360° Laser Level state
  const [levelMode, setLevelMode] = useState<LevelLaserMode>("off");
  const [levelColor, setLevelColor] = useState<LevelLaserColor>("green");
  const [levelKotCm, setLevelKotCm] = useState<number>(110);
  const [levelOriginXY, setLevelOriginXY] = useState<[number, number] | null>(
    null,
  );
  const [levelYaw, setLevelYaw] = useState<number>(0);

  // Drawing mode: Kalem (freehand) or Ok (2-click arrow)
  const [drawMode, setDrawMode] = useState<SimpleDrawMode>("pen");
  const [drawColor, setDrawColor] = useState<string>("#ef4444");

  // Active 2-point workflows (only when user already clicked 1st point)
  const [measureAnchor, setMeasureAnchor] = useState<SurfacePick | null>(null);
  const [drawAnchor, setDrawAnchor] = useState<SurfacePick | null>(null);
  const [liveDistanceText, setLiveDistanceText] = useState<string | null>(null);

  // Last clicked laser target (for 1-click "Bu noktaya işaret koy" in 360° Laser)
  const [livePin, setLivePin] = useState<LiveLaserPin | null>(null);

  // Quiet status message shown in top bar
  const [feedback, setFeedback] = useState<string>("");

  // Drawer inline text editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>("");

  // Refs for zero-stale event handlers
  const storeRef = useRef(store);
  const undoStackRef = useRef(undoStack);
  const selectedIdRef = useRef(selectedId);
  const movingItemIdRef = useRef(movingItemId);
  const toolRef = useRef(tool);
  const openRef = useRef(open);
  const roomRef = useRef(room);
  const noteColorRef = useRef(noteColor);
  const pendingNotePickRef = useRef(pendingNotePick);
  const drawModeRef = useRef(drawMode);
  const drawColorRef = useRef(drawColor);
  const levelModeRef = useRef(levelMode);
  const measureAnchorRef = useRef(measureAnchor);
  const drawAnchorRef = useRef(drawAnchor);

  const penActiveRef = useRef(false);
  const penPendingHitRef = useRef<string | null>(null);
  const penPointsRef = useRef<Vec3[]>([]);
  const penAnchorRef = useRef<SurfacePick | null>(null);
  const lastPenSampleRef = useRef(0);
  const lastPreviewSampleRef = useRef(0);
  const pointerDownRef = useRef<{ id: number; x: number; y: number } | null>(
    null,
  );

  useEffect(() => {
    storeRef.current = store;
    undoStackRef.current = undoStack;
    selectedIdRef.current = selectedId;
    movingItemIdRef.current = movingItemId;
    toolRef.current = tool;
    openRef.current = open;
    roomRef.current = room;
    noteColorRef.current = noteColor;
    pendingNotePickRef.current = pendingNotePick;
    drawModeRef.current = drawMode;
    drawColorRef.current = drawColor;
    levelModeRef.current = levelMode;
    measureAnchorRef.current = measureAnchor;
    drawAnchorRef.current = drawAnchor;
  }, [
    store,
    undoStack,
    selectedId,
    movingItemId,
    tool,
    open,
    room,
    noteColor,
    pendingNotePick,
    drawMode,
    drawColor,
    levelMode,
    measureAnchor,
    drawAnchor,
  ]);

  // Persist to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, serializeSoloStore(store));
    } catch {
      // Ignore storage quota errors
    }
  }, [storageKey, store]);

  // Mount Three.js LaserEngine once
  useEffect(() => {
    const engine = new LaserEngine(app, canvas);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [app, canvas]);

  // Render persistent 3D items for active apartment unit
  useEffect(() => {
    engineRef.current?.setItems(store.items, room.unit, selectedId);
  }, [store.items, room.unit, selectedId]);

  // Render live laser target marker
  useEffect(() => {
    engineRef.current?.setLiveLaser(open ? livePin : null);
  }, [livePin, open]);

  // Coalesce 360° laser updates via requestAnimationFrame so slider dragging never lags.
  // Stays active across ALL workspace slots once toggled via L!
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (levelMode === "off") {
      engine.setLevelLaser(null);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      const cam = app.cameraState();
      const ox = levelOriginXY ? levelOriginXY[0] : cam.x;
      const oy = levelOriginXY ? levelOriginXY[1] : cam.y;
      const floorZ = engine.sampleFloorZ(ox, oy, 1.0);
      engine.setLevelLaser({
        mode: levelMode,
        color: levelColor,
        origin: [ox, oy, floorZ + levelKotCm / 100],
        yaw: levelYaw,
        floorZ,
        roomId: room.id,
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [app, levelMode, levelColor, levelKotCm, levelOriginXY, levelYaw, room.id]);

  // Refresh scene geometry cache only when opening suite or changing apartment unit
  useEffect(() => {
    if (open) {
      engineRef.current?.invalidateCache();
      return;
    }
    engineRef.current?.setPreview(null);
    const rafId = window.requestAnimationFrame(() => {
      setSelectedId(null);
      setMovingItemId(null);
      setPendingNotePick(null);
      setNoteText("");
      setMeasureAnchor(null);
      setDrawAnchor(null);
      setLiveDistanceText(null);
      setLivePin(null);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, room.unit]);

  // Auto-recenter 360° laser when walking into another room
  const prevRoomIdRef = useRef(room.id);
  useEffect(() => {
    if (prevRoomIdRef.current !== room.id) {
      prevRoomIdRef.current = room.id;
      engineRef.current?.invalidateCache();
      const rafId = window.requestAnimationFrame(() => {
        if (levelModeRef.current !== "off") {
          setLevelOriginXY([room.x, room.y]);
        }
        setPendingNotePick(null);
        setNoteText("");
        setMeasureAnchor(null);
        setDrawAnchor(null);
        setLiveDistanceText(null);
        setLivePin(null);
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [room.id, room.x, room.y]);

  // Focus inline wall-note input immediately when user picks a wall spot
  useEffect(() => {
    if (!pendingNotePick) return;
    window.setTimeout(() => noteInputRef.current?.focus(), 20);
  }, [pendingNotePick]);

  // Update preview dot color if ink color changes while composing a wall note
  useEffect(() => {
    if (!pendingNotePick) return;
    engineRef.current?.setPreview({
      pick: pendingNotePick,
      color: noteColor,
      showDropLine: false,
    });
  }, [pendingNotePick, noteColor]);

  const currentCameraPose = useCallback(() => {
    const c = app.cameraState();
    return {
      x: c.x,
      y: c.y,
      z: c.z,
      yaw: c.yaw,
      pitch: c.pitch,
      roomId: c.roomId,
      unit: c.unit,
    };
  }, [app]);

  const commitItems = useCallback(
    (updater: (prev: SoloLaserItem[]) => SoloLaserItem[]) => {
      const prev = storeRef.current;
      const nextItems = updater(prev.items);
      const nextStack = pushUndoSnapshot(undoStackRef.current, prev.items, 30);
      undoStackRef.current = nextStack;
      setUndoStack(nextStack);
      const nextStore: SoloLaserStore = { ...prev, items: nextItems };
      storeRef.current = nextStore;
      setStore(nextStore);
      return nextItems;
    },
    [],
  );

  const addItem = useCallback(
    (builder: (prev: SoloLaserItem[]) => SoloLaserItem): SoloLaserItem => {
      const prev = storeRef.current;
      const created = builder(prev.items);
      const nextStack = pushUndoSnapshot(undoStackRef.current, prev.items, 30);
      undoStackRef.current = nextStack;
      setUndoStack(nextStack);
      const next: SoloLaserStore = { ...prev, items: [created, ...prev.items] };
      storeRef.current = next;
      setStore(next);
      // Keep rapid placement frictionless — do not auto-open selection bar on brand-new placement
      setSelectedId(null);
      setMovingItemId(null);
      return created;
    },
    [],
  );

  const selectWallItem = useCallback((id: string | null) => {
    setSelectedId(id);
    setMovingItemId(null);
    if (!id) {
      setSelectedDraftText("");
      return;
    }
    const found = storeRef.current.items.find((it) => it.id === id);
    setSelectedDraftText(found?.text ?? "");
    if (found) {
      setPendingNotePick(null);
      setNoteText("");
      setMeasureAnchor(null);
      setDrawAnchor(null);
      setLiveDistanceText(null);
      engineRef.current?.setPreview(null);
      setFeedback(
        `${friendlyItemTitle(found)} seçildi · ${found.objectLabel ?? SURFACE_LABELS[found.surface]} · +${Math.round(found.elevationCm)} cm`,
      );
    }
  }, []);

  const unitItems = useMemo(
    () => store.items.filter((i) => i.unit === room.unit),
    [store.items, room.unit],
  );

  const selectedItem = useMemo(
    () =>
      selectedId
        ? store.items.find((it) => it.id === selectedId && it.unit === room.unit) ?? null
        : null,
    [store.items, selectedId, room.unit],
  );

  const removeItem = useCallback(
    (id: string) => {
      commitItems((prev) => prev.filter((it) => it.id !== id));
      setSelectedId((sel) => (sel === id ? null : sel));
      setMovingItemId((mv) => (mv === id ? null : mv));
      setFeedback("Silindi.");
    },
    [commitItems],
  );

  const undoLastItem = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const restored = stack[stack.length - 1];
    const nextStack = stack.slice(0, -1);
    undoStackRef.current = nextStack;
    setUndoStack(nextStack);
    const nextStore: SoloLaserStore = {
      schema: "selvi-laser-v1",
      items: restored,
    };
    storeRef.current = nextStore;
    setStore(nextStore);
    setMovingItemId(null);
    setSelectedId((sel) => {
      if (!sel) return null;
      const still = restored.find((it) => it.id === sel);
      if (still) {
        setSelectedDraftText(still.text);
        return sel;
      }
      setSelectedDraftText("");
      return null;
    });
    setFeedback("Son işlem geri alındı.");
  }, []);

  const selectTool = useCallback(
    (next: SimpleLaserTool) => {
      setTool(next);
      setSelectedId(null);
      setMovingItemId(null);
      setPendingNotePick(null);
      setNoteText("");
      setMeasureAnchor(null);
      setDrawAnchor(null);
      setLiveDistanceText(null);
      setFeedback("");
      engineRef.current?.setPreview(null);
      if (next === "level" && levelModeRef.current === "off") {
        const cam = app.cameraState();
        setLevelOriginXY([cam.x, cam.y]);
        setLevelYaw(cam.yaw);
        setLevelMode("horizontal");
      }
    },
    [app],
  );

  const setLaserHeightCm = useCallback(
    (cm: number) => {
      const clamped = Math.max(0, Math.min(275, Math.round(cm)));
      setLevelKotCm(clamped);
      if (levelModeRef.current === "off") {
        const cam = app.cameraState();
        setLevelOriginXY([cam.x, cam.y]);
        setLevelYaw(cam.yaw);
        setLevelMode("horizontal");
      }
    },
    [app],
  );

  const pinFromLiveLaser = useCallback(() => {
    if (!livePin) return;
    addItem((prev) => ({
      id: crypto.randomUUID(),
      code: nextItemCode(prev, "laser-pin"),
      kind: "laser-pin",
      status: "open",
      category: "defect",
      roomId: livePin.roomId,
      unit: livePin.unit,
      roomLabel: rooms[livePin.roomId - 1]?.label ?? roomRef.current.label,
      surface: livePin.surface,
      world: livePin.world,
      normal: livePin.normal,
      floorZ: livePin.floorZ,
      elevationCm: livePin.elevationCm,
      objectId: livePin.objectId,
      objectLabel: livePin.objectLabel,
      text: "",
      color: DEFAULT_PIN_COLOR,
      createdAt: new Date().toISOString(),
      cameraPose: currentCameraPose(),
    }));
    setLivePin(null);
    setFeedback(`İşaret koyuldu · +${formatCm(livePin.elevationCm)} cm`);
  }, [livePin, addItem, rooms, currentCameraPose]);

  // External global shortcut: V cycles laser sub-tool cleanly in FPS
  const prevCycleSeqRef = useRef(externalCycleSubToolSeq);
  useEffect(() => {
    if (externalCycleSubToolSeq === prevCycleSeqRef.current) return;
    prevCycleSeqRef.current = externalCycleSubToolSeq;
    const cur: LaserSubTool =
      toolRef.current === "measure" ||
      toolRef.current === "pin" ||
      toolRef.current === "note" ||
      toolRef.current === "draw"
        ? toolRef.current
        : "measure";
    const next = nextLaserSubTool(cur);
    if (next === "draw") setDrawMode("arrow");
    selectTool(next);
  }, [externalCycleSubToolSeq, selectTool]);

  // External global shortcut: L toggles 360° Kot Lazeri from ANY workspace slot
  const prevLevelToggleSeqRef = useRef(externalLevelToggleSeq);
  useEffect(() => {
    if (externalLevelToggleSeq === prevLevelToggleSeqRef.current) return;
    prevLevelToggleSeqRef.current = externalLevelToggleSeq;
    if (levelModeRef.current === "off") {
      const cam = app.cameraState();
      setLevelOriginXY([cam.x, cam.y]);
      setLevelYaw(cam.yaw);
      setLevelMode("horizontal");
      setFeedback(`360° Lazer açık · +${Math.round(levelKotCm)} cm`);
    } else {
      setLevelMode("off");
      setFeedback("360° Lazer kapatıldı.");
    }
  }, [externalLevelToggleSeq, app, levelKotCm]);

  // External global shortcut: [ / ] steps 360° Kot Lazeri height ±10 cm
  const prevLevelStepSeqRef = useRef(externalLevelStep?.seq ?? 0);
  useEffect(() => {
    if (!externalLevelStep || externalLevelStep.seq === prevLevelStepSeqRef.current) return;
    prevLevelStepSeqRef.current = externalLevelStep.seq;
    setLaserHeightCm(levelKotCm + externalLevelStep.deltaCm);
  }, [externalLevelStep, levelKotCm, setLaserHeightCm]);

  // Publish live FPS HUD telemetry to the unified House Flipper crosshair
  useEffect(() => {
    if (!onHudStateChange) return;
    const subTool: LaserSubTool =
      tool === "measure" || tool === "pin" || tool === "note" || tool === "draw"
        ? tool
        : "measure";
    onHudStateChange({
      subTool,
      liveDistanceText,
      feedback,
      levelMode,
      levelKotCm,
      levelColor,
      hasAnchor: measureAnchor !== null || drawAnchor !== null,
      noteComposing: pendingNotePick !== null,
      unitItemCount: unitItems.length,
    });
  }, [
    onHudStateChange,
    tool,
    liveDistanceText,
    feedback,
    levelMode,
    levelKotCm,
    levelColor,
    measureAnchor,
    drawAnchor,
    pendingNotePick,
    unitItems.length,
  ]);

  const submitWallNote = useCallback(() => {
    const pick = pendingNotePickRef.current;
    const trimmed = noteText.trim();
    const shouldRelock = wasLockedBeforeNoteRef.current;
    wasLockedBeforeNoteRef.current = false;
    if (!pick) return;
    if (!trimmed) {
      setPendingNotePick(null);
      engineRef.current?.setPreview(null);
      if (shouldRelock) onRequestFpsLock?.();
      return;
    }
    const roomLabel = rooms[pick.roomId - 1]?.label ?? roomRef.current.label;
    const elev = computeElevation(pick.world, pick.floorZ);
    addItem((prev) => ({
      id: crypto.randomUUID(),
      code: nextItemCode(prev, "note"),
      kind: "note",
      status: "open",
      category: "note",
      roomId: pick.roomId,
      unit: pick.unit,
      roomLabel,
      surface: pick.surface,
      world: pick.world,
      normal: pick.normal,
      floorZ: pick.floorZ,
      elevationCm: elev.heightCm,
      objectId: pick.objectId,
      objectLabel: pick.objectLabel,
      text: trimmed,
      color: noteColorRef.current,
      createdAt: new Date().toISOString(),
      cameraPose: currentCameraPose(),
    }));
    setPendingNotePick(null);
    setNoteText("");
    engineRef.current?.setPreview(null);
    setFeedback("Duvara yazıldı.");
    if (shouldRelock) onRequestFpsLock?.();
  }, [noteText, rooms, addItem, currentCameraPose, onRequestFpsLock]);

  const handleSurfaceClick = useCallback(
    (pick: SurfacePick) => {
      const activeTool = toolRef.current;
      const roomLabel = rooms[pick.roomId - 1]?.label ?? roomRef.current.label;
      const elev = computeElevation(pick.world, pick.floorZ);

      // 0. If currently relocating a selected item, drop it right onto this surface!
      const mvId = movingItemIdRef.current;
      if (mvId) {
        commitItems((prev) =>
          prev.map((it) =>
            it.id === mvId
              ? relocateSoloItem(it, {
                  world: pick.world,
                  normal: pick.normal,
                  surface: pick.surface,
                  floorZ: pick.floorZ,
                  roomId: pick.roomId,
                  unit: pick.unit,
                  roomLabel,
                  objectId: pick.objectId,
                  objectLabel: pick.objectLabel,
                })
              : it,
          ),
        );
        setMovingItemId(null);
        engineRef.current?.setPreview(null);
        setFeedback(`Yeni yere taşındı · ${elev.shortLabel}`);
        return;
      }

      // 1. İŞARET — instant 1-click clean dot, zero popups!
      if (activeTool === "pin") {
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "note"),
          kind: "note",
          status: "open",
          category: "defect",
          roomId: pick.roomId,
          unit: pick.unit,
          roomLabel,
          surface: pick.surface,
          world: pick.world,
          normal: pick.normal,
          floorZ: pick.floorZ,
          elevationCm: elev.heightCm,
          objectId: pick.objectId,
          objectLabel: pick.objectLabel,
          text: "",
          color: DEFAULT_PIN_COLOR,
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setFeedback(
          `${pick.objectLabel ?? SURFACE_LABELS[pick.surface]} · ${elev.shortLabel} işaretlendi`,
        );
        return;
      }

      // 2. NOT — pick exact spot, release FPS lock if active so user can type & hit Enter!
      if (activeTool === "note") {
        wasLockedBeforeNoteRef.current = document.pointerLockElement === canvas;
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock();
        }
        setPendingNotePick(pick);
        setNoteText("");
        engineRef.current?.setPreview({
          pick,
          color: noteColorRef.current,
          showDropLine: false,
        });
        setFeedback(
          `${pick.objectLabel ?? SURFACE_LABELS[pick.surface]} · ${elev.shortLabel} — yazıp Enter'a basın`,
        );
        return;
      }

      // 3. ÖLÇ — guided 2-click 3D measurement, instant clean numeric pill, zero popups!
      if (activeTool === "measure") {
        const first = measureAnchorRef.current;
        if (!first) {
          setMeasureAnchor(pick);
          setLiveDistanceText(null);
          engineRef.current?.setPreview({
            pick,
            color: "#38bdf8",
            showDropLine: false,
          });
          setFeedback("1. nokta seçildi · 2. noktaya tıklayın");
          return;
        }
        const span = Math.hypot(
          pick.world[0] - first.world[0],
          pick.world[1] - first.world[1],
          pick.world[2] - first.world[2],
        );
        if (span < MIN_SPAN_M) {
          setFeedback("Aynı yere tıkladınız — farklı bir 2. nokta seçin.");
          return;
        }
        const sameSurface = !!first.faceKey && first.faceKey === pick.faceKey;
        const m = computeMeasurement(
          first.world,
          pick.world,
          first.floorZ,
          sameSurface,
        );
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "measure"),
          kind: "measure",
          status: "open",
          roomId: first.roomId,
          unit: first.unit,
          roomLabel: rooms[first.roomId - 1]?.label ?? roomRef.current.label,
          surface: first.surface,
          world: m.midpoint,
          normal: first.normal,
          endNormal: pick.normal,
          points: [first.world, pick.world],
          floorZ: first.floorZ,
          elevationCm: elev.heightCm,
          measurement: m,
          text: "",
          color: "#38bdf8",
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setMeasureAnchor(null);
        setLiveDistanceText(null);
        engineRef.current?.setPreview(null);
        setFeedback(`Ölçüldü: ${m.summary}`);
        return;
      }

      // 4. ÇİZ — 2-click Arrow (Pen is handled in pointerdown/move/up)
      if (activeTool === "draw" && drawModeRef.current === "arrow") {
        const first = drawAnchorRef.current;
        if (!first) {
          setDrawAnchor(pick);
          engineRef.current?.setPreview({
            pick,
            color: drawColorRef.current,
            showDropLine: false,
          });
          setFeedback("Okun ucuna tıklayın");
          return;
        }
        const span = Math.hypot(
          pick.world[0] - first.world[0],
          pick.world[1] - first.world[1],
          pick.world[2] - first.world[2],
        );
        if (span < MIN_SPAN_M) {
          setFeedback("Ok çok kısa — biraz daha uzağa tıklayın.");
          return;
        }
        const pts = buildSurfaceShapePoints(
          "arrow",
          first.world,
          pick.world,
          first.normal,
        );
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "draw"),
          kind: "draw",
          drawShape: "arrow",
          status: "open",
          roomId: first.roomId,
          unit: first.unit,
          roomLabel: rooms[first.roomId - 1]?.label ?? roomRef.current.label,
          surface: first.surface,
          world: first.world,
          normal: first.normal,
          points: pts,
          floorZ: first.floorZ,
          elevationCm: first.elevationCm,
          text: "",
          color: drawColorRef.current,
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setDrawAnchor(null);
        engineRef.current?.setPreview(null);
        setFeedback("Ok çizildi.");
        return;
      }

      // 5. 360° LAZER — click any wall to snap the 360° laser right to that height
      if (activeTool === "level") {
        const cam = app.cameraState();
        const nextCm = Math.max(0, Math.min(275, Math.round(elev.heightCm)));
        const dx = pick.world[0] - cam.x;
        const dy = pick.world[1] - cam.y;
        const clickYaw = Math.hypot(dx, dy) > 0.05 ? Math.atan2(dx, dy) : cam.yaw;
        setLevelOriginXY([cam.x, cam.y]);
        setLevelYaw(clickYaw);
        setLevelKotCm(nextCm);
        if (levelModeRef.current === "off") {
          setLevelMode("horizontal");
        }
        setLivePin({
          world: pick.world,
          normal: pick.normal,
          surface: pick.surface,
          floorZ: pick.floorZ,
          elevationCm: elev.heightCm,
          roomId: pick.roomId,
          unit: pick.unit,
          label: `+${formatCm(elev.heightCm)} cm`,
          objectId: pick.objectId,
          objectLabel: pick.objectLabel,
          faceKey: pick.faceKey,
        });
        setFeedback(`360° Lazer +${nextCm} cm`);
      }
    },
    [app, canvas, addItem, commitItems, rooms, currentCameraPose],
  );

  // Canvas pointer listeners — ZERO idle hover raycasting or WebGL redraws!
  useEffect(() => {
    if (!open) {
      engineRef.current?.setPreview(null);
      return;
    }

    const getPickCoords = (e: PointerEvent): [number, number] => {
      if (document.pointerLockElement === canvas) {
        const r = canvas.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      }
      return [e.clientX, e.clientY];
    };

    const handleCanvasTap = (cx: number, cy: number) => {
      const engine = engineRef.current;
      if (!engine) return;

      // 1. If relocating an item, drop directly onto the clicked wall/surface
      if (movingItemIdRef.current) {
        const pick = engine.pickSurface(cx, cy);
        if (pick) handleSurfaceClick(pick);
        return;
      }

      // 2. When not mid-2-point measurement/arrow or mid-note-entry, clicking an existing 3D item selects it!
      const busyTwoPoint =
        measureAnchorRef.current !== null ||
        drawAnchorRef.current !== null ||
        pendingNotePickRef.current !== null;

      if (!busyTwoPoint) {
        const hitId = engine.pickItem(
          cx,
          cy,
          storeRef.current.items,
          roomRef.current.unit,
        );
        if (hitId) {
          selectWallItem(hitId);
          return;
        }
        // Clicking empty wall while an item is selected cleanly deselects first (prevents accidental stamps)
        if (selectedIdRef.current && toolRef.current !== "level") {
          selectWallItem(null);
          setFeedback("");
          return;
        }
      }

      const pick = engine.pickSurface(cx, cy);
      if (pick) handleSurfaceClick(pick);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!openRef.current) return;

      // Right-click cancels active 2-point measurement/arrow or relocation cleanly in FPS
      if (e.button === 2) {
        if (
          measureAnchorRef.current ||
          drawAnchorRef.current ||
          movingItemIdRef.current
        ) {
          e.stopImmediatePropagation();
          e.preventDefault();
          setMeasureAnchor(null);
          setDrawAnchor(null);
          setMovingItemId(null);
          setLiveDistanceText(null);
          engineRef.current?.setPreview(null);
          setFeedback("İptal edildi.");
        }
        return;
      }

      if (e.button !== 0) return;

      // Freehand pen drawing takes direct drag control (only when unlocked; in FPS pointer-lock, treat draw as 2-click arrow)
      if (
        toolRef.current === "draw" &&
        drawModeRef.current === "pen" &&
        !movingItemIdRef.current &&
        document.pointerLockElement !== canvas
      ) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const [cx, cy] = getPickCoords(e);
        const hitId = engineRef.current?.pickItem(
          cx,
          cy,
          storeRef.current.items,
          roomRef.current.unit,
        );
        const pick = engineRef.current?.pickSurface(cx, cy);
        if (!pick && !hitId) return;
        penActiveRef.current = true;
        penPendingHitRef.current = hitId ?? null;
        penAnchorRef.current = pick ?? null;
        penPointsRef.current = pick ? [pick.world] : [];
        lastPenSampleRef.current = performance.now();
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }

      if (document.pointerLockElement === canvas) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const [cx, cy] = getPickCoords(e);
        handleCanvasTap(cx, cy);
        return;
      }

      // Record down position so dragging > 6px still rotates the 3D camera smoothly
      pointerDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!openRef.current) return;
      const engine = engineRef.current;
      if (!engine) return;

      // 1. Active freehand pen stroke (throttled 45ms)
      if (penActiveRef.current && penAnchorRef.current) {
        e.stopImmediatePropagation();
        const now = performance.now();
        if (now - lastPenSampleRef.current < 45) return;
        const [cx, cy] = getPickCoords(e);
        const pick = engine.pickSurface(cx, cy);
        if (pick && penPointsRef.current.length < 200) {
          const last = penPointsRef.current[penPointsRef.current.length - 1];
          const d = Math.hypot(
            pick.world[0] - last[0],
            pick.world[1] - last[1],
            pick.world[2] - last[2],
          );
          if (d >= 0.025 && d <= 0.95) {
            penPointsRef.current.push(pick.world);
            lastPenSampleRef.current = now;
            engine.setPreview({
              pick,
              color: drawColorRef.current,
              showDropLine: false,
              penPoints: penPointsRef.current,
            });
          }
        }
        return;
      }

      // 2. ONLY raycast on pointermove if user already placed point 1 of Ölç or Ok!
      const hasMeasureStart =
        toolRef.current === "measure" && measureAnchorRef.current !== null;
      const hasArrowStart =
        toolRef.current === "draw" &&
        drawModeRef.current === "arrow" &&
        drawAnchorRef.current !== null;
      if (!hasMeasureStart && !hasArrowStart) return;
      if (e.buttons !== 0 || document.querySelector("dialog[open]")) return;

      const now = performance.now();
      if (now - lastPreviewSampleRef.current < 120) return;
      lastPreviewSampleRef.current = now;

      const [cx, cy] = getPickCoords(e);
      const pick = engine.pickSurface(cx, cy);
      if (!pick) return;

      if (hasMeasureStart && measureAnchorRef.current) {
        const a = measureAnchorRef.current;
        const m = computeMeasurement(
          a.world,
          pick.world,
          a.floorZ,
          !!a.faceKey && a.faceKey === pick.faceKey,
        );
        setLiveDistanceText(m.summary);
        engine.setPreview({
          pick,
          color: "#38bdf8",
          showDropLine: false,
          measureFrom: a,
        });
      } else if (hasArrowStart && drawAnchorRef.current) {
        engine.setPreview({
          pick,
          color: drawColorRef.current,
          showDropLine: false,
          drawFrom: drawAnchorRef.current,
          drawShape: "arrow",
        });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!openRef.current) return;

      // Finish freehand pen stroke (or select an existing 3D item on short tap!)
      if (penActiveRef.current) {
        e.stopImmediatePropagation();
        e.preventDefault();
        penActiveRef.current = false;
        const pendingHit = penPendingHitRef.current;
        const anchor = penAnchorRef.current;
        const pts = penPointsRef.current;
        penPendingHitRef.current = null;
        penAnchorRef.current = null;
        penPointsRef.current = [];
        try {
          if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
          }
        } catch {}
        engineRef.current?.setPreview(null);
        let strokeLen = 0;
        for (let i = 1; i < pts.length; i++) {
          strokeLen += Math.hypot(
            pts[i][0] - pts[i - 1][0],
            pts[i][1] - pts[i - 1][1],
            pts[i][2] - pts[i - 1][2],
          );
        }
        if (anchor && pts.length >= 2 && strokeLen >= 0.02) {
          addItem((prev) => ({
            id: crypto.randomUUID(),
            code: nextItemCode(prev, "draw"),
            kind: "draw",
            drawShape: "pen",
            status: "open",
            roomId: anchor.roomId,
            unit: anchor.unit,
            roomLabel: rooms[anchor.roomId - 1]?.label ?? roomRef.current.label,
            surface: anchor.surface,
            world: anchor.world,
            normal: anchor.normal,
            points: pts,
            floorZ: anchor.floorZ,
            elevationCm: anchor.elevationCm,
            text: "",
            color: drawColorRef.current,
            createdAt: new Date().toISOString(),
            cameraPose: currentCameraPose(),
          }));
          setFeedback("Çizim kaydedildi.");
        } else if (pendingHit) {
          selectWallItem(pendingHit);
        } else if (selectedIdRef.current) {
          selectWallItem(null);
        }
        return;
      }

      const down = pointerDownRef.current;
      pointerDownRef.current = null;
      if (!down || down.id !== e.pointerId || e.button !== 0) return;

      // Short click selects existing 3D item or places new mark; longer drag rotates camera naturally
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved <= 6) {
        try {
          if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
          }
        } catch {}
        canvas.dispatchEvent(
          new PointerEvent("lostpointercapture", { pointerId: e.pointerId }),
        );
        e.stopImmediatePropagation();
        e.preventDefault();
        const [cx, cy] = getPickCoords(e);
        handleCanvasTap(cx, cy);
      }
    };

    const cancelPendingGesture = () => {
      pointerDownRef.current = null;
      if (penActiveRef.current) {
        penActiveRef.current = false;
        penPendingHitRef.current = null;
        penAnchorRef.current = null;
        penPointsRef.current = [];
        engineRef.current?.setPreview(null);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inInput) {
        e.preventDefault();
        undoLastItem();
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && !inInput && selectedIdRef.current) {
        e.preventDefault();
        removeItem(selectedIdRef.current);
        return;
      }

      if (e.key === "Escape") {
        if (movingItemIdRef.current) {
          setMovingItemId(null);
          setFeedback("Taşıma iptal edildi.");
        } else if (measureAnchorRef.current || drawAnchorRef.current) {
          setMeasureAnchor(null);
          setDrawAnchor(null);
          setLiveDistanceText(null);
          engineRef.current?.setPreview(null);
          setFeedback("İptal edildi.");
        } else if (pendingNotePickRef.current) {
          setPendingNotePick(null);
          setNoteText("");
          engineRef.current?.setPreview(null);
        } else if (selectedIdRef.current) {
          selectWallItem(null);
          setFeedback("");
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (openRef.current) e.preventDefault();
    };

    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointermove", onPointerMove, true);
    canvas.addEventListener("pointerup", onPointerUp, true);
    canvas.addEventListener("pointercancel", cancelPendingGesture, true);
    canvas.addEventListener("lostpointercapture", cancelPendingGesture, true);
    canvas.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("pointermove", onPointerMove, true);
      canvas.removeEventListener("pointerup", onPointerUp, true);
      canvas.removeEventListener("pointercancel", cancelPendingGesture, true);
      canvas.removeEventListener(
        "lostpointercapture",
        cancelPendingGesture,
        true,
      );
      canvas.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    open,
    canvas,
    handleSurfaceClick,
    addItem,
    rooms,
    currentCameraPose,
    undoLastItem,
    selectWallItem,
    removeItem,
  ]);

  const visibleDrawerItems = drawerScope === "all" ? store.items : unitItems;

  function focusItem(item: SoloLaserItem) {
    selectWallItem(item.id);
    const targetRoom = rooms[item.roomId - 1];
    if (targetRoom) void app.go(targetRoom);
    if (typeof window !== "undefined" && window.innerWidth <= 720) {
      setDrawerOpen(false);
    }
  }

  function startMoveItem(item: SoloLaserItem) {
    selectWallItem(item.id);
    setMovingItemId(item.id);
    setFeedback("Yeni yerini seçmek için duvara tıklayın");
    if (typeof window !== "undefined" && window.innerWidth <= 720) {
      setDrawerOpen(false);
    }
  }

  function updateSelectedColor(id: string, color: string) {
    commitItems((prev) =>
      prev.map((it) =>
        it.id === id ? { ...it, color, status: "open" } : it,
      ),
    );
  }

  function updateSelectedTextScale(id: string, textScale: WallTextScale) {
    commitItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, textScale } : it)),
    );
  }

  function saveSelectedDraftText() {
    if (!selectedItem) return;
    const trimmed = selectedDraftText.trim();
    if (trimmed === selectedItem.text.trim()) return;
    commitItems((prev) =>
      prev.map((it) => (it.id === selectedItem.id ? { ...it, text: trimmed } : it)),
    );
    setFeedback(trimmed ? "Güncellendi." : "Yazı kaldırıldı.");
  }

  function toggleStatus(id: string) {
    commitItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? { ...it, status: it.status === "done" ? "open" : "done" }
          : it,
      ),
    );
  }

  function confirmScopedClear() {
    commitItems((prev) =>
      drawerScope === "all"
        ? []
        : prev.filter((it) => it.unit !== room.unit),
    );
    setSelectedId(null);
    setMovingItemId(null);
    setConfirmClear(false);
    setFeedback(
      drawerScope === "all"
        ? "Tüm kayıtlar temizlendi."
        : `${unitShort(room.unit)} kayıtları temizlendi.`,
    );
  }

  function exportJson() {
    const blob = new Blob([serializeSoloStore(store)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = tourExportFilename(
      projectSlug,
      `isaretler-${room.unit > 0 ? `d${room.unit}` : "ortak"}`,
      "json",
    );
    a.click();
    URL.revokeObjectURL(url);
    setFeedback("Kayıtlar JSON olarak indirildi.");
  }

  function importJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === "string" ? reader.result : "";
      const parsed = parseSoloStore(raw);
      if (parsed.items.length === 0) {
        setFeedback("Geçerli kayıt bulunamadı.");
        return;
      }
      commitItems((prev) => {
        const seen = new Set(prev.map((it) => it.id));
        return [...parsed.items.filter((it) => !seen.has(it.id)), ...prev];
      });
      setFeedback(`${parsed.items.length} kayıt yüklendi.`);
    };
    reader.readAsText(file);
  }

  function saveInlineEdit(id: string) {
    const trimmed = editingText.trim();
    commitItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, text: trimmed } : it)),
    );
    if (selectedId === id) setSelectedDraftText(trimmed);
    setEditingId(null);
    setEditingText("");
    setFeedback("Güncellendi.");
  }

  if (!open) return null;

  // In true FPS pointer-lock mode, keep viewport 100% clean — unified crosshair & hotbar display live measurements!
  if (fpsLocked && !pendingNotePick) {
    return null;
  }

  const defaultGuide = movingItemId
    ? "Yeni yerini seçmek için duvara tıklayın"
    : tool === "pin"
      ? "İşaret koymak için tıklayın · Düzenlemek için işarete tıklayın"
      : tool === "note"
        ? pendingNotePick
          ? "Aşağıya yazıp Enter'a basın"
          : "Not yazmak için duvara, düzenlemek için yazıya tıklayın"
        : tool === "measure"
          ? measureAnchor
            ? "2. noktaya tıklayın"
            : "Ölçmek için 1. noktaya tıklayın"
          : tool === "draw"
            ? drawMode === "pen"
              ? "Basılı tutup çizin · Düzenlemek için çizime tıklayın"
              : drawAnchor
                ? "Okun ucuna tıklayın"
                : "Okun başlangıcına tıklayın"
            : levelMode === "off"
              ? "360° lazer için bir yön seçin veya duvara tıklayın"
              : `360° Lazer · +${Math.round(levelKotCm)} cm · Duvara tıklayarak yüksekliği ayarlayın`;

  return (
    <div className={styles.hud} data-testid="laser-tools-hud">
      {/* Clean top status & guidance bar */}
      <div className={styles.topBar} role="status" aria-live="polite">
        {onOpenPlan && (
          <button
            type="button"
            className={styles.planBtn}
            onClick={onOpenPlan}
            aria-label="Kat planını aç ve oda değiştir"
            title="Kat planı"
          >
            <Map size={13} />
            {unitShort(room.unit)} · {room.label}
          </button>
        )}

        {measureAnchor && liveDistanceText ? (
          <>
            <span className={styles.guideMeasure}>{liveDistanceText}</span>
            <span className={styles.guideText}>· 2. noktaya tıklayın</span>
          </>
        ) : (
          <span className={styles.guideText}>{feedback || defaultGuide}</span>
        )}

        {(measureAnchor || drawAnchor || movingItemId) && (
          <button
            type="button"
            className={styles.cancelInlineBtn}
            onClick={() => {
              setMeasureAnchor(null);
              setDrawAnchor(null);
              setMovingItemId(null);
              setLiveDistanceText(null);
              engineRef.current?.setPreview(null);
              setFeedback("");
            }}
          >
            İptal
          </button>
        )}

        {livePin && (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={pinFromLiveLaser}
          >
            <MapPin size={13} />
            İşaret koy
          </button>
        )}

        {undoStack.length > 0 && (
          <button
            type="button"
            className={styles.undoBtn}
            onClick={undoLastItem}
            title="Son işlemi geri al (Ctrl+Z)"
            aria-label="Son işlemi geri al"
          >
            <Undo2 size={13} />
            <span className={styles.desktopOnly}>Geri al</span>
          </button>
        )}
      </div>

      {/* Collapsible Saved Items Drawer */}
      {drawerOpen && (
        <aside className={styles.drawer} aria-label="Ölçüm ve işaret kayıtları">
          <div className={styles.drawerHead}>
            <strong>
              Kayıtlar (
              {drawerScope === "all" ? store.items.length : unitItems.length})
            </strong>
            <div className={styles.drawerActions}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className={styles.srOnly}
                onChange={importJson}
                aria-label="JSON ölçüm dosyası yükle"
              />
              <button
                type="button"
                className={styles.miniBtn}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Kayıtları JSON yükle"
              >
                <Upload />
                Yükle
              </button>
              <button
                type="button"
                className={styles.miniBtn}
                onClick={exportJson}
                disabled={store.items.length === 0}
                aria-label="Kayıtları JSON indir"
              >
                <Download />
                JSON
              </button>
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    className={`${styles.miniBtn} ${styles.miniBtnConfirmDanger}`}
                    onClick={confirmScopedClear}
                  >
                    Onayla
                  </button>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    onClick={() => setConfirmClear(false)}
                  >
                    İptal
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={`${styles.miniBtn} ${styles.miniBtnDanger}`}
                  onClick={() => setConfirmClear(true)}
                  disabled={visibleDrawerItems.length === 0}
                  aria-label="Kayıtları temizle"
                >
                  <Trash2 />
                  Temizle
                </button>
              )}
              <button
                type="button"
                className={styles.miniBtn}
                onClick={() => {
                  setConfirmClear(false);
                  setDrawerOpen(false);
                }}
                aria-label="Kayıt listesini kapat"
              >
                <X />
              </button>
            </div>
          </div>

          <div
            className={styles.drawerTabs}
            role="tablist"
            aria-label="Kayıt kapsamı"
          >
            <button
              type="button"
              role="tab"
              aria-selected={drawerScope === "unit"}
              className={`${styles.drawerTab} ${drawerScope === "unit" ? styles.drawerTabActive : ""}`}
              onClick={() => {
                setDrawerScope("unit");
                setConfirmClear(false);
              }}
            >
              {unitShort(room.unit)} ({unitItems.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerScope === "all"}
              className={`${styles.drawerTab} ${drawerScope === "all" ? styles.drawerTabActive : ""}`}
              onClick={() => {
                setDrawerScope("all");
                setConfirmClear(false);
              }}
            >
              Tümü ({store.items.length})
            </button>
          </div>

          <div className={styles.drawerBody}>
            {visibleDrawerItems.length === 0 ? (
              <p className={styles.emptyState}>
                Henüz kayıt yok. Bir duvara tıklayarak işaret koyabilir, not
                yazabilir veya ölçüm yapabilirsiniz.
              </p>
            ) : (
              visibleDrawerItems.map((item) => (
                <div
                  key={item.id}
                  className={`${styles.card} ${selectedId === item.id ? styles.cardSelected : ""}`}
                >
                  <div className={styles.cardTop}>
                    <span className={styles.cardCode}>
                      <span
                        className={styles.swatch}
                        style={{
                          background:
                            item.status === "done" ? "#22c55e" : item.color,
                        }}
                      />
                      {friendlyItemTitle(item)}
                    </span>
                    <span className={styles.cardMeta}>
                      {drawerScope === "all" ? `${unitShort(item.unit)} · ` : ""}
                      {item.roomLabel} ·{" "}
                      {item.objectLabel ?? SURFACE_LABELS[item.surface]} · +
                      {Math.round(item.elevationCm)} cm
                    </span>
                  </div>

                  {item.measurement && (
                    <div className={styles.cardMeasure}>
                      {item.measurement.summary} · {item.measurement.detail}
                    </div>
                  )}

                  {editingId === item.id ? (
                    <div className={styles.editRow}>
                      <input
                        type="text"
                        className={styles.noteInput}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveInlineEdit(item.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className={styles.miniBtn}
                        onClick={() => saveInlineEdit(item.id)}
                      >
                        Kaydet
                      </button>
                    </div>
                  ) : (
                    item.text && (
                      <div className={styles.cardText}>{item.text}</div>
                    )
                  )}

                  <div className={styles.cardBtns}>
                    <button
                      type="button"
                      className={styles.miniBtn}
                      onClick={() => focusItem(item)}
                    >
                      <Navigation />
                      Odaya git
                    </button>
                    {item.kind !== "measure" && item.unit === room.unit && (
                      <button
                        type="button"
                        className={styles.miniBtn}
                        onClick={() => startMoveItem(item)}
                      >
                        <Move />
                        Taşı
                      </button>
                    )}
                    {item.kind !== "draw" && (
                      <button
                        type="button"
                        className={styles.miniBtn}
                        onClick={() => {
                          setEditingId(item.id);
                          setEditingText(item.text);
                        }}
                      >
                        <Pencil />
                        Düzenle
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${styles.miniBtn} ${item.status === "done" ? styles.miniBtnDone : ""}`}
                      onClick={() => toggleStatus(item.id)}
                    >
                      <Check />
                      {item.status === "done" ? "Tamamlandı" : "Tamamla"}
                    </button>
                    <button
                      type="button"
                      className={`${styles.miniBtn} ${styles.miniBtnDanger}`}
                      onClick={() => removeItem(item.id)}
                      aria-label="Kaydı sil"
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Bottom Stack: Selected Item Direct-Edit Bar / Inline Wall-Note Bar + 5-Tool Dock */}
      <div className={styles.bottomStack}>
        {selectedItem && !pendingNotePick && (
          <div
            className={styles.selectedBar}
            data-testid="selected-item-bar"
            role="region"
            aria-label="Seçili öğeyi düzenle"
          >
            {movingItemId === selectedItem.id ? (
              <div className={styles.selectedRow}>
                <span className={styles.selectedMoveHint}>
                  <Move size={14} />
                  Yeni yerini seçmek için duvara tıklayın
                </span>
                <button
                  type="button"
                  className={styles.miniBtn}
                  onClick={() => {
                    setMovingItemId(null);
                    setFeedback("");
                  }}
                >
                  İptal
                </button>
              </div>
            ) : (
              <>
                {selectedItem.kind !== "draw" && (
                  <div className={styles.selectedRow}>
                    <input
                      type="text"
                      className={styles.noteInput}
                      placeholder={
                        selectedItem.kind === "measure"
                          ? "Ölçüye kısa not ekle…"
                          : "Duvar yazısı ekle veya düzenle…"
                      }
                      value={selectedDraftText}
                      onChange={(e) => setSelectedDraftText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          saveSelectedDraftText();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setSelectedDraftText(selectedItem.text);
                        }
                      }}
                      maxLength={140}
                      aria-label="Seçili öğe metni"
                    />
                    <button
                      type="button"
                      className={styles.saveBtn}
                      onClick={saveSelectedDraftText}
                      disabled={selectedDraftText.trim() === selectedItem.text.trim()}
                    >
                      Kaydet
                    </button>
                  </div>
                )}

                <div className={styles.selectedRow}>
                  <div className={styles.selectedTools}>
                    <div className={styles.inkDots} role="group" aria-label="Renk seç">
                      {EDIT_COLORS.map((c) => {
                        const active =
                          selectedItem.status !== "done" &&
                          selectedItem.color.toLowerCase() === c.hex.toLowerCase();
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            aria-label={`${c.label} renk`}
                            aria-pressed={active}
                            title={c.label}
                            className={`${styles.colorDotBtn} ${styles.colorDotSm} ${active ? styles.colorDotBtnActive : ""}`}
                            onClick={() => updateSelectedColor(selectedItem.id, c.hex)}
                          >
                            <span
                              className={styles.swatch}
                              style={{ background: c.hex, width: 12, height: 12 }}
                            />
                          </button>
                        );
                      })}
                    </div>

                    {selectedItem.kind !== "draw" &&
                      selectedItem.kind !== "measure" &&
                      selectedItem.text.trim().length > 0 && (
                        <div
                          className={styles.segmented}
                          role="group"
                          aria-label="Yazı boyutu"
                        >
                          {TEXT_SCALE_OPTIONS.map((opt) => {
                            const current = selectedItem.textScale ?? "md";
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                title={opt.title}
                                aria-label={opt.title}
                                aria-pressed={current === opt.value}
                                className={`${styles.segBtn} ${styles.segBtnCompact} ${current === opt.value ? styles.segBtnActive : ""}`}
                                onClick={() =>
                                  updateSelectedTextScale(selectedItem.id, opt.value)
                                }
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                  </div>

                  <div className={styles.selectedActions}>
                    {selectedItem.kind !== "measure" && (
                      <button
                        type="button"
                        className={styles.miniBtn}
                        onClick={() => startMoveItem(selectedItem)}
                        title="Duvar üzerinde başka yere taşı"
                      >
                        <Move />
                        Taşı
                      </button>
                    )}

                    <button
                      type="button"
                      className={`${styles.miniBtn} ${selectedItem.status === "done" ? styles.miniBtnDone : ""}`}
                      onClick={() => toggleStatus(selectedItem.id)}
                      title={
                        selectedItem.status === "done"
                          ? "Tamamlandı işaretini kaldır"
                          : "Yapıldı olarak işaretle"
                      }
                    >
                      <Check />
                      {selectedItem.status === "done" ? "Yapıldı" : "Tamamla"}
                    </button>

                    <button
                      type="button"
                      className={`${styles.miniBtn} ${styles.miniBtnDanger}`}
                      onClick={() => removeItem(selectedItem.id)}
                      aria-label="Seçili öğeyi sil"
                      title="Sil (Delete)"
                    >
                      <Trash2 />
                      Sil
                    </button>

                    <button
                      type="button"
                      className={styles.miniBtn}
                      onClick={() => {
                        selectWallItem(null);
                        setFeedback("");
                      }}
                      aria-label="Seçimi kapat"
                    >
                      <X />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {tool === "note" && pendingNotePick && (
          <div
            className={styles.wallNoteBar}
            data-testid="wall-note-composer"
          >
            <div className={styles.inkDots}>
              {NOTE_INK_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  aria-label={`${c.label} yazı rengi`}
                  aria-pressed={noteColor === c.hex}
                  className={`${styles.colorDotBtn} ${noteColor === c.hex ? styles.colorDotBtnActive : ""}`}
                  onClick={() => setNoteColor(c.hex)}
                >
                  <span
                    className={styles.swatch}
                    style={{ background: c.hex, width: 13, height: 13 }}
                  />
                </button>
              ))}
            </div>

            <input
              ref={noteInputRef}
              type="text"
              className={styles.noteInput}
              placeholder="Duvara yaz…"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitWallNote();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setPendingNotePick(null);
                  setNoteText("");
                  engineRef.current?.setPreview(null);
                }
              }}
              maxLength={140}
              aria-label="Duvar notu"
            />

            <button
              type="button"
              className={styles.saveBtn}
              onClick={submitWallNote}
              disabled={!noteText.trim()}
            >
              Yaz
            </button>
            <button
              type="button"
              className={styles.miniBtn}
              onClick={() => {
                setPendingNotePick(null);
                setNoteText("");
                engineRef.current?.setPreview(null);
              }}
              aria-label="Not yazmayı iptal et"
            >
              <X />
            </button>
          </div>
        )}

        <div className={styles.dock}>
          {/* Contextual mini-strip ONLY for Çiz or 360° Lazer */}
          {tool === "draw" && (
            <div className={styles.contextRow}>
              <div className={styles.contextGroup}>
                <div className={styles.segmented}>
                  <button
                    type="button"
                    aria-pressed={drawMode === "pen"}
                    className={`${styles.segBtn} ${drawMode === "pen" ? styles.segBtnActive : ""}`}
                    onClick={() => {
                      setDrawMode("pen");
                      setDrawAnchor(null);
                      engineRef.current?.setPreview(null);
                    }}
                  >
                    <PenTool size={13} />
                    Kalem
                  </button>
                  <button
                    type="button"
                    aria-pressed={drawMode === "arrow"}
                    className={`${styles.segBtn} ${drawMode === "arrow" ? styles.segBtnActive : ""}`}
                    onClick={() => {
                      setDrawMode("arrow");
                      setDrawAnchor(null);
                      engineRef.current?.setPreview(null);
                    }}
                  >
                    <MoveUpRight size={13} />
                    Ok
                  </button>
                </div>

                {DRAW_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={`${c.label} çizim rengi`}
                    aria-pressed={drawColor === c.hex}
                    className={`${styles.colorDotBtn} ${drawColor === c.hex ? styles.colorDotBtnActive : ""}`}
                    onClick={() => setDrawColor(c.hex)}
                  >
                    <span
                      className={styles.swatch}
                      style={{ background: c.hex, width: 14, height: 14 }}
                    />
                  </button>
                ))}
              </div>
              <span className={styles.inlineHint}>
                {drawMode === "pen"
                  ? "Basılı tut ve çiz"
                  : "2 noktaya tıkla"}
              </span>
            </div>
          )}

          {tool === "level" && (
            <div className={styles.contextRow}>
              <div className={styles.contextGroup}>
                <div className={styles.segmented}>
                  {(
                    [
                      ["horizontal", "Yatay"],
                      ["vertical", "Dikey"],
                      ["cross", "Çapraz"],
                      ["off", "Kapalı"],
                    ] as Array<[LevelLaserMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={levelMode === mode}
                      className={`${styles.segBtn} ${
                        levelMode === mode
                          ? mode === "off"
                            ? styles.segBtnActive
                            : styles.segBtnLaser
                          : ""
                      }`}
                      onClick={() => {
                        setLevelMode(mode);
                        if (mode !== "off") {
                          const cam = app.cameraState();
                          if (!levelOriginXY) setLevelOriginXY([cam.x, cam.y]);
                          setLevelYaw(cam.yaw);
                        }
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className={styles.sliderWrap}>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    onClick={() => setLaserHeightCm(levelKotCm - 5)}
                    aria-label="Yüksekliği 5 cm azalt"
                  >
                    <Minus />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={275}
                    step={1}
                    value={Math.round(levelKotCm)}
                    onChange={(e) => setLaserHeightCm(Number(e.target.value))}
                    className={styles.slider}
                    aria-label="Lazer yüksekliği (cm)"
                  />
                  <button
                    type="button"
                    className={styles.miniBtn}
                    onClick={() => setLaserHeightCm(levelKotCm + 5)}
                    aria-label="Yüksekliği 5 cm artır"
                  >
                    <Plus />
                  </button>
                  <span
                    className={`${styles.kotValue} ${levelColor === "red" ? styles.kotValueRed : ""}`}
                    data-testid="level-kot-readout"
                  >
                    +{Math.round(levelKotCm)} cm
                  </span>
                </div>
              </div>

              <div className={styles.contextGroup}>
                {SIMPLE_PRESETS_CM.map((p) => (
                  <button
                    key={p.cm}
                    type="button"
                    title={p.title}
                    className={`${styles.chipBtn} ${Math.abs(levelKotCm - p.cm) < 1 && levelMode !== "off" ? styles.chipBtnActive : ""}`}
                    onClick={() => setLaserHeightCm(p.cm)}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={styles.chipBtn}
                  onClick={() =>
                    setLevelColor((c) => (c === "green" ? "red" : "green"))
                  }
                  aria-label="Lazer rengini değiştir"
                >
                  <span
                    className={styles.swatch}
                    style={{
                      background:
                        levelColor === "green" ? "#4ade80" : "#fb7185",
                    }}
                  />
                  {levelColor === "green" ? "Yeşil" : "Kırmızı"}
                </button>
              </div>
            </div>
          )}

          {/* Clean single-row 5 primary tools + Kayıtlar + Kapat */}
          <div className={styles.toolRow}>
            <div className={styles.toolGroup}>
              <button
                type="button"
                aria-label="İşaret"
                aria-pressed={tool === "pin"}
                className={`${styles.toolBtn} ${tool === "pin" ? styles.toolBtnActive : ""}`}
                onClick={() => selectTool("pin")}
              >
                <MapPin />
                <span>İşaret</span>
              </button>

              <button
                type="button"
                aria-label="Duvara Not Yaz"
                aria-pressed={tool === "note"}
                className={`${styles.toolBtn} ${tool === "note" ? styles.toolBtnActive : ""}`}
                onClick={() => selectTool("note")}
              >
                <Type />
                <span>Not</span>
              </button>

              <button
                type="button"
                aria-label="Ölç"
                aria-pressed={tool === "measure"}
                className={`${styles.toolBtn} ${tool === "measure" ? styles.toolBtnActive : ""}`}
                onClick={() => selectTool("measure")}
              >
                <Ruler />
                <span>Ölç</span>
              </button>

              <button
                type="button"
                aria-label="Çiz"
                aria-pressed={tool === "draw"}
                className={`${styles.toolBtn} ${tool === "draw" ? styles.toolBtnActive : ""}`}
                onClick={() => selectTool("draw")}
              >
                <PenTool />
                <span>Çiz</span>
              </button>

              <button
                type="button"
                aria-label="360° Lazer"
                aria-pressed={tool === "level"}
                className={`${styles.toolBtn} ${
                  tool === "level"
                    ? styles.toolBtnActive
                    : levelMode !== "off"
                      ? levelColor === "green"
                        ? styles.toolBtnLaserActive
                        : styles.toolBtnLaserRed
                      : ""
                }`}
                onClick={() => selectTool("level")}
              >
                <Radar />
                <span>
                  360°<span className={styles.desktopOnly}> Lazer</span>
                </span>
              </button>
            </div>

            <div className={styles.toolGroup}>
              <button
                type="button"
                aria-label={`Kayıtlar (${unitItems.length})`}
                aria-pressed={drawerOpen}
                className={`${styles.toolBtn} ${styles.listBtn} ${drawerOpen ? styles.toolBtnActive : ""}`}
                onClick={() => setDrawerOpen((v) => !v)}
              >
                <List />
                <span>
                  <span className={styles.desktopOnly}>Kayıtlar</span>
                  <span className={styles.mobileOnly}>Liste</span>
                </span>
                {unitItems.length > 0 && (
                  <span className={styles.countBadge}>{unitItems.length}</span>
                )}
              </button>

              <button
                type="button"
                className={styles.closeBtn}
                onClick={() => {
                  setLevelMode("off");
                  setDrawerOpen(false);
                  setConfirmClear(false);
                  setSelectedId(null);
                  setMovingItemId(null);
                  setPendingNotePick(null);
                  setMeasureAnchor(null);
                  setDrawAnchor(null);
                  setLiveDistanceText(null);
                  engineRef.current?.setPreview(null);
                  engineRef.current?.setLevelLaser(null);
                  onClose();
                }}
                aria-label="Lazer ve ölçüm araçlarını kapat"
              >
                <X size={15} />
                <span>Kapat</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
