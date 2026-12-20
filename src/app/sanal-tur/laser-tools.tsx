"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  Circle,
  Crosshair,
  Download,
  ListChecks,
  LocateFixed,
  Map,
  Minus,
  MoveUpRight,
  PenTool,
  Pin,
  Plus,
  Radar,
  RotateCw,
  Ruler,
  Square,
  StickyNote,
  Trash2,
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
  LEVEL_PRESETS_CM,
  nextItemCode,
  NOTE_CATEGORIES,
  parseSoloStore,
  serializeSoloStore,
  SURFACE_LABELS,
  type DrawShapeKind,
  type LevelLaserColor,
  type LevelLaserMode,
  type LevelLaserState,
  type NoteCategory,
  type SoloLaserItem,
  type SoloLaserStore,
  type Vec3,
} from "@/lib/sanal-tur/laser-math";
import styles from "./laser-tools.module.css";

const STORAGE_KEY = "selvi.laser.v1";
const MIN_SPAN_M = 0.015;

export type ActiveLaserTool =
  | "laser"
  | "level"
  | "measure"
  | "kot"
  | "note"
  | "draw";

type Props = {
  app: Tour;
  canvas: HTMLCanvasElement;
  room: Room;
  rooms: Room[];
  open: boolean;
  onClose: () => void;
  onOpenPlan?: () => void;
};

const DRAW_SHAPES: Array<{ id: DrawShapeKind; label: string }> = [
  { id: "line", label: "Çizgi" },
  { id: "arrow", label: "Ok" },
  { id: "rect", label: "Kutu" },
  { id: "circle", label: "Daire" },
  { id: "pen", label: "Kalem" },
];

export function LaserTools({
  app,
  canvas,
  room,
  rooms,
  open,
  onClose,
  onOpenPlan,
}: Props) {
  const engineRef = useRef<LaserEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [store, setStore] = useState<SoloLaserStore>(() => {
    if (typeof window === "undefined") return createEmptyStore();
    try {
      return parseSoloStore(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return createEmptyStore();
    }
  });

  const [tool, setTool] = useState<ActiveLaserTool>("level");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerScope, setDrawerScope] = useState<"unit" | "all">("unit");
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // 360° Rotary Laser Level state
  const [levelMode, setLevelMode] = useState<LevelLaserMode>("off");
  const [levelColor, setLevelColor] = useState<LevelLaserColor>("green");
  const [levelKotCm, setLevelKotCm] = useState<number>(110);
  const [levelOriginXY, setLevelOriginXY] = useState<[number, number] | null>(
    null,
  );
  const [levelYaw, setLevelYaw] = useState<number>(0);

  // Note / Defect state
  const [noteCategory, setNoteCategory] = useState<NoteCategory>("defect");
  const [noteDraft, setNoteDraft] = useState("");

  // Draw shape state
  const [drawShape, setDrawShape] = useState<DrawShapeKind>("arrow");

  // Multi-point measurement & drawing anchors
  const [measureAnchor, setMeasureAnchor] = useState<SurfacePick | null>(null);
  const [drawAnchor, setDrawAnchor] = useState<SurfacePick | null>(null);
  const [hoverPick, setHoverPick] = useState<SurfacePick | null>(null);
  const [livePin, setLivePin] = useState<LiveLaserPin | null>(null);
  const [feedback, setFeedback] = useState<string>("");

  // Inline note editing in drawer
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>("");

  // Refs for stable pointer event handling without re-attaching listeners
  const toolRef = useRef(tool);
  const openRef = useRef(open);
  const roomRef = useRef(room);
  const measureAnchorRef = useRef(measureAnchor);
  const drawAnchorRef = useRef(drawAnchor);
  const drawShapeRef = useRef(drawShape);
  const noteCategoryRef = useRef(noteCategory);
  const noteDraftRef = useRef(noteDraft);
  const levelModeRef = useRef(levelMode);
  const penPointsRef = useRef<Vec3[]>([]);
  const penAnchorRef = useRef<SurfacePick | null>(null);
  const penActiveRef = useRef(false);
  const lastPenPreviewAtRef = useRef(0);
  const pointerDownRef = useRef<{ id: number; x: number; y: number } | null>(
    null,
  );
  const lastHoverAtRef = useRef(0);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  useEffect(() => {
    measureAnchorRef.current = measureAnchor;
  }, [measureAnchor]);
  useEffect(() => {
    drawAnchorRef.current = drawAnchor;
  }, [drawAnchor]);
  useEffect(() => {
    drawShapeRef.current = drawShape;
  }, [drawShape]);
  useEffect(() => {
    noteCategoryRef.current = noteCategory;
  }, [noteCategory]);
  useEffect(() => {
    noteDraftRef.current = noteDraft;
  }, [noteDraft]);
  useEffect(() => {
    levelModeRef.current = levelMode;
  }, [levelMode]);

  // Persist solo annotations/measurements cleanly in localStorage (zero impact on layout storage)
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, serializeSoloStore(store));
    } catch {
      // ignore quota errors
    }
  }, [store]);

  // Mount LaserEngine once per Tour/Canvas pair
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

  // Render live laser pin
  useEffect(() => {
    engineRef.current?.setLiveLaser(open ? livePin : null);
  }, [livePin, open]);

  // Compute and render 360° Rotary Laser Level
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (levelMode === "off") {
      engine.setLevelLaser(null);
      return;
    }
    const cam = app.cameraState();
    const ox = levelOriginXY ? levelOriginXY[0] : cam.x;
    const oy = levelOriginXY ? levelOriginXY[1] : cam.y;
    const floorZ = engine.sampleFloorZ(ox, oy, 1.0);
    const state: LevelLaserState = {
      mode: levelMode,
      color: levelColor,
      origin: [ox, oy, floorZ + levelKotCm / 100],
      yaw: levelYaw,
      floorZ,
      roomId: room.id,
    };
    engine.setLevelLaser(state);
  }, [app, levelMode, levelColor, levelKotCm, levelOriginXY, levelYaw, room.id]);

  // Invalidate triangle/mesh cache whenever LaserTools opens or apartment unit changes
  useEffect(() => {
    if (open) {
      engineRef.current?.invalidateCache();
    }
  }, [open, room.unit]);

  // Re-center 360° laser emitter automatically when walking into a new room while level laser is on
  const prevRoomIdRef = useRef(room.id);
  useEffect(() => {
    if (prevRoomIdRef.current !== room.id) {
      prevRoomIdRef.current = room.id;
      engineRef.current?.invalidateCache();
      if (levelModeRef.current !== "off") {
        setLevelOriginXY([room.x, room.y]);
      }
      setMeasureAnchor(null);
      setDrawAnchor(null);
      setLivePin(null);
    }
  }, [room.id, room.x, room.y]);

  const addItem = useCallback((builder: (prev: SoloLaserItem[]) => SoloLaserItem) => {
    setStore((prev) => {
      const next = builder(prev.items);
      setSelectedId(next.id);
      return { ...prev, items: [next, ...prev.items] };
    });
  }, []);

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

  const activateLevelLaser = useCallback(
    (mode: LevelLaserMode, kotCmOverride?: number, recenter = true) => {
      const cam = app.cameraState();
      setLevelMode(mode);
      if (mode !== "off") {
        if (recenter) {
          setLevelOriginXY([cam.x, cam.y]);
          setLevelYaw(cam.yaw);
        }
        if (kotCmOverride !== undefined) {
          setLevelKotCm(
            Math.max(0, Math.min(275, Math.round(kotCmOverride * 10) / 10)),
          );
        }
      }
    },
    [app],
  );

  const nudgeLevelKot = useCallback(
    (deltaCm: number) => {
      const next = Math.max(
        0,
        Math.min(275, Math.round((levelKotCm + deltaCm) * 10) / 10),
      );
      setLevelKotCm(next);
      if (levelModeRef.current === "off") {
        const cam = app.cameraState();
        setLevelOriginXY([cam.x, cam.y]);
        setLevelYaw(cam.yaw);
        setLevelMode("horizontal");
      }
    },
    [app, levelKotCm],
  );

  const setLevelKotPreset = useCallback(
    (kotCm: number) => {
      const clamped = Math.max(0, Math.min(275, Math.round(kotCm * 10) / 10));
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

  const recenterLevelHere = useCallback(() => {
    const cam = app.cameraState();
    setLevelOriginXY([cam.x, cam.y]);
    setLevelYaw(cam.yaw);
    if (levelModeRef.current === "off") {
      setLevelMode("horizontal");
    }
    setFeedback("360° lazer cihazı mevcut konumunuza kuruldu.");
  }, [app]);

  const rotateLevelYaw = useCallback(
    (deltaDeg: number) => {
      const deltaRad = (deltaDeg * Math.PI) / 180;
      setLevelYaw((y) => y + deltaRad);
      if (levelModeRef.current === "off" || levelModeRef.current === "horizontal") {
        const cam = app.cameraState();
        if (levelModeRef.current === "off") {
          setLevelOriginXY([cam.x, cam.y]);
        }
        setLevelMode("cross");
      }
    },
    [app],
  );

  // Convert active live laser dot into a permanent numbered pin with 1 click
  const pinFromLiveLaser = useCallback(() => {
    if (!livePin) return;
    const cat = noteCategoryRef.current;
    const customText = noteDraftRef.current.trim();
    const targetName = livePin.objectLabel ?? SURFACE_LABELS[livePin.surface];
    addItem((prev) => ({
      id: crypto.randomUUID(),
      code: nextItemCode(prev, "laser-pin", cat),
      kind: "laser-pin",
      category: cat,
      status: "open",
      roomId: livePin.roomId,
      unit: livePin.unit,
      roomLabel: rooms[livePin.roomId - 1]?.label ?? roomRef.current.label,
      surface: livePin.surface,
      objectId: livePin.objectId,
      objectLabel: livePin.objectLabel,
      world: livePin.world,
      normal: livePin.normal,
      floorZ: livePin.floorZ,
      elevationCm: livePin.elevationCm,
      text:
        customText ||
        `${targetName} · Kot +${formatCm(livePin.elevationCm)} cm`,
      color: NOTE_CATEGORIES[cat].color,
      createdAt: new Date().toISOString(),
      cameraPose: currentCameraPose(),
    }));
    setNoteDraft("");
    setFeedback("Lazer noktası kalıcı işaret olarak sabitlendi.");
  }, [livePin, addItem, rooms, currentCameraPose]);

  // Execute click on 3D surface according to active tool
  const handleSurfaceClick = useCallback(
    (pick: SurfacePick) => {
      const activeTool = toolRef.current;
      const roomLabel = rooms[pick.roomId - 1]?.label ?? roomRef.current.label;

      if (activeTool === "laser") {
        const pin: LiveLaserPin = {
          world: pick.world,
          normal: pick.normal,
          surface: pick.surface,
          floorZ: pick.floorZ,
          elevationCm: pick.elevationCm,
          roomId: pick.roomId,
          unit: pick.unit,
          label: "Lazer Hedefi",
          objectId: pick.objectId,
          objectLabel: pick.objectLabel,
          faceKey: pick.faceKey,
        };
        setLivePin(pin);
        setFeedback(
          `Lazer hedefi: ${pick.objectLabel ?? SURFACE_LABELS[pick.surface]} · Kot +${formatCm(pick.elevationCm)} cm`,
        );
        return;
      }

      if (activeTool === "level") {
        const cam = app.cameraState();
        const nextKot = Math.max(0, Math.min(275, pick.elevationCm));
        setLevelKotCm(nextKot);
        setLevelOriginXY([cam.x, cam.y]);
        const dx = pick.world[0] - cam.x;
        const dy = pick.world[1] - cam.y;
        const clickYaw = Math.hypot(dx, dy) > 0.08 ? Math.atan2(dx, dy) : cam.yaw;
        setLevelYaw(clickYaw);
        if (levelModeRef.current === "off") {
          setLevelMode("horizontal");
        }
        setFeedback(`360° Kot Lazeri +${formatCm(nextKot)} cm kotuna ayarlandı.`);
        return;
      }

      if (activeTool === "kot") {
        const customText = noteDraftRef.current.trim();
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "kot"),
          kind: "kot",
          status: "open",
          roomId: pick.roomId,
          unit: pick.unit,
          roomLabel,
          surface: pick.surface,
          objectId: pick.objectId,
          objectLabel: pick.objectLabel,
          world: pick.world,
          normal: pick.normal,
          floorZ: pick.floorZ,
          elevationCm: pick.elevationCm,
          text: customText || (pick.objectLabel ?? SURFACE_LABELS[pick.surface]),
          color: "#4ade80",
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setNoteDraft("");
        setFeedback(`Yükseklik kaydedildi: Kot +${formatCm(pick.elevationCm)} cm`);
        return;
      }

      if (activeTool === "measure") {
        const first = measureAnchorRef.current;
        if (!first) {
          setMeasureAnchor(pick);
          setFeedback(
            `Başlangıç noktası (Kot +${formatCm(pick.elevationCm)} cm) seçildi. İkinci noktaya tıklayın.`,
          );
          return;
        }
        const sameSurface = !!first.faceKey && first.faceKey === pick.faceKey;
        const m = computeMeasurement(first.world, pick.world, first.floorZ, sameSurface);
        if (m.totalM < MIN_SPAN_M) {
          setFeedback(
            "İki nokta birbirine çok yakın (< 1,5 cm). Farklı bir ikinci noktaya tıklayın.",
          );
          return;
        }
        const customText = noteDraftRef.current.trim();
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "measure"),
          kind: "measure",
          status: "open",
          roomId: first.roomId,
          unit: first.unit,
          roomLabel: rooms[first.roomId - 1]?.label ?? roomLabel,
          surface: first.surface,
          objectId: first.objectId,
          objectLabel: first.objectLabel,
          world: first.world,
          normal: first.normal,
          endNormal: pick.normal,
          points: [first.world, pick.world],
          floorZ: first.floorZ,
          elevationCm: first.elevationCm,
          measurement: m,
          text: customText,
          color: "#38bdf8",
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setMeasureAnchor(null);
        setNoteDraft("");
        engineRef.current?.setPreview(null);
        setFeedback(`Ölçüm kaydedildi: ${m.summary} (${m.detail})`);
        return;
      }

      if (activeTool === "note") {
        const cat = noteCategoryRef.current;
        const meta = NOTE_CATEGORIES[cat];
        const customText = noteDraftRef.current.trim();
        const defaultLabel = `${meta.label} · ${pick.objectLabel ?? SURFACE_LABELS[pick.surface]}`;
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "note", cat),
          kind: "note",
          category: cat,
          status: "open",
          roomId: pick.roomId,
          unit: pick.unit,
          roomLabel,
          surface: pick.surface,
          objectId: pick.objectId,
          objectLabel: pick.objectLabel,
          world: pick.world,
          normal: pick.normal,
          floorZ: pick.floorZ,
          elevationCm: pick.elevationCm,
          text: customText || defaultLabel,
          color: meta.color,
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setNoteDraft("");
        setFeedback(
          `${meta.label} işareti eklendi (${pick.objectLabel ?? SURFACE_LABELS[pick.surface]} · Kot +${formatCm(pick.elevationCm)} cm).`,
        );
        return;
      }

      if (activeTool === "draw" && drawShapeRef.current !== "pen") {
        const first = drawAnchorRef.current;
        if (!first) {
          setDrawAnchor(pick);
          setFeedback("Çizimi bitirmek için aynı yüzeyde ikinci noktaya tıklayın.");
          return;
        }
        const span = Math.hypot(
          pick.world[0] - first.world[0],
          pick.world[1] - first.world[1],
          pick.world[2] - first.world[2],
        );
        if (span < MIN_SPAN_M) {
          setFeedback(
            "Çizim mesafesi çok kısa (< 1,5 cm). Farklı bir ikinci noktaya tıklayın.",
          );
          return;
        }
        const shape = drawShapeRef.current;
        const pts = buildSurfaceShapePoints(shape, first.world, pick.world, first.normal);
        const customText = noteDraftRef.current.trim();
        addItem((prev) => ({
          id: crypto.randomUUID(),
          code: nextItemCode(prev, "draw"),
          kind: "draw",
          drawShape: shape,
          status: "open",
          roomId: first.roomId,
          unit: first.unit,
          roomLabel: rooms[first.roomId - 1]?.label ?? roomLabel,
          surface: first.surface,
          world: first.world,
          normal: first.normal,
          points: pts,
          floorZ: first.floorZ,
          elevationCm: first.elevationCm,
          text: customText,
          color: "#f59e0b",
          createdAt: new Date().toISOString(),
          cameraPose: currentCameraPose(),
        }));
        setDrawAnchor(null);
        setNoteDraft("");
        engineRef.current?.setPreview(null);
        setFeedback("Yüzey çizimi kaydedildi.");
      }
    },
    [app, addItem, rooms, currentCameraPose],
  );

  // Attach capture-phase pointer listeners on the 3D canvas while Laser suite is open
  useEffect(() => {
    if (!open) {
      engineRef.current?.setPreview(null);
      return;
    }

    const previewColorFor = (t: ActiveLaserTool): string => {
      if (t === "level") return levelColor === "green" ? "#4ade80" : "#fb7185";
      if (t === "measure") return "#38bdf8";
      if (t === "kot") return "#4ade80";
      if (t === "draw") return "#f59e0b";
      if (t === "note") return NOTE_CATEGORIES[noteCategoryRef.current].color;
      return "#ff4d2e";
    };

    const getPickCoords = (e: PointerEvent): [number, number] => {
      if (document.pointerLockElement === canvas) {
        const r = canvas.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      }
      return [e.clientX, e.clientY];
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!openRef.current || e.button !== 0) return;
      const isPen = toolRef.current === "draw" && drawShapeRef.current === "pen";
      if (isPen) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const [cx, cy] = getPickCoords(e);
        const pick = engineRef.current?.pickSurface(cx, cy);
        if (!pick) return;
        penActiveRef.current = true;
        penAnchorRef.current = pick;
        penPointsRef.current = [pick.world];
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }

      if (document.pointerLockElement === canvas) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const [cx, cy] = getPickCoords(e);
        const pick = engineRef.current?.pickSurface(cx, cy);
        if (pick) handleSurfaceClick(pick);
        return;
      }

      pointerDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!openRef.current) return;
      const engine = engineRef.current;
      if (!engine) return;

      if (penActiveRef.current && penAnchorRef.current) {
        e.stopImmediatePropagation();
        const now = performance.now();
        if (now - lastPenPreviewAtRef.current < 40) return;
        const [cx, cy] = getPickCoords(e);
        const pick = engine.pickSurface(cx, cy);
        if (pick && penPointsRef.current.length < 220) {
          const last = penPointsRef.current[penPointsRef.current.length - 1];
          const d = Math.hypot(
            pick.world[0] - last[0],
            pick.world[1] - last[1],
            pick.world[2] - last[2],
          );
          if (d >= 0.025 && d <= 0.95) {
            penPointsRef.current.push(pick.world);
            lastPenPreviewAtRef.current = now;
            engine.setPreview({
              pick,
              color: "#f59e0b",
              showDropLine: false,
              penPoints: penPointsRef.current,
            });
          }
        }
        return;
      }

      // Skip live hover raycasting while user is dragging camera to rotate or a modal dialog is open
      if (e.buttons !== 0 || document.querySelector("dialog[open]")) return;

      const now = performance.now();
      if (now - lastHoverAtRef.current < 100) return;
      lastHoverAtRef.current = now;

      const [cx, cy] = getPickCoords(e);
      const pick = engine.pickSurface(cx, cy);
      setHoverPick(pick);
      if (!pick) {
        engine.setPreview(null);
        return;
      }
      engine.setPreview({
        pick,
        color: previewColorFor(toolRef.current),
        showDropLine:
          toolRef.current === "kot" ||
          toolRef.current === "laser" ||
          toolRef.current === "level",
        measureFrom: toolRef.current === "measure" ? measureAnchorRef.current : null,
        drawFrom: toolRef.current === "draw" ? drawAnchorRef.current : null,
        drawShape: drawShapeRef.current,
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!openRef.current) return;

      if (penActiveRef.current) {
        e.stopImmediatePropagation();
        e.preventDefault();
        penActiveRef.current = false;
        const anchor = penAnchorRef.current;
        const pts = penPointsRef.current;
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
          const customText = noteDraftRef.current.trim();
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
            text: customText,
            color: "#f59e0b",
            createdAt: new Date().toISOString(),
            cameraPose: currentCameraPose(),
          }));
          setNoteDraft("");
          setFeedback("Serbest çizim kaydedildi.");
        }
        return;
      }

      const down = pointerDownRef.current;
      pointerDownRef.current = null;
      if (!down || down.id !== e.pointerId || e.button !== 0) return;

      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved <= 6) {
        // Release capture and notify tour.ts synchronously so its internal `drag` clears immediately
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
        const pick = engineRef.current?.pickSurface(cx, cy);
        if (pick) {
          setHoverPick(pick);
          handleSurfaceClick(pick);
        }
      }
    };

    const cancelPendingGesture = () => {
      if (penActiveRef.current) {
        penActiveRef.current = false;
        penAnchorRef.current = null;
        penPointsRef.current = [];
        engineRef.current?.setPreview(null);
      }
      pointerDownRef.current = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!openRef.current) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === "Escape") {
        if (measureAnchorRef.current || drawAnchorRef.current) {
          setMeasureAnchor(null);
          setDrawAnchor(null);
          engineRef.current?.setPreview(null);
          setFeedback("İşlem iptal edildi.");
        }
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown, { capture: true });
    canvas.addEventListener("pointermove", onPointerMove, { capture: true });
    canvas.addEventListener("pointerup", onPointerUp, { capture: true });
    canvas.addEventListener("pointercancel", cancelPendingGesture, { capture: true });
    canvas.addEventListener("lostpointercapture", cancelPendingGesture, { capture: true });
    window.addEventListener("keydown", onKeyDown);

    return () => {
      cancelPendingGesture();
      canvas.removeEventListener("pointerdown", onPointerDown, { capture: true });
      canvas.removeEventListener("pointermove", onPointerMove, { capture: true });
      canvas.removeEventListener("pointerup", onPointerUp, { capture: true });
      canvas.removeEventListener("pointercancel", cancelPendingGesture, { capture: true });
      canvas.removeEventListener("lostpointercapture", cancelPendingGesture, { capture: true });
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, canvas, levelColor, handleSurfaceClick, addItem, rooms, currentCameraPose]);

  const unitItems = useMemo(
    () => store.items.filter((it) => it.unit === room.unit),
    [store.items, room.unit],
  );

  const visibleDrawerItems = drawerScope === "all" ? store.items : unitItems;

  const liveMeasurePreview = useMemo(() => {
    if (tool !== "measure" || !measureAnchor || !hoverPick) return null;
    const same = !!measureAnchor.faceKey && measureAnchor.faceKey === hoverPick.faceKey;
    return computeMeasurement(measureAnchor.world, hoverPick.world, measureAnchor.floorZ, same);
  }, [tool, measureAnchor, hoverPick]);

  function exportJson() {
    const blob = new Blob([JSON.stringify(store, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mustafa-selvi-lazer-olcumler-D${room.unit}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void file.text().then((raw) => {
      const parsed = parseSoloStore(raw);
      if (parsed.items.length === 0) {
        setFeedback("Geçerli lazer ölçüm kaydı bulunamadı.");
        return;
      }
      setStore((prev) => {
        const existingIds = new Set(prev.items.map((it) => it.id));
        const incoming = parsed.items.filter((it) => !existingIds.has(it.id));
        return {
          ...prev,
          items: [...incoming, ...prev.items],
        };
      });
      setFeedback(`${parsed.items.length} kayıt JSON dosyasından içe aktarıldı.`);
    });
  }

  function confirmScopedClear() {
    if (drawerScope === "all") {
      setStore(createEmptyStore());
      setSelectedId(null);
      setFeedback("Tüm dairelerdeki yerel ölçümler temizlendi.");
    } else {
      setStore((prev) => ({
        ...prev,
        items: prev.items.filter((it) => it.unit !== room.unit),
      }));
      setSelectedId(null);
      setFeedback(`D${room.unit} dairesindeki yerel ölçümler temizlendi.`);
    }
    setConfirmClear(false);
  }

  function focusItem(item: SoloLaserItem) {
    setSelectedId(item.id);
    const targetRoom = rooms.find((r) => r.id === item.roomId);
    if (targetRoom) {
      void app.go(targetRoom);
    }
    if (typeof window !== "undefined" && window.innerWidth <= 720) {
      setDrawerOpen(false);
    }
  }

  function toggleDone(id: string) {
    setStore((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        it.id === id
          ? { ...it, status: it.status === "done" ? "open" : "done" }
          : it,
      ),
    }));
  }

  function removeItem(id: string) {
    setStore((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== id),
    }));
    if (selectedId === id) setSelectedId(null);
  }

  function saveInlineEdit(id: string) {
    setStore((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        it.id === id ? { ...it, text: editingText.trim() } : it,
      ),
    }));
    setEditingId(null);
    setEditingText("");
  }

  if (!open) return null;

  const hoverElev = hoverPick ? computeElevation(hoverPick.world, hoverPick.floorZ) : null;

  return (
    <div className={styles.hud} data-testid="laser-tools-hud">
      {/* Compact live telemetry readout bar (top-center) */}
      <div className={styles.readout} role="status" aria-live="polite">
        {onOpenPlan && (
          <button
            type="button"
            className={styles.planBtn}
            onClick={onOpenPlan}
            aria-label="Kat planını aç ve oda değiştir"
            title="Kat planı"
          >
            <Map size={13} />
            D{room.unit} · {room.label}
          </button>
        )}

        {liveMeasurePreview ? (
          <>
            <span className={styles.readoutDim}>
              Mesafe {liveMeasurePreview.summary}
            </span>
            <span className={styles.readoutMuted}>·</span>
            <span>{liveMeasurePreview.detail}</span>
          </>
        ) : hoverPick && hoverElev ? (
          <>
            <span>{hoverPick.objectLabel ?? SURFACE_LABELS[hoverPick.surface]}</span>
            <span className={styles.readoutMuted}>·</span>
            <span className={styles.readoutAccent}>{hoverElev.label}</span>
          </>
        ) : (
          <span className={styles.readoutMuted}>
            {feedback ||
              "Yüzeye tıklayın · Sürükleyerek bakın · WASD ile yürüyün"}
          </span>
        )}

        {livePin && (
          <button
            type="button"
            className={styles.pinQuickBtn}
            onClick={pinFromLiveLaser}
          >
            <Pin size={13} />
            Lazerden sabitle
          </button>
        )}
      </div>

      {/* Collapsible Saved Measurements / Notes Drawer */}
      {drawerOpen && (
        <aside className={styles.drawer} aria-label="Ölçüm ve işaret kayıtları">
          <div className={styles.drawerHead}>
            <strong>
              Kayıtlar · {drawerScope === "all" ? `Tümü (${store.items.length})` : `D${room.unit} (${unitItems.length})`}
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

          <div className={styles.drawerTabs} role="tablist" aria-label="Kayıt kapsamı">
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
              D{room.unit} ({unitItems.length})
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
              Tüm daireler ({store.items.length})
            </button>
          </div>

          <div className={styles.drawerBody}>
            {visibleDrawerItems.length === 0 ? (
              <p className={styles.emptyState}>
                {drawerScope === "all"
                  ? "Henüz hiçbir dairede kayıtlı ölçüm, kot veya not yok."
                  : `D${room.unit} dairesinde henüz ölçüm, kot veya not yok. Alttaki araçlardan birini seçip duvar, tavan, zemin veya eşyalara tıklayın.`}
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
                      {item.code}
                    </span>
                    <span className={styles.cardMeta}>
                      {drawerScope === "all" ? `D${item.unit} · ` : ""}
                      {item.roomLabel} ·{" "}
                      {item.objectLabel ?? SURFACE_LABELS[item.surface]} · Kot +
                      {formatCm(item.elevationCm)} cm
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
                        className={styles.textInput}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveInlineEdit(item.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        aria-label="Not metnini düzenle"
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
                    item.text && <div className={styles.cardText}>{item.text}</div>
                  )}

                  <div className={styles.cardBtns}>
                    <button
                      type="button"
                      className={styles.miniBtn}
                      onClick={() => focusItem(item)}
                    >
                      Odaya git
                    </button>
                    <button
                      type="button"
                      className={styles.miniBtn}
                      onClick={() => {
                        setEditingId(item.id);
                        setEditingText(item.text);
                      }}
                    >
                      Düzenle
                    </button>
                    <button
                      type="button"
                      className={`${styles.miniBtn} ${item.status === "done" ? styles.miniBtnDone : ""}`}
                      onClick={() => toggleDone(item.id)}
                    >
                      <Check />
                      {item.status === "done" ? "Tamamlandı" : "Açık"}
                    </button>
                    <button
                      type="button"
                      className={`${styles.miniBtn} ${styles.miniBtnDanger}`}
                      onClick={() => removeItem(item.id)}
                      aria-label={`${item.code} kaydını sil`}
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

      {/* Unified Bottom Architectural Engineering Dock */}
      <section className={styles.dock} aria-label="3B Lazer ve Ölçüm Araçları">
        {/* Contextual sub-controls row */}
        {tool === "level" && (
          <div className={styles.subRow}>
            {(
              [
                ["off", "Kapalı"],
                ["horizontal", "Yatay 360°"],
                ["vertical", "Dikey 360°"],
                ["cross", "Çapraz 360°"],
              ] as Array<[LevelLaserMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                aria-pressed={levelMode === m}
                className={`${styles.chipBtn} ${levelMode === m ? styles.chipBtnActive : ""}`}
                onClick={() => activateLevelLaser(m)}
              >
                {label}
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
                  background: levelColor === "green" ? "#4ade80" : "#fb7185",
                }}
              />
              {levelColor === "green" ? "Yeşil" : "Kırmızı"}
            </button>

            <div className={styles.sliderWrap}>
              <button
                type="button"
                className={styles.miniBtn}
                onClick={() => nudgeLevelKot(-5)}
                aria-label="Kot 5 cm azalt"
              >
                <Minus />
              </button>
              <input
                type="range"
                min={0}
                max={275}
                step={1}
                value={Math.round(levelKotCm)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setLevelKotPreset(val);
                }}
                className={styles.slider}
                aria-label="360° Lazer yerden yüksekliği (cm)"
              />
              <button
                type="button"
                className={styles.miniBtn}
                onClick={() => nudgeLevelKot(5)}
                aria-label="Kot 5 cm artır"
              >
                <Plus />
              </button>
              <span
                className={`${styles.kotValue} ${levelColor === "red" ? styles.kotValueRed : ""}`}
                data-testid="level-kot-readout"
              >
                +{formatCm(levelKotCm)} cm
              </span>
            </div>

            {LEVEL_PRESETS_CM.map((p) => (
              <button
                key={p.cm}
                type="button"
                className={`${styles.chipBtn} ${Math.abs(levelKotCm - p.cm) < 0.6 && levelMode !== "off" ? styles.chipBtnActive : ""}`}
                title={p.desc}
                onClick={() => setLevelKotPreset(p.cm)}
              >
                {p.label}
              </button>
            ))}

            <button
              type="button"
              className={styles.chipBtn}
              onClick={recenterLevelHere}
              title="360° lazer cihazını şu anki kameraya kur"
            >
              <LocateFixed size={13} />
              Buraya kur
            </button>

            <button
              type="button"
              className={styles.chipBtn}
              onClick={() => rotateLevelYaw(-15)}
              aria-label="Dikey lazeri 15 derece sola döndür"
            >
              -15°
            </button>

            <button
              type="button"
              className={styles.chipBtn}
              onClick={() => rotateLevelYaw(15)}
              aria-label="Dikey lazeri 15 derece sağa döndür"
            >
              +15°
            </button>

            <button
              type="button"
              className={styles.chipBtn}
              onClick={() => rotateLevelYaw(90)}
              aria-label="Dikey lazeri 90 derece döndür"
            >
              <RotateCw size={13} />
              90°
            </button>
          </div>
        )}

        {tool === "note" && (
          <div className={styles.subRow}>
            {(Object.keys(NOTE_CATEGORIES) as NoteCategory[]).map((cat) => {
              const meta = NOTE_CATEGORIES[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={noteCategory === cat}
                  className={`${styles.chipBtn} ${noteCategory === cat ? styles.chipBtnActive : ""}`}
                  onClick={() => setNoteCategory(cat)}
                >
                  <span
                    className={styles.swatch}
                    style={{ background: meta.color }}
                  />
                  {meta.label}
                </button>
              );
            })}
            <input
              type="text"
              className={styles.textInput}
              placeholder="Hata / talimat notu (ör. sıva çatlağı, priz kayacak)…"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={240}
              aria-label="Hata veya talimat notu"
            />
          </div>
        )}

        {tool === "draw" && (
          <div className={styles.subRow}>
            {DRAW_SHAPES.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={drawShape === s.id}
                className={`${styles.chipBtn} ${drawShape === s.id ? styles.chipBtnActive : ""}`}
                onClick={() => {
                  setDrawShape(s.id);
                  setDrawAnchor(null);
                }}
              >
                {s.id === "line" && <Minus size={13} />}
                {s.id === "arrow" && <MoveUpRight size={13} />}
                {s.id === "rect" && <Square size={13} />}
                {s.id === "circle" && <Circle size={13} />}
                {s.id === "pen" && <PenTool size={13} />}
                {s.label}
              </button>
            ))}
            <input
              type="text"
              className={styles.textInput}
              placeholder="Çizim açıklaması (isteğe bağlı)…"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={160}
              aria-label="Çizim açıklaması"
            />
          </div>
        )}

        {(tool === "measure" || tool === "kot" || tool === "laser") && (
          <div className={styles.subRow}>
            <span className={styles.statusHint}>
              {tool === "measure"
                ? measureAnchor
                  ? "2. noktaya tıklayın (Esc ile iptal)"
                  : "Aynı duvarda veya iki nokta arasında 3B mesafe ölçmek için 2 noktaya tıklayın."
                : tool === "kot"
                  ? "Duvar, kiriş, tavan veya eşyada yerden yüksekliği (kot) işaretlemek için tıklayın."
                  : "Lazer noktası bırakmak için herhangi bir yüzeye tıklayın, tek tıkla kalıcı işaret yapın."}
            </span>
            <input
              type="text"
              className={styles.textInput}
              placeholder={
                tool === "measure"
                  ? "Ölçü etiketi (ör. TV duvarı genişliği)…"
                  : "Etiket / not (isteğe bağlı)…"
              }
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={160}
              aria-label="Ölçüm veya lazer notu"
            />
          </div>
        )}

        {/* Primary tool selector row */}
        <div className={styles.toolRow}>
          <div className={styles.toolGroup}>
            <button
              type="button"
              aria-pressed={tool === "level"}
              className={`${styles.toolBtn} ${tool === "level" ? styles.toolBtnActive : ""} ${
                levelMode !== "off" && tool !== "level"
                  ? levelColor === "green"
                    ? styles.toolBtnLevelOn
                    : styles.toolBtnLevelRed
                  : ""
              }`}
              onClick={() => {
                setTool("level");
                setMeasureAnchor(null);
                setDrawAnchor(null);
                if (levelMode === "off") activateLevelLaser("horizontal");
              }}
            >
              <Radar />
              360° Kot Lazeri
            </button>

            <button
              type="button"
              aria-pressed={tool === "measure"}
              className={`${styles.toolBtn} ${tool === "measure" ? styles.toolBtnActive : ""}`}
              onClick={() => {
                setTool("measure");
                setDrawAnchor(null);
              }}
            >
              <Ruler />
              Mesafe Ölç
            </button>

            <button
              type="button"
              aria-pressed={tool === "kot"}
              className={`${styles.toolBtn} ${tool === "kot" ? styles.toolBtnActive : ""}`}
              onClick={() => {
                setTool("kot");
                setMeasureAnchor(null);
                setDrawAnchor(null);
              }}
            >
              <ArrowUpDown />
              Yükseklik (Kot)
            </button>

            <button
              type="button"
              aria-pressed={tool === "note"}
              className={`${styles.toolBtn} ${tool === "note" ? styles.toolBtnActive : ""}`}
              onClick={() => {
                setTool("note");
                setMeasureAnchor(null);
                setDrawAnchor(null);
              }}
            >
              <StickyNote />
              Hata / Not
            </button>

            <button
              type="button"
              aria-pressed={tool === "draw"}
              className={`${styles.toolBtn} ${tool === "draw" ? styles.toolBtnActive : ""}`}
              onClick={() => {
                setTool("draw");
                setMeasureAnchor(null);
              }}
            >
              <PenTool />
              Çizim
            </button>

            <button
              type="button"
              aria-pressed={tool === "laser"}
              className={`${styles.toolBtn} ${tool === "laser" ? styles.toolBtnActive : ""}`}
              onClick={() => {
                setTool("laser");
                setMeasureAnchor(null);
                setDrawAnchor(null);
              }}
            >
              <Crosshair />
              Lazer
            </button>
          </div>

          <div className={styles.toolGroup}>
            <button
              type="button"
              aria-pressed={drawerOpen}
              className={`${styles.toolBtn} ${drawerOpen ? styles.toolBtnActive : ""}`}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              <ListChecks />
              Kayıtlar
              <span className={styles.countBadge}>{unitItems.length}</span>
            </button>

            <button
              type="button"
              className={styles.closeBtn}
              onClick={() => {
                setHoverPick(null);
                setMeasureAnchor(null);
                setDrawAnchor(null);
                engineRef.current?.setPreview(null);
                onClose();
              }}
              aria-label="Lazer ve ölçüm araçlarını kapat"
            >
              <X size={15} />
              Kapat
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
