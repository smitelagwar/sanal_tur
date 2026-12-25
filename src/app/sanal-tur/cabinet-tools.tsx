"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MutableRefObject,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  List,
  Map as MapIcon,
  Move,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import type { Room, Tour } from "./tour";
import {
  CabinetEngine,
  getCabinetBasis,
  type SmartPlacementResult,
} from "./cabinet-engine";
import { CabinetThumb } from "./cabinet-thumb";
import {
  APPLIANCE_FINISHES,
  CABINET_FINISHES,
  TURKISH_CATALOG,
  getPreset,
  type CatalogCategory,
  type CatalogPreset,
  type DimensionRange,
  type DoorStyle,
  type FinishId,
} from "@/lib/sanal-tur/cabinet-catalog";
import {
  computeCabinetPlan,
  createEmptyCabinetStore,
  evaluateFitCheck,
  parseCabinetStore,
  serializeCabinetStore,
  type CabinetStore,
  type ClearanceProbe,
  type PlacedCabinet,
} from "@/lib/sanal-tur/cabinet-parametric";
import { rotateNormalQuarterTurns } from "@/lib/sanal-tur/cabinet-interaction";
import type { CabinetBridge } from "@/lib/sanal-tur/cabinet-bridge";
import { playFpsSound } from "@/lib/sanal-tur/fps-audio";
import {
  tourExportFilename,
  tourStorageKey,
} from "@/lib/sanal-tur/tour-pack";
import styles from "./cabinet-tools.module.css";

function unitShort(unit: number): string {
  return unit > 0 ? `D${unit}` : "Ortak";
}

function makeCabinetId(): string {
  return `cab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function clampDim(val: number, range: DimensionRange): number {
  const clamped = Math.max(range.min, Math.min(range.max, val));
  return Math.round(clamped / range.step) * range.step;
}

export type CabinetFpsHudState = {
  armedLabel: string | null;
  moving: boolean;
  selectedLabel: string | null;
  count: number;
};

type PlacementSession =
  | { kind: "preset"; presetId: string }
  | { kind: "move"; cabinetId: string }
  | { kind: "duplicate"; source: PlacedCabinet };

export function CabinetTools({
  projectSlug = "mustafa-selvi",
  app,
  canvas,
  room,
  rooms,
  open,
  onClose,
  onOpenPlan,
  fpsLocked = false,
  onHudStateChange,
  bridgeRef,
}: {
  projectSlug?: string;
  app: Tour;
  canvas: HTMLCanvasElement;
  room: Room;
  rooms: Room[];
  open: boolean;
  onClose: () => void;
  onOpenPlan: () => void;
  fpsLocked?: boolean;
  onRequestFpsLock?: () => void;
  onHudStateChange?: (state: CabinetFpsHudState) => void;
  bridgeRef?: MutableRefObject<CabinetBridge | null>;
}) {
  const storageKey = tourStorageKey(projectSlug, "cabinets");
  const engineRef = useRef<CabinetEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [store, setStore] = useState<CabinetStore>(() => {
    if (typeof window === "undefined") return createEmptyCabinetStore();
    try {
      return parseCabinetStore(window.localStorage.getItem(storageKey));
    } catch {
      return createEmptyCabinetStore();
    }
  });
  const [undoStack, setUndoStack] = useState<CabinetStore[]>([]);
  const [category, setCategory] = useState<CatalogCategory>("cabinet");
  const [searchQuery, setSearchQuery] = useState("");
  const [placement, setPlacement] = useState<PlacementSession | null>(null);
  const [yawTurns, setYawTurns] = useState(0);
  const [ghostState, setGhostState] = useState<SmartPlacementResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"dims" | "style">("dims");
  const [inspectInterior, setInspectInterior] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerScope, setDrawerScope] = useState<"unit" | "all">("unit");
  const [confirmClear, setConfirmClear] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [selectedProbe, setSelectedProbe] = useState<ClearanceProbe | null>(null);

  const storeRef = useRef(store);
  const undoStackRef = useRef(undoStack);
  const roomRef = useRef(room);
  const ghostStateRef = useRef<SmartPlacementResult | null>(null);
  const lastAimClientRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);
  useEffect(() => {
    undoStackRef.current = undoStack;
  }, [undoStack]);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  useEffect(() => {
    ghostStateRef.current = ghostState;
  }, [ghostState]);

  // Persist to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, serializeCabinetStore(store));
    } catch {
      // ignore storage quota errors
    }
  }, [storageKey, store]);

  // Mount Three.js CabinetEngine once per Tour lifecycle (keeps placed cabinets visible even when HUD closes!)
  useEffect(() => {
    const engine = new CabinetEngine(app, canvas);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [app, canvas]);

  // Invalidate architectural mesh cache whenever tool opens or user switches apartments
  useEffect(() => {
    if (open) {
      engineRef.current?.invalidateCache();
    } else {
      engineRef.current?.clearGhost();
    }
  }, [open, room.unit]);

  // Build active ghost template for preset / move / duplicate
  const activePlacementTemplate = useMemo<
    Omit<PlacedCabinet, "anchor" | "normal" | "floorZ"> | null
  >(() => {
    if (!placement) return null;
    if (placement.kind === "preset") {
      const preset = getPreset(placement.presetId);
      return {
        id: "__ghost__",
        presetId: preset.id,
        label: preset.shortName,
        unit: room.unit,
        roomId: room.id,
        roomLabel: room.label,
        widthCm: preset.widthCm,
        depthCm: preset.depthCm,
        heightCm: preset.heightCm,
        elevationCm: preset.elevationCm,
        finish: preset.defaultFinish,
        doorStyle: preset.defaultDoorStyle ?? "hinged",
        createdAt: "",
      };
    }
    if (placement.kind === "duplicate") {
      const src = placement.source;
      return {
        id: "__ghost__",
        presetId: src.presetId,
        label: src.label,
        unit: room.unit,
        roomId: room.id,
        roomLabel: room.label,
        widthCm: src.widthCm,
        depthCm: src.depthCm,
        heightCm: src.heightCm,
        elevationCm: src.elevationCm,
        finish: src.finish,
        doorStyle: src.doorStyle,
        createdAt: "",
      };
    }
    const existing = store.items.find((it) => it.id === placement.cabinetId);
    if (!existing) return null;
    return {
      id: existing.id,
      presetId: existing.presetId,
      label: existing.label,
      unit: room.unit,
      roomId: room.id,
      roomLabel: room.label,
      widthCm: existing.widthCm,
      depthCm: existing.depthCm,
      heightCm: existing.heightCm,
      elevationCm: existing.elevationCm,
      finish: existing.finish,
      doorStyle: existing.doorStyle,
      createdAt: existing.createdAt,
    };
  }, [placement, room.id, room.label, room.unit, store.items]);

  // Sync 3D geometry & live clearance probe whenever items, active unit, selection, or inspect toggle changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    // Hide the original mesh while moving it so the live 3D ghost isn't colliding with itself
    const movingHiddenId =
      open && placement?.kind === "move" ? placement.cabinetId : null;
    const renderItems = movingHiddenId
      ? store.items.filter((it) => it.id !== movingHiddenId)
      : store.items;
    const probe = engine.sync(
      renderItems,
      room.unit,
      movingHiddenId ? null : selectedId,
      inspectInterior,
      open && !placement,
    );
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setSelectedProbe(probe);
    });
    return () => {
      cancelled = true;
    };
  }, [store.items, room.unit, selectedId, inspectInterior, open, placement]);

  const commitStore = useCallback((updater: (prev: CabinetStore) => CabinetStore) => {
    const prev = storeRef.current;
    const next = updater(prev);
    storeRef.current = next;
    setStore(next);
    setUndoStack((u) => {
      const updated = [...u.slice(-24), prev];
      undoStackRef.current = updated;
      return updated;
    });
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const last = stack[stack.length - 1];
    const remaining = stack.slice(0, -1);
    undoStackRef.current = remaining;
    storeRef.current = last;
    setUndoStack(remaining);
    setStore(last);
    setStatusMessage("Son işlem geri alındı.");
  }, []);

  const cancelPlacement = useCallback(() => {
    setPlacement(null);
    setYawTurns(0);
    setGhostState(null);
    ghostStateRef.current = null;
    lastAimClientRef.current = null;
    engineRef.current?.clearGhost();
  }, []);

  const handleClose = useCallback(() => {
    cancelPlacement();
    setDrawerOpen(false);
    setConfirmClear(false);
    onClose();
  }, [cancelPlacement, onClose]);

  // Expose unified CabinetBridge to EditorBar / FpsBuilderEngine so placed cabinets
  // work identically to native apartment furniture in `1 Taşı`, `2 Kopyala`, `3 Sil`, and mobile tap!
  useEffect(() => {
    if (!bridgeRef) return;
    bridgeRef.current = {
      getUnitCabinets: (unit: number) =>
        storeRef.current.items.filter((it) => it.unit === unit),
      getCabinetById: (id: string) =>
        storeRef.current.items.find((it) => it.id === id) ?? null,
      deleteCabinet: (id: string) => {
        const target = storeRef.current.items.find((it) => it.id === id);
        if (!target) return { ok: false, label: "" };
        commitStore((prev) => ({
          ...prev,
          items: prev.items.filter((it) => it.id !== id),
        }));
        setSelectedId((cur) => (cur === id ? null : cur));
        setPlacement((cur) =>
          cur?.kind === "move" && cur.cabinetId === id ? null : cur,
        );
        return {
          ok: true,
          label: target.label,
          undo: () => handleUndo(),
        };
      },
      rotateCabinet: (id: string, quarterTurns: number) => {
        const target = storeRef.current.items.find((it) => it.id === id);
        if (!target) return { ok: false, label: "" };
        const nextNormal = rotateNormalQuarterTurns(target.normal, quarterTurns);
        commitStore((prev) => ({
          ...prev,
          items: prev.items.map((it) =>
            it.id === id ? { ...it, normal: nextNormal } : it,
          ),
        }));
        return {
          ok: true,
          label: target.label,
          undo: () => handleUndo(),
        };
      },
      startMoveCabinet: (id: string) => {
        const target = storeRef.current.items.find((it) => it.id === id);
        if (!target) return false;
        setDrawerOpen(false);
        setSelectedId(id);
        setYawTurns(0);
        setGhostState(null);
        ghostStateRef.current = null;
        lastAimClientRef.current = null;
        setPlacement({ kind: "move", cabinetId: id });
        setStatusMessage(null);
        return true;
      },
      startDuplicateCabinet: (id: string) => {
        const target = storeRef.current.items.find((it) => it.id === id);
        if (!target) return false;
        setDrawerOpen(false);
        setYawTurns(0);
        setGhostState(null);
        ghostStateRef.current = null;
        lastAimClientRef.current = null;
        setPlacement({ kind: "duplicate", source: target });
        setStatusMessage(null);
        return true;
      },
      openInspectorForCabinet: (id: string) => {
        const target = storeRef.current.items.find((it) => it.id === id);
        if (!target) return false;
        setDrawerOpen(false);
        setPlacement(null);
        setYawTurns(0);
        setGhostState(null);
        ghostStateRef.current = null;
        engineRef.current?.clearGhost();
        setSelectedId(id);
        setInspectorTab("dims");
        setStatusMessage(null);
        return true;
      },
    };
    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef, commitStore, handleUndo]);

  useEffect(() => {
    if (!onHudStateChange) return;
    const armedLabel =
      placement?.kind === "preset"
        ? (() => {
            const p = getPreset(placement.presetId);
            return `${p.shortName} (${p.widthCm}×${p.depthCm} cm)`;
          })()
        : placement?.kind === "duplicate"
          ? `${placement.source.label} kopyası`
          : null;
    const selItem = selectedId
      ? store.items.find((it) => it.id === selectedId && it.unit === room.unit) ?? null
      : null;
    onHudStateChange({
      armedLabel,
      moving: placement?.kind === "move",
      selectedLabel: selItem
        ? `${selItem.label} (${selItem.widthCm}×${selItem.depthCm}×${selItem.heightCm} cm)`
        : null,
      count: store.items.filter((it) => it.unit === room.unit).length,
    });
  }, [onHudStateChange, placement, selectedId, store.items, room.unit]);

  // Sample & render live 3D ghost at a screen point (or viewport center)
  const sampleGhostAt = useCallback(
    (clientX: number, clientY: number): SmartPlacementResult | null => {
      const engine = engineRef.current;
      if (!engine || !activePlacementTemplate) return null;
      const res = engine.pickWallSmart(
        clientX,
        clientY,
        activePlacementTemplate,
        yawTurns,
      );
      if (res) {
        engine.updateGhost(res.draft, res.probe);
        ghostStateRef.current = res;
        setGhostState(res);
      }
      return res;
    },
    [activePlacementTemplate, yawTurns],
  );

  // Commit the active 3D ghost into store (with optional Shift multi-place stamping!)
  const commitGhostPlacement = useCallback(
    (explicitResult?: SmartPlacementResult | null, keepStamping = false) => {
      if (!placement) return false;
      let res = explicitResult ?? ghostStateRef.current;
      if (!res) {
        const r = canvas.getBoundingClientRect();
        res = sampleGhostAt(r.left + r.width / 2, r.top + r.height / 2);
      }
      if (!res) {
        setStatusMessage("Duvar veya zemin yüzeyi algılanamadı — kamerayı duvara çevirin.");
        playFpsSound("invalid");
        return false;
      }

      const curRoom = roomRef.current;
      if (placement.kind === "move") {
        const targetId = placement.cabinetId;
        commitStore((prev) => ({
          ...prev,
          items: prev.items.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  anchor: res!.pick.anchor,
                  normal: res!.pick.normal,
                  floorZ: res!.pick.floorZ,
                  roomId: curRoom.id,
                  roomLabel: curRoom.label,
                  unit: curRoom.unit,
                }
              : it,
          ),
        }));
        cancelPlacement();
        setSelectedId(targetId);
        setStatusMessage(null);
        playFpsSound("place");
        return true;
      }

      const newItem: PlacedCabinet = {
        ...res.draft,
        id: makeCabinetId(),
        unit: curRoom.unit,
        roomId: curRoom.id,
        roomLabel: curRoom.label,
        anchor: res.pick.anchor,
        normal: res.pick.normal,
        floorZ: res.pick.floorZ,
        createdAt: new Date().toISOString(),
      };
      commitStore((prev) => ({
        ...prev,
        items: [...prev.items, newItem],
      }));
      playFpsSound("place");
      if (keepStamping) {
        setSelectedId(newItem.id);
        setStatusMessage(`${newItem.label} yerleştirildi — bir sonraki için tekrar tıklayın.`);
      } else {
        cancelPlacement();
        setSelectedId(newItem.id);
        setInspectorTab("dims");
        setStatusMessage(null);
      }
      return true;
    },
    [placement, canvas, sampleGhostAt, commitStore, cancelPlacement],
  );

  // Live 3D ghost tracking loop:
  // - Immediately spawns ghost at screen center when entering placement mode
  // - Tracks mouse cursor smoothly on desktop (unlocked)
  // - Tracks camera center smoothly when aiming on mobile OR FPS pointer lock!
  useEffect(() => {
    if (!open || !placement || !activePlacementTemplate) {
      engineRef.current?.clearGhost();
      return;
    }

    const r = canvas.getBoundingClientRect();
    const engine = engineRef.current;
    if (lastAimClientRef.current) {
      sampleGhostAt(lastAimClientRef.current.x, lastAimClientRef.current.y);
    } else if (engine) {
      // Probe screen center + horizontal offsets so initial ghost snaps to the closest visible
      // wall in the user's current room rather than shooting through an open doorway into another room!
      const { camera } = app.projection();
      const offsets = [0, 0.24, -0.24, 0.36, -0.36];
      const targetY = r.top + r.height * 0.42;
      let bestX = r.left + r.width * 0.5;
      let bestScore = -Infinity;
      for (const frac of offsets) {
        const cx = r.left + r.width * (0.5 + frac);
        const res = engine.pickWallSmart(cx, targetY, activePlacementTemplate, yawTurns);
        if (!res) continue;
        const ev = evaluateFitCheck(res.draft, res.probe);
        const dist = Math.hypot(
          res.draft.anchor[0] - camera.position.x,
          res.draft.anchor[1] - camera.position.y,
        );
        // Penalize distant through-doorway hits & big corner slides that could tuck behind a wall
        const statusScore = ev.status === "ok" ? 55 : ev.status === "tight" ? 35 : 15;
        const wallBonus = res.pick.kind === "wall" ? 40 : 0;
        const distPenalty = dist * 28;
        const shiftPenalty = res.shiftedCm * 0.35;
        const score = statusScore + wallBonus - distPenalty - shiftPenalty;
        if (score > bestScore) {
          bestScore = score;
          bestX = cx;
        }
      }
      lastAimClientRef.current = { x: bestX, y: targetY };
      sampleGhostAt(bestX, targetY);
    } else {
      sampleGhostAt(r.left + r.width / 2, r.top + r.height / 2);
    }

    let rafPending = false;
    let pendingPt: { x: number; y: number } | null = null;
    const scheduleAim = (x: number, y: number) => {
      lastAimClientRef.current = { x, y };
      pendingPt = { x, y };
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        if (pendingPt) {
          sampleGhostAt(pendingPt.x, pendingPt.y);
          pendingPt = null;
        }
      });
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (document.pointerLockElement === canvas) {
        const rect = canvas.getBoundingClientRect();
        scheduleAim(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return;
      }
      scheduleAim(e.clientX, e.clientY);
    };

    // Camera-movement poll for mobile swipe-aiming & FPS WASD/look aiming
    let lastCamSig = "";
    const camTimer = window.setInterval(() => {
      const { camera } = app.projection();
      const sig = `${camera.position.x.toFixed(2)},${camera.position.y.toFixed(2)},${camera.quaternion.x.toFixed(2)},${camera.quaternion.y.toFixed(2)},${camera.quaternion.z.toFixed(2)}`;
      if (sig === lastCamSig) return;
      lastCamSig = sig;
      const isCoarse =
        typeof window !== "undefined" &&
        (window.innerWidth < 768 || window.matchMedia?.("(pointer: coarse)").matches);
      if (document.pointerLockElement === canvas || isCoarse) {
        const rect = canvas.getBoundingClientRect();
        scheduleAim(rect.left + rect.width / 2, rect.top + rect.height / 2);
      } else if (lastAimClientRef.current) {
        scheduleAim(lastAimClientRef.current.x, lastAimClientRef.current.y);
      }
    }, 110);

    canvas.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.clearInterval(camTimer);
      canvas.removeEventListener("pointermove", onMove);
    };
  }, [open, placement, activePlacementTemplate, app, canvas, sampleGhostAt]);

  // Keyboard shortcuts when Dolap HUD is open (Esc, Q/R rotate ghost or selected, E/Enter place, Ctrl+Z undo, Del delete)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (placement) cancelPlacement();
        else if (drawerOpen) setDrawerOpen(false);
        else handleClose();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopImmediatePropagation();
        handleUndo();
        playFpsSound("undo");
        return;
      }

      if (placement) {
        if (!e.repeat && (e.code === "KeyQ" || e.code === "KeyR")) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setYawTurns((t) => (t + (e.code === "KeyQ" ? 3 : 1)) % 4);
          playFpsSound("rotate");
          return;
        }
        if (!e.repeat && (e.code === "KeyE" || e.code === "Enter")) {
          e.preventDefault();
          e.stopImmediatePropagation();
          commitGhostPlacement(ghostStateRef.current, e.shiftKey);
          return;
        }
      }

      if (!e.repeat && (e.key === "Delete" || e.key === "Backspace") && selectedId && !placement) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const delId = selectedId;
        commitStore((prev) => ({
          ...prev,
          items: prev.items.filter((it) => it.id !== delId),
        }));
        setSelectedId(null);
        setStatusMessage("Öğe silindi.");
        playFpsSound("delete");
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    open,
    placement,
    drawerOpen,
    selectedId,
    cancelPlacement,
    handleClose,
    handleUndo,
    commitGhostPlacement,
    commitStore,
  ]);

  // Canvas pointer handler when Dolap mode is open:
  // - Desktop mouse click while placing -> drops cabinet cleanly at ghost position!
  // - Mobile tap while placing -> moves ghost right onto the tapped wall (or if tapping same spot, places!)
  // - Right-click while placing -> cancels cleanly!
  // - When not placing -> tapping any placed cabinet selects it in the inspector!
  useEffect(() => {
    if (!open) return;
    let downPos: {
      id: number;
      x: number;
      y: number;
      at: number;
      pointerType: string;
    } | null = null;

    const onDown = (e: PointerEvent) => {
      if (e.button === 2 && placement) {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelPlacement();
        playFpsSound("tool");
        return;
      }
      if (e.button !== 0) return;
      if (document.pointerLockElement === canvas) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (placement) {
          const picked = sampleGhostAt(cx, cy);
          commitGhostPlacement(picked, e.shiftKey);
        } else {
          const hitId = engineRef.current?.pickPlacedCabinetAt(cx, cy);
          if (hitId) {
            setSelectedId(hitId);
            setStatusMessage(null);
          }
        }
        return;
      }
      downPos = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        at: performance.now(),
        pointerType: e.pointerType,
      };
    };

    const onUp = (e: PointerEvent) => {
      const down = downPos;
      downPos = null;
      if (!down || down.id !== e.pointerId || e.button !== 0) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const dt = performance.now() - down.at;
      const maxDist = down.pointerType === "touch" ? 14 : 8;
      if (dist > maxDist || dt > 480) return;

      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore capture release error
      }
      canvas.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: e.pointerId }));
      e.stopImmediatePropagation();
      e.preventDefault();

      if (placement) {
        const picked = sampleGhostAt(e.clientX, e.clientY);
        if (down.pointerType === "touch") {
          // On touchscreens, tapping a wall moves the 3D ghost right there so the user can inspect it
          // and tap the green "Yerleştir" button (zero accidental misplaced drops!)
          playFpsSound("tool");
        } else {
          commitGhostPlacement(picked, e.shiftKey);
        }
        return;
      }

      const hitId = engineRef.current?.pickPlacedCabinetAt(e.clientX, e.clientY);
      if (hitId) {
        setSelectedId(hitId);
        setStatusMessage(null);
        playFpsSound("tool");
      }
    };

    const onContext = (e: MouseEvent) => {
      if (placement) e.preventDefault();
    };

    const onCancel = () => {
      downPos = null;
    };

    canvas.addEventListener("pointerdown", onDown, true);
    canvas.addEventListener("pointerup", onUp, true);
    canvas.addEventListener("pointercancel", onCancel, true);
    canvas.addEventListener("lostpointercapture", onCancel, true);
    canvas.addEventListener("contextmenu", onContext, true);
    return () => {
      canvas.removeEventListener("pointerdown", onDown, true);
      canvas.removeEventListener("pointerup", onUp, true);
      canvas.removeEventListener("pointercancel", onCancel, true);
      canvas.removeEventListener("lostpointercapture", onCancel, true);
      canvas.removeEventListener("contextmenu", onContext, true);
    };
  }, [open, canvas, placement, sampleGhostAt, commitGhostPlacement, cancelPlacement]);

  const selectedItem = useMemo(
    () => store.items.find((it) => it.id === selectedId && it.unit === room.unit) ?? null,
    [store.items, selectedId, room.unit],
  );

  const selectedPreset = useMemo(
    () => (selectedItem ? getPreset(selectedItem.presetId) : null),
    [selectedItem],
  );

  const selectedPlan = useMemo(
    () => (selectedItem ? computeCabinetPlan(selectedItem) : null),
    [selectedItem],
  );

  const selectedFit = useMemo(
    () =>
      selectedItem && selectedProbe
        ? evaluateFitCheck(selectedItem, selectedProbe)
        : null,
    [selectedItem, selectedProbe],
  );

  const ghostFit = useMemo(
    () =>
      ghostState
        ? evaluateFitCheck(ghostState.draft, ghostState.probe)
        : null,
    [ghostState],
  );

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase("tr-TR");
    if (q) {
      return TURKISH_CATALOG.filter(
        (p) =>
          p.name.toLocaleLowerCase("tr-TR").includes(q) ||
          p.shortName.toLocaleLowerCase("tr-TR").includes(q) ||
          p.brandNote.toLocaleLowerCase("tr-TR").includes(q),
      );
    }
    return TURKISH_CATALOG.filter((p) => p.category === category);
  }, [category, searchQuery]);

  const unitItems = useMemo(
    () => store.items.filter((it) => it.unit === room.unit),
    [store.items, room.unit],
  );

  const drawerItems = drawerScope === "unit" ? unitItems : store.items;

  // Snapshot undo once at start of a slider drag so dragging is smooth without filling undo stack
  const dragUndoPushedRef = useRef(false);
  const beginSliderDrag = useCallback(() => {
    dragUndoPushedRef.current = false;
  }, []);

  const updateSelectedLive = useCallback(
    (patch: Partial<PlacedCabinet>, recordUndo = false) => {
      if (!selectedItem) return;
      if (recordUndo) {
        commitStore((prev) => ({
          ...prev,
          items: prev.items.map((it) =>
            it.id === selectedItem.id ? { ...it, ...patch } : it,
          ),
        }));
      } else {
        const prev = storeRef.current;
        if (!dragUndoPushedRef.current) {
          dragUndoPushedRef.current = true;
          setUndoStack((u) => {
            const updated = [...u.slice(-24), prev];
            undoStackRef.current = updated;
            return updated;
          });
        }
        const next: CabinetStore = {
          ...prev,
          items: prev.items.map((it) =>
            it.id === selectedItem.id ? { ...it, ...patch } : it,
          ),
        };
        storeRef.current = next;
        setStore(next);
      }
      setStatusMessage(null);
    },
    [selectedItem, commitStore],
  );

  const nudgeSelected = (dir: "left" | "right", cm = 10) => {
    if (!selectedItem) return;
    const basis = getCabinetBasis(selectedItem.normal);
    const vec = dir === "left" ? basis.viewerLeft : basis.viewerRight;
    const distM = cm / 100;
    updateSelectedLive(
      {
        anchor: [
          selectedItem.anchor[0] + vec[0] * distM,
          selectedItem.anchor[1] + vec[1] * distM,
          selectedItem.anchor[2],
        ],
      },
      true,
    );
  };

  const rotateSelected90 = () => {
    if (!selectedItem) return;
    const nextNormal = rotateNormalQuarterTurns(selectedItem.normal, 1);
    updateSelectedLive({ normal: nextNormal }, true);
    playFpsSound("rotate");
  };

  const duplicateSelected = () => {
    if (!selectedItem) return;
    setYawTurns(0);
    setGhostState(null);
    ghostStateRef.current = null;
    lastAimClientRef.current = null;
    setPlacement({ kind: "duplicate", source: selectedItem });
    playFpsSound("copy");
  };

  const deleteCabinet = (id: string) => {
    commitStore((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== id),
    }));
    if (selectedId === id) setSelectedId(null);
    if (placement?.kind === "move" && placement.cabinetId === id) {
      cancelPlacement();
    }
    setStatusMessage("Öğe silindi.");
    playFpsSound("delete");
  };

  const handleExportJson = () => {
    const blob = new Blob([serializeCabinetStore(store)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = tourExportFilename(
      projectSlug,
      `dolaplar-${new Date().toISOString().slice(0, 10)}`,
      "json",
    );
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage("Dolap listesi JSON olarak indirildi.");
  };

  const handleImportJson = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCabinetStore(String(reader.result ?? ""));
      if (parsed.items.length === 0) {
        setStatusMessage("Dosyada geçerli dolap kaydı bulunamadı.");
        return;
      }
      commitStore(() => parsed);
      setStatusMessage(`${parsed.items.length} kayıt yüklendi.`);
    };
    reader.readAsText(file);
  };

  const jumpToRoom = (item: PlacedCabinet) => {
    const target = rooms.find((r) => r.id === item.roomId);
    if (target) void app.go(target);
    setSelectedId(item.id);
    setDrawerOpen(false);
  };

  const renderDimControl = (
    key: "widthCm" | "depthCm" | "heightCm" | "elevationCm",
    label: string,
    value: number,
    range: DimensionRange,
  ) => (
    <div key={key} className={styles.dimControl}>
      <div className={styles.dimTop}>
        <span className={styles.dimLabel}>{label}</span>
        <span className={styles.dimValue}>{value} cm</span>
      </div>
      <div className={styles.dimRow}>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label={`${label} azalt`}
          onClick={() => updateSelectedLive({ [key]: clampDim(value - range.step, range) }, true)}
        >
          −
        </button>
        <input
          type="range"
          aria-label={label}
          className={styles.rangeInput}
          min={range.min}
          max={range.max}
          step={range.step}
          value={value}
          onPointerDown={beginSliderDrag}
          onChange={(e) =>
            updateSelectedLive({ [key]: clampDim(Number(e.target.value), range) }, false)
          }
        />
        <button
          type="button"
          className={styles.stepBtn}
          aria-label={`${label} artır`}
          onClick={() => updateSelectedLive({ [key]: clampDim(value + range.step, range) }, true)}
        >
          +
        </button>
      </div>
    </div>
  );

  if (!open) return null;

  // In true FPS pointer-lock mode, keep viewport unobstructed while aiming a live 3D ghost!
  if (fpsLocked) return null;

  const showGhostBar = !!placement && !!activePlacementTemplate;
  const showInspector =
    !showGhostBar && !!selectedItem && !!selectedPreset && !!selectedPlan;

  const formatClearanceCompact = (probe: ClearanceProbe | null) => {
    if (!probe) return "";
    const parts: string[] = [];
    if (probe.leftCm !== null && probe.leftCm <= 300) {
      parts.push(`Sol ${probe.leftCm >= 0 ? "+" : ""}${probe.leftCm}`);
    }
    if (probe.rightCm !== null && probe.rightCm <= 300) {
      parts.push(`Sağ ${probe.rightCm >= 0 ? "+" : ""}${probe.rightCm}`);
    }
    if (probe.topCm !== null) {
      const pfx = probe.beamAbove ? "Kiriş" : "Tavan";
      parts.push(`${pfx} ${probe.topCm >= 0 ? "+" : ""}${probe.topCm}`);
    }
    return parts.length ? `${parts.join(" · ")} cm` : "";
  };

  const clearanceText = formatClearanceCompact(selectedProbe);
  const ghostClearanceText = formatClearanceCompact(ghostState?.probe ?? null);

  const finishOptions =
    selectedPreset?.category === "cabinet" ? CABINET_FINISHES : APPLIANCE_FINISHES;

  return (
    <div className={styles.hud} data-testid="cabinet-hud">
      {/* Top context & live fit-check bar */}
      <div className={styles.topBar} role="status" aria-live="polite">
        <button
          type="button"
          className={styles.planBtn}
          onClick={onOpenPlan}
          title="Kat planından oda değiştir"
        >
          <MapIcon size={14} />
          <span>
            {unitShort(room.unit)} · {room.label}
          </span>
        </button>

        {showGhostBar ? (
          <div className={styles.statusCluster}>
            <span
              className={`${styles.statusDot} ${
                ghostFit?.status === "collision"
                  ? styles.statusCollision
                  : ghostFit?.status === "tight"
                    ? styles.statusTight
                    : styles.statusOk
              }`}
            />
            <span className={styles.statusText}>
              {ghostFit
                ? ghostFit.headline
                : "Duvara doğrultun ve Yerleştir’e basın"}
            </span>
            {ghostClearanceText && (
              <span className={styles.statusMetrics}>{ghostClearanceText}</span>
            )}
          </div>
        ) : selectedFit ? (
          <div className={styles.statusCluster}>
            <span
              className={`${styles.statusDot} ${
                selectedFit.status === "collision"
                  ? styles.statusCollision
                  : selectedFit.status === "tight"
                    ? styles.statusTight
                    : styles.statusOk
              }`}
            />
            <span className={styles.statusText}>{selectedFit.headline}</span>
            {clearanceText && <span className={styles.statusMetrics}>{clearanceText}</span>}
          </div>
        ) : (
          <span className={styles.statusText}>
            {statusMessage ?? "Model seçin — canlı 3B önizleme ile duvara yerleştirin."}
          </span>
        )}

        {undoStack.length > 0 && (
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => {
              handleUndo();
              playFpsSound("undo");
            }}
            title="Geri al (Ctrl+Z)"
          >
            <Undo2 size={14} />
            <span>Geri al</span>
          </button>
        )}
      </div>

      {/* Collapsible placed items drawer */}
      {drawerOpen && (
        <aside className={styles.drawer} aria-label="Yerleştirilen dolaplar ve cihazlar">
          <div className={styles.drawerHead}>
            <span className={styles.drawerTitle}>
              Yerleştirilenler ({store.items.length})
            </span>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label="Listeyi kapat"
              onClick={() => setDrawerOpen(false)}
            >
              <X size={15} />
            </button>
          </div>
          <div className={styles.scopeRow}>
            <button
              type="button"
              className={`${styles.tabBtn} ${drawerScope === "unit" ? styles.tabBtnActive : ""}`}
              onClick={() => setDrawerScope("unit")}
            >
              {unitShort(room.unit)} ({unitItems.length})
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${drawerScope === "all" ? styles.tabBtnActive : ""}`}
              onClick={() => setDrawerScope("all")}
            >
              Tümü ({store.items.length})
            </button>
          </div>
          <div className={styles.drawerList}>
            {drawerItems.length === 0 ? (
              <div className={styles.emptyList}>
                Bu dairede henüz yerleştirilmiş dolap veya cihaz yok.
              </div>
            ) : (
              drawerItems.map((it) => {
                const plan = computeCabinetPlan(it);
                const isSel = it.id === selectedId;
                return (
                  <div
                    key={it.id}
                    className={`${styles.listItem} ${isSel ? styles.listItemActive : ""}`}
                  >
                    <div className={styles.listItemRow}>
                      <div className={styles.listThumbBox}>
                        <CabinetThumb
                          presetId={it.presetId}
                          widthCm={it.widthCm}
                          depthCm={it.depthCm}
                          heightCm={it.heightCm}
                          finish={it.finish}
                          doorStyle={it.doorStyle}
                          width={54}
                          height={44}
                        />
                      </div>
                      <div className={styles.listItemBody}>
                        <div className={styles.listItemTop}>
                          <span className={styles.listItemName}>{it.label}</span>
                          <span className={styles.listItemDims}>
                            {it.widthCm}×{it.depthCm}×{it.heightCm} cm
                          </span>
                        </div>
                        <div className={styles.listItemMeta}>
                          {unitShort(it.unit)} · {it.roomLabel} · {plan.summary.label}
                        </div>
                      </div>
                    </div>
                    <div className={styles.listItemActions}>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={() => jumpToRoom(it)}
                      >
                        Odaya git
                      </button>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        aria-label={`${it.label} sil`}
                        onClick={() => deleteCabinet(it.id)}
                      >
                        <Trash2 size={13} />
                        <span>Sil</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className={styles.drawerFoot}>
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={handleExportJson}
              disabled={store.items.length === 0}
            >
              <Download size={13} />
              <span>JSON İndir</span>
            </button>
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} />
              <span>Yükle</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className={styles.srOnly}
              onChange={handleImportJson}
            />
            {store.items.length > 0 &&
              (confirmClear ? (
                <button
                  type="button"
                  className={styles.dangerBtn}
                  onClick={() => {
                    commitStore(() => createEmptyCabinetStore());
                    setSelectedId(null);
                    setConfirmClear(false);
                    setStatusMessage("Tüm dolaplar temizlendi.");
                    playFpsSound("delete");
                  }}
                >
                  Emin misiniz? Sil
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.dangerBtn}
                  onClick={() => setConfirmClear(true)}
                >
                  Temizle
                </button>
              ))}
          </div>
        </aside>
      )}

      {/* Bottom Surface: Slim Ghost Placement Bar OR Compact Parametric Inspector OR Visual Catalog */}
      <div className={styles.bottomWrap}>
        {showGhostBar && activePlacementTemplate ? (
          <div
            className={styles.ghostBar}
            data-testid="cabinet-ghost-bar"
            data-status={ghostFit?.status ?? "ok"}
          >
            <div className={styles.ghostHeader}>
              <div className={styles.ghostThumb}>
                <CabinetThumb
                  presetId={activePlacementTemplate.presetId}
                  widthCm={activePlacementTemplate.widthCm}
                  depthCm={activePlacementTemplate.depthCm}
                  heightCm={activePlacementTemplate.heightCm}
                  finish={activePlacementTemplate.finish}
                  doorStyle={activePlacementTemplate.doorStyle}
                  width={56}
                  height={44}
                />
              </div>
              <div className={styles.ghostMeta}>
                <strong className={styles.ghostTitle}>
                  {placement?.kind === "move"
                    ? `${activePlacementTemplate.label} taşınıyor`
                    : placement?.kind === "duplicate"
                      ? `${activePlacementTemplate.label} kopyası`
                      : activePlacementTemplate.label}
                </strong>
                <span className={styles.ghostSub}>
                  {activePlacementTemplate.widthCm}×{activePlacementTemplate.depthCm}×
                  {activePlacementTemplate.heightCm} cm · Duvara dokunun veya Yerleştir’e basın
                </span>
              </div>
            </div>
            <div className={styles.ghostActions}>
              <button
                type="button"
                className={styles.ghostCancelBtn}
                onClick={() => {
                  cancelPlacement();
                  playFpsSound("tool");
                }}
              >
                <X size={15} />
                <span>İptal</span>
              </button>
              <button
                type="button"
                className={styles.ghostRotateBtn}
                title="90° döndür (Q/R)"
                onClick={() => {
                  setYawTurns((t) => (t + 1) % 4);
                  playFpsSound("rotate");
                }}
              >
                <RotateCw size={15} />
                <span>90°</span>
              </button>
              <button
                type="button"
                className={styles.ghostConfirmBtn}
                data-testid="cabinet-place-confirm"
                onClick={() => commitGhostPlacement(ghostStateRef.current, false)}
              >
                <Check size={16} />
                <span>Yerleştir</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className={styles.dock}
            data-testid={showInspector ? "cabinet-inspector-dock" : "cabinet-catalog-dock"}
          >
            {showInspector ? (
              <>
                <div className={styles.dockHeader}>
                  <div className={styles.inspectorHeadLeft}>
                    <div className={styles.inspectorThumb}>
                      <CabinetThumb
                        presetId={selectedItem.presetId}
                        widthCm={selectedItem.widthCm}
                        depthCm={selectedItem.depthCm}
                        heightCm={selectedItem.heightCm}
                        finish={selectedItem.finish}
                        doorStyle={selectedItem.doorStyle}
                        width={56}
                        height={44}
                      />
                    </div>
                    <div className={styles.inspectorTitle}>
                      <span className={styles.inspectorName}>{selectedPreset.name}</span>
                      <span className={styles.anatomyText} data-testid="parametric-summary">
                        {selectedPlan.summary.label}
                      </span>
                    </div>
                  </div>
                  <div className={styles.headerRight}>
                    <button
                      type="button"
                      className={styles.primaryActionBtn}
                      onClick={() => {
                        setSelectedId(null);
                        cancelPlacement();
                      }}
                    >
                      <Plus size={14} />
                      <span>Model Ekle</span>
                    </button>
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      onClick={() => setDrawerOpen((v) => !v)}
                    >
                      <List size={14} />
                      <span>Liste ({store.items.length})</span>
                    </button>
                    <button
                      type="button"
                      className={styles.closeBtn}
                      aria-label="Dolap aracını kapat ve Eşya moduna dön"
                      onClick={handleClose}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {/* Mobile 2-tab switch so inspector stays compact and never covers the 3D cabinet */}
                <div className={styles.mobileInspectorTabs} role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === "dims"}
                    className={`${styles.tabBtn} ${
                      inspectorTab === "dims" ? styles.tabBtnActive : ""
                    }`}
                    onClick={() => setInspectorTab("dims")}
                  >
                    <SlidersHorizontal size={13} />
                    <span>Ölçüler</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === "style"}
                    className={`${styles.tabBtn} ${
                      inspectorTab === "style" ? styles.tabBtnActive : ""
                    }`}
                    onClick={() => setInspectorTab("style")}
                  >
                    <span>Renk & Kaydır</span>
                  </button>
                  {selectedPreset.hasInterior && (
                    <button
                      type="button"
                      className={`${styles.tabBtn} ${
                        inspectInterior ? styles.tabBtnActive : ""
                      }`}
                      aria-pressed={inspectInterior}
                      onClick={() => setInspectInterior((v) => !v)}
                    >
                      {inspectInterior ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>İçini Gör</span>
                    </button>
                  )}
                </div>

                <div
                  className={styles.slidersGrid}
                  data-mobile-hidden={inspectorTab !== "dims"}
                >
                  {renderDimControl(
                    "widthCm",
                    "Genişlik",
                    selectedItem.widthCm,
                    selectedPreset.widthRange,
                  )}
                  {renderDimControl(
                    "depthCm",
                    "Derinlik",
                    selectedItem.depthCm,
                    selectedPreset.depthRange,
                  )}
                  {renderDimControl(
                    "heightCm",
                    "Yükseklik",
                    selectedItem.heightCm,
                    selectedPreset.heightRange,
                  )}
                  {selectedPreset.elevationRange &&
                    renderDimControl(
                      "elevationCm",
                      "Yerden Kot",
                      selectedItem.elevationCm,
                      selectedPreset.elevationRange,
                    )}
                </div>

                <div
                  className={styles.stylePanel}
                  data-mobile-hidden={inspectorTab !== "style"}
                >
                  <div className={styles.swatches}>
                    <span className={styles.swatchLabel}>Yüzey:</span>
                    {finishOptions.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        title={f.label}
                        aria-label={f.label}
                        aria-pressed={selectedItem.finish === f.id}
                        className={`${styles.swatchBtn} ${
                          selectedItem.finish === f.id ? styles.swatchBtnActive : ""
                        }`}
                        style={{ backgroundColor: f.hex }}
                        onClick={() => updateSelectedLive({ finish: f.id as FinishId }, true)}
                      />
                    ))}
                  </div>

                  <div className={styles.styleExtras}>
                    {selectedPreset.hasInterior && (
                      <button
                        type="button"
                        className={`${styles.iconActionBtn} ${styles.desktopOnly} ${
                          inspectInterior ? styles.iconActionActive : ""
                        }`}
                        aria-pressed={inspectInterior}
                        onClick={() => setInspectInterior((v) => !v)}
                      >
                        {inspectInterior ? <EyeOff size={14} /> : <Eye size={14} />}
                        <span>İçini Gör</span>
                      </button>
                    )}
                    {selectedPreset.supportsSliding && (
                      <button
                        type="button"
                        className={`${styles.iconActionBtn} ${
                          selectedItem.doorStyle === "sliding" ? styles.iconActionActive : ""
                        }`}
                        onClick={() => {
                          const nextStyle: DoorStyle =
                            selectedItem.doorStyle === "sliding" ? "hinged" : "sliding";
                          updateSelectedLive({ doorStyle: nextStyle }, true);
                        }}
                      >
                        <span>
                          {selectedItem.doorStyle === "sliding" ? "Sürgülü" : "Menteşeli"}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      onClick={() => nudgeSelected("left", 10)}
                      title="Duvar boyunca 10 cm sola kaydır"
                    >
                      <ArrowLeft size={13} />
                      <span>10 cm</span>
                    </button>
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      onClick={() => nudgeSelected("right", 10)}
                      title="Duvar boyunca 10 cm sağa kaydır"
                    >
                      <span>10 cm</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </div>

                {/* Single-row primary gameplay actions (always visible!) */}
                <div className={styles.inspectorActionRow}>
                  <button
                    type="button"
                    className={`${styles.actBtn} ${styles.actBtnPrimary}`}
                    onClick={() => {
                      setYawTurns(0);
                      setGhostState(null);
                      ghostStateRef.current = null;
                      lastAimClientRef.current = null;
                      setPlacement({ kind: "move", cabinetId: selectedItem.id });
                      playFpsSound("pick");
                    }}
                  >
                    <Move size={14} />
                    <span>Taşı</span>
                  </button>
                  <button
                    type="button"
                    className={styles.actBtn}
                    onClick={rotateSelected90}
                  >
                    <RotateCw size={14} />
                    <span>90°</span>
                  </button>
                  <button
                    type="button"
                    className={styles.actBtn}
                    onClick={duplicateSelected}
                  >
                    <Copy size={14} />
                    <span>Kopyala</span>
                  </button>
                  <button
                    type="button"
                    className={`${styles.actBtn} ${styles.actBtnDanger}`}
                    onClick={() => deleteCabinet(selectedItem.id)}
                  >
                    <Trash2 size={14} />
                    <span>Sil</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.dockHeader}>
                  <div
                    className={styles.tabs}
                    role="tablist"
                    aria-label="Dolap ve cihaz kategorileri"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={category === "cabinet" && !searchQuery}
                      className={`${styles.tabBtn} ${
                        category === "cabinet" && !searchQuery ? styles.tabBtnActive : ""
                      }`}
                      onClick={() => {
                        setSearchQuery("");
                        setCategory("cabinet");
                      }}
                    >
                      Dolaplar (8)
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={category === "fridge" && !searchQuery}
                      className={`${styles.tabBtn} ${
                        category === "fridge" && !searchQuery ? styles.tabBtnActive : ""
                      }`}
                      onClick={() => {
                        setSearchQuery("");
                        setCategory("fridge");
                      }}
                    >
                      Buzdolapları (5)
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={category === "appliance" && !searchQuery}
                      className={`${styles.tabBtn} ${
                        category === "appliance" && !searchQuery ? styles.tabBtnActive : ""
                      }`}
                      onClick={() => {
                        setSearchQuery("");
                        setCategory("appliance");
                      }}
                    >
                      Beyaz Eşya (10)
                    </button>
                  </div>

                  <div className={styles.headerRight}>
                    <div className={styles.searchWrap}>
                      <Search size={13} className={styles.searchIcon} />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Ara…"
                        aria-label="Dolap veya cihaz ara"
                        className={styles.searchInput}
                      />
                    </div>
                    {store.items.length > 0 && (
                      <button
                        type="button"
                        className={styles.iconActionBtn}
                        onClick={() => setDrawerOpen((v) => !v)}
                      >
                        <List size={14} />
                        <span>Liste ({store.items.length})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.closeBtn}
                      aria-label="Dolap aracını kapat ve Eşya moduna dön"
                      onClick={handleClose}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div className={styles.presetStrip} data-testid="cabinet-preset-grid">
                  {filteredPresets.length === 0 ? (
                    <div className={styles.emptySearch}>
                      “{searchQuery}” ile eşleşen model bulunamadı.
                    </div>
                  ) : (
                    filteredPresets.map((preset: CatalogPreset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={styles.presetCard}
                        data-preset-id={preset.id}
                        onClick={() => {
                          setSelectedId(null);
                          setYawTurns(0);
                          setGhostState(null);
                          ghostStateRef.current = null;
                          lastAimClientRef.current = null;
                          setPlacement({ kind: "preset", presetId: preset.id });
                          setStatusMessage(null);
                          playFpsSound("pick");
                        }}
                      >
                        <div className={styles.presetThumbWrap}>
                          <CabinetThumb
                            presetId={preset.id}
                            width={132}
                            height={84}
                            className={styles.presetThumbSvg}
                          />
                        </div>
                        <span className={styles.presetName}>{preset.shortName}</span>
                        <span className={styles.presetDims}>
                          {preset.widthCm}×{preset.depthCm}×{preset.heightCm} cm
                        </span>
                        <span className={styles.presetNote}>{preset.brandNote}</span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
