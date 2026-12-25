"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  BookmarkPlus,
  Box,
  Check,
  ClipboardList,
  Columns2,
  Copy,
  Crosshair,
  Download,
  Hand,
  Home,
  Minus,
  Move,
  Plus,
  Radar,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Undo2,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useBelgeAccountOptional } from "@/components/belge-hesap/account-provider";
import type { Tour } from "./tour";
import {
  canPark,
  isCopy,
  kitchenItem,
  parentOf,
  type Layout,
} from "./layout-data";
import { Library } from "./library";
import type { Selection } from "./editor";
import { connect, type Status } from "./storage";
import {
  createFpsBuilderEngine,
  type CarryTelemetry,
  type FpsBuilderEngineHandle,
  type HoverHit,
  type PinnedTarget,
} from "./fps-builder-engine";
import {
  GUEST_LAYOUT_STORAGE_KEY,
  canPieceRotateInPlace,
  computeInitialCarryReach,
  countLayoutChanges,
  formatPieceDimsCm,
  formatRelativeClearanceSummary,
  formatWallMountSummary,
  getHoverQuickActions,
  isPieceMovedFromOrigin,
  mountLabel,
  readGuestLayout,
  serializeGuestLayout,
  shouldBlockCarryWallRotate,
  shouldMultiPlace,
  type FpsTool,
} from "@/lib/sanal-tur/fps-builder";
import {
  LASER_SUBTOOL_LABELS,
  classifyMobileCanvasTap,
  getDesktopShortcutHints,
  getMobileBottomMode,
  isFurnitureSlot,
  shouldAutoLockOnCanvasClick,
  shouldEnableDirectDragEditor,
  type WorkspaceSlot,
} from "@/lib/sanal-tur/fps-workspace";
import {
  isFpsSoundMuted,
  playFpsSound,
  setFpsSoundMuted,
} from "@/lib/sanal-tur/fps-audio";
import type { CabinetBridge } from "@/lib/sanal-tur/cabinet-bridge";
import type { PlacedCabinet } from "@/lib/sanal-tur/cabinet-parametric";
import type { CabinetWorldObb } from "@/lib/sanal-tur/cabinet-interaction";
import type { LaserFpsHudState } from "./laser-tools";
import type { CabinetFpsHudState } from "./cabinet-tools";
import {
  tourExportFilename,
  tourStorageKey,
} from "@/lib/sanal-tur/tour-pack";
import styles from "./tour.module.css";
import hud from "./fps-builder.module.css";

export type TourMode = "original" | "personal" | "version";

const statusLabels: Record<Status, string> = {
  loading: "Açılıyor…",
  failed: "Kayıt açılamadı",
  pending: "Kaydediliyor…",
  saved: "Kaydedildi",
  offline: "Kayıt bekliyor",
  conflict: "Kayıt uyuşmuyor",
};

type UndoToastState = {
  label: string;
  id: number;
  undoable: boolean;
  onUndo?: () => void;
};

function getHitTargetKey(hit: HoverHit | null): string | null {
  if (!hit) return null;
  return hit.kind === "piece" ? `piece:${hit.piece.id}` : `cabinet:${hit.cabinet.id}`;
}

function getHitPinnedTarget(hit: HoverHit | null): PinnedTarget {
  if (!hit) return null;
  return hit.kind === "piece"
    ? { kind: "piece", id: hit.piece.id }
    : { kind: "cabinet", id: hit.cabinet.id };
}

function isDesktopFineDevice(): boolean {
  if (typeof window === "undefined") return true;
  return (
    (window.matchMedia?.("(pointer: fine)").matches ?? true) &&
    window.innerWidth >= 768
  );
}

export function EditorBar({
  projectId = "mustafa-selvi",
  projectSlug = "mustafa-selvi",
  app,
  canvas,
  editor,
  fps,
  locked,
  unit,
  slot,
  onSelectSlot,
  metrajOpen,
  onToggleMetraj,
  overlayOpen,
  onCatalogOpenChange,
  externalToggleCatalogSeq = 0,
  laserHud,
  cabinetHud,
  cabinetBridgeRef,
  onToggleLevelLaser,
  mode = "personal",
  currentRoomId,
  compareOriginal = false,
  onToggleCompare,
  onSwitchToPersonal,
  onModalChange,
  onMobileSheetChange,
  appRedraw,
}: {
  projectId?: string;
  projectSlug?: string;
  app: Tour;
  canvas: HTMLCanvasElement | null;
  unit: number;
  editor: Tour["editor"];
  fps: () => void;
  locked: boolean;
  slot: WorkspaceSlot;
  onSelectSlot: (next: WorkspaceSlot) => void;
  metrajOpen: boolean;
  onToggleMetraj: () => void;
  overlayOpen: boolean;
  onCatalogOpenChange?: (open: boolean) => void;
  externalToggleCatalogSeq?: number;
  laserHud: LaserFpsHudState;
  cabinetHud: CabinetFpsHudState;
  cabinetBridgeRef?: MutableRefObject<CabinetBridge | null>;
  onToggleLevelLaser: () => void;
  mode?: TourMode;
  currentRoomId?: number;
  compareOriginal?: boolean;
  onToggleCompare?: () => void;
  onSwitchToPersonal?: () => void;
  onModalChange?: (open: boolean) => void;
  onMobileSheetChange?: (open: boolean) => void;
  appRedraw?: () => void;
}) {
  const account = useBelgeAccountOptional()!;
  const owner = account.user?.id;
  const isGuest = !owner;
  const guestStorageKey = tourStorageKey(projectSlug, "guest");

  const [cloudStatus, setCloudStatus] = useState<Status>("loading");
  const [view, setView] = useState<Selection>();
  const [hovered, setHovered] = useState<HoverHit | null>(null);
  const [inspectedHit, setInspectedHit] = useState<HoverHit | null>(null);
  const [carryTelemetry, setCarryTelemetry] = useState<CarryTelemetry | null>(
    null,
  );
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [muted, setMuted] = useState<boolean>(() => isFpsSoundMuted());
  const [isDesktopFine, setIsDesktopFine] = useState<boolean>(isDesktopFineDevice);
  const [changeCount, setChangeCount] = useState<number>(() => {
    if (typeof window === "undefined" || owner) return 0;
    return countLayoutChanges(
      readGuestLayout(
        window.localStorage.getItem(guestStorageKey) ??
          (projectSlug === "mustafa-selvi"
            ? window.localStorage.getItem(GUEST_LAYOUT_STORAGE_KEY)
            : null),
      ),
    );
  });

  const link = useRef<ReturnType<typeof connect> | null>(null);
  const engineRef = useRef<FpsBuilderEngineHandle | null>(null);
  const latestLayoutRef = useRef<Layout>({});
  const latestSaveRef = useRef<(next: Layout) => void>(() => {});
  const compareRef = useRef(compareOriginal);
  const connectedRef = useRef(false);
  const liveViewRef = useRef<Selection | undefined>(undefined);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const addingCountRef = useRef(0);
  const reopenLockRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const lastCustomUndoRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const update = () => setIsDesktopFine(isDesktopFineDevice());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const furnitureTool: FpsTool =
    slot === "copy" ? "copy" : slot === "delete" ? "delete" : "move";
  const furnitureSlotActive =
    mode !== "version" && !compareOriginal && isFurnitureSlot(slot) && !overlayOpen;

  const activeInspected =
    !isDesktopFine &&
    furnitureSlotActive &&
    !view?.carrying &&
    !view?.library &&
    inspectedHit
      ? inspectedHit
      : null;

  const activeInspectedKey = getHitTargetKey(activeInspected);

  const mobileBottomMode = getMobileBottomMode({
    overlayOpen,
    libraryOpen: !!view?.library,
    slot,
    carrying: !!view?.carrying,
    hasInspectedPiece: !!activeInspected,
  });

  useEffect(() => {
    engineRef.current?.setPinnedTarget(getHitPinnedTarget(activeInspected));
  }, [activeInspected, activeInspectedKey]);

  useEffect(() => {
    onMobileSheetChange?.(
      !isDesktopFine &&
        (mobileBottomMode === "inspect" || mobileBottomMode === "carry"),
    );
  }, [isDesktopFine, mobileBottomMode, onMobileSheetChange]);

  // Live state mirror ref for capture-phase input & 3D engine (zero re-mounts on HUD state updates)
  const stateRef = useRef({
    active: false,
    slot: "move" as WorkspaceSlot,
    tool: "move" as FpsTool,
    locked: false,
    carrying: false,
    forced: false,
    pendingCopy: false,
    selectedPiece: undefined as Selection["piece"],
    inspectedTargetKey: null as string | null,
    invalid: false,
    libraryOpen: false,
    overlayOpen: false,
    unit: 0,
    mode: "personal" as TourMode,
    isDesktopFine: true,
  });

  useEffect(() => {
    stateRef.current = {
      active: furnitureSlotActive,
      slot,
      tool: furnitureTool,
      locked,
      carrying: !!view?.carrying,
      forced: !!view?.forced,
      pendingCopy: !!view?.pendingCopy,
      selectedPiece: view?.piece,
      inspectedTargetKey: activeInspectedKey,
      invalid: !!view?.invalid,
      libraryOpen: !!view?.library,
      overlayOpen,
      unit,
      mode,
      isDesktopFine,
    };
  }, [
    furnitureSlotActive,
    slot,
    furnitureTool,
    locked,
    view,
    activeInspectedKey,
    overlayOpen,
    unit,
    mode,
    isDesktopFine,
  ]);

  // Save named version modal state
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [versionName, setVersionName] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    onModalChange?.(saveDialogOpen);
  }, [saveDialogOpen, onModalChange]);

  useEffect(() => {
    onCatalogOpenChange?.(!!view?.library);
  }, [view?.library, onCatalogOpenChange]);

  // Close library or drop carry cleanly whenever user switches away from furniture slots
  useEffect(() => {
    if (!isFurnitureSlot(slot)) {
      if (stateRef.current.libraryOpen) editor.openLibrary();
      if (stateRef.current.carrying) editor.clear();
    }
  }, [slot, editor]);

  // Keep carried item live-previewed immediately after teleporting between rooms via Kat planı (M),
  // and refresh 3D hover/pinned visuals when changing rooms.
  const prevRoomIdRef = useRef(currentRoomId);
  useEffect(() => {
    if (currentRoomId === prevRoomIdRef.current) return;
    prevRoomIdRef.current = currentRoomId;
    if (editor.carrying) {
      editor.preview(true);
      appRedraw?.();
    } else {
      engineRef.current?.setPinnedTarget(null);
      engineRef.current?.invalidateHover();
    }
  }, [currentRoomId, editor, appRedraw]);

  const showUndoToast = useCallback(
    (label: string, undoable = true, onUndo?: () => void) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      lastCustomUndoRef.current = onUndo ?? null;
      setUndoToast({ label, id: Date.now(), undoable, onUndo });
      toastTimerRef.current = window.setTimeout(() => {
        setUndoToast(null);
        toastTimerRef.current = null;
      }, 5200);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    compareRef.current = compareOriginal;
    if (mode !== "personal" || !connectedRef.current) return;
    if (compareOriginal) {
      editor.enable(false);
      editor.load({}, () => {});
      appRedraw?.();
    } else {
      editor.load(latestLayoutRef.current, latestSaveRef.current);
      appRedraw?.();
    }
  }, [compareOriginal, editor, mode, appRedraw]);

  useEffect(
    () =>
      editor.subscribe((next) => {
        liveViewRef.current = next;
        setView(next);
      }),
    [editor],
  );

  const flushPendingAction = useCallback(() => {
    const queued = pendingActionRef.current;
    if (!queued) return;
    pendingActionRef.current = null;
    if (!editor.active) {
      editor.enable(true);
    }
    queued();
    appRedraw?.();
  }, [editor, appRedraw]);

  // Dual storage wiring:
  // - Signed-in personal mode -> real cloud sync via connect()
  // - Guest personal mode -> instant localStorage draft (ZERO /api/sanal-tur network writes)
  // - Original & version modes -> strictly read-only, ZERO storage connections (PUT=0!)
  useEffect(() => {
    if (!pendingActionRef.current) {
      editor.enable(false);
    }
    connectedRef.current = false;
    if (mode !== "personal") return;

    if (!owner) {
      const initialGuest = readGuestLayout(
        typeof window !== "undefined"
          ? window.localStorage.getItem(guestStorageKey)
          : null,
      );
      latestLayoutRef.current = initialGuest;
      const saveGuest = (updated: Layout) => {
        latestLayoutRef.current = updated;
        setChangeCount(countLayoutChanges(updated));
        try {
          window.localStorage.setItem(
            guestStorageKey,
            serializeGuestLayout(updated),
          );
        } catch {
          // ignore storage quota errors
        }
      };
      latestSaveRef.current = saveGuest;
      connectedRef.current = true;
      if (!compareRef.current) {
        editor.load(initialGuest, saveGuest);
        appRedraw?.();
        flushPendingAction();
      }
      return () => {
        connectedRef.current = false;
      };
    }

    const proxyEditor: Tour["editor"] = {
      ...editor,
      load(next: Layout, fn: (updated: Layout) => void) {
        latestLayoutRef.current = next;
        setChangeCount(countLayoutChanges(next));
        const wrappedSave = (updated: Layout) => {
          latestLayoutRef.current = updated;
          setChangeCount(countLayoutChanges(updated));
          fn(updated);
        };
        latestSaveRef.current = wrappedSave;
        connectedRef.current = true;
        if (!compareRef.current) {
          editor.load(next, wrappedSave);
          appRedraw?.();
          flushPendingAction();
        }
      },
    };

    const connection = connect(proxyEditor, owner, setCloudStatus);
    link.current = connection;
    return () => {
      connectedRef.current = false;
      connection.close();
      link.current = null;
    };
  }, [editor, mode, owner, appRedraw, flushPendingAction, guestStorageKey]);

  // Run any furniture mutation safely — even on the VERY FIRST click/keypress from ?mod=orijinal!
  // If switching from original -> personal (or waiting for cloud layout load), queues the action
  // and runs it immediately AFTER editor.load() finishes so nothing is ever wiped out.
  const runEditableAction = useCallback(
    (action: () => void) => {
      if (stateRef.current.mode === "version") return;
      if (stateRef.current.mode === "personal" && connectedRef.current) {
        if (!editor.active) {
          editor.enable(true);
        }
        action();
        return;
      }
      pendingActionRef.current = action;
      if (stateRef.current.mode === "original") {
        onSwitchToPersonal?.();
      }
    },
    [editor, onSwitchToPersonal],
  );

  const applyInitialCarryReach = useCallback(
    (piece: NonNullable<Selection["piece"]>) => {
      const cam = app.projection().camera.position;
      const pos = editor.position(piece);
      const horizDist = Math.hypot(pos[0] - cam.x, pos[1] - cam.y);
      const desiredReach = computeInitialCarryReach(piece.mode, horizDist);
      if (desiredReach !== null) {
        editor.range(desiredReach - 1.65);
      }
    },
    [app, editor],
  );

  const pickUpPiece = useCallback(
    (piece: NonNullable<Selection["piece"]>) => {
      const targetId = piece.id;
      runEditableAction(() => {
        editor.select(targetId);
        applyInitialCarryReach(piece);
        playFpsSound("pick");
      });
    },
    [editor, runEditableAction, applyInitialCarryReach],
  );

  // Guard async editor.add() so React re-renders during clear() / await ensure(unit) NEVER call editor.enable(false)
  const startAdd = useCallback(
    (pieceId: string, sound: "copy" | "pick" | null = null) => {
      runEditableAction(() => {
        addingCountRef.current += 1;
        Promise.resolve(editor.add(pieceId))
          .then(() => {
            const live = liveViewRef.current;
            if (live?.carrying && live.piece) {
              applyInitialCarryReach(live.piece);
            }
          })
          .finally(() => {
            addingCountRef.current = Math.max(0, addingCountRef.current - 1);
          });
        if (sound) playFpsSound(sound);
      });
    },
    [editor, runEditableAction, applyInitialCarryReach],
  );

  // Keep editor.active disabled during idle exploration on BOTH desktop and mobile
  // so finger swipes on phones ALWAYS smoothly rotate the camera instead of accidentally dragging furniture!
  // IMPORTANT: editor.enable() always calls clear() internally, so read liveViewRef/editor.carrying/pending refs
  // to NEVER tear down an active carry, open catalog, or in-flight async editor.add()!
  useEffect(() => {
    const live = liveViewRef.current;
    const enabled = shouldEnableDirectDragEditor({
      mode,
      compareOriginal,
      slot,
      overlayOpen,
      locked,
      carrying: !!view?.carrying || !!live?.carrying || editor.carrying,
      libraryOpen: !!view?.library || !!live?.library,
      hasEditorPiece: !!view?.piece || !!live?.piece,
      pendingAction: !!pendingActionRef.current || addingCountRef.current > 0,
    });
    if (editor.active !== enabled) {
      editor.enable(enabled);
    }
  }, [
    mode,
    compareOriginal,
    slot,
    overlayOpen,
    locked,
    view?.carrying,
    view?.library,
    view?.piece,
    editor,
  ]);

  // Mount 3D visual feedback engine once per app+canvas
  useEffect(() => {
    if (!canvas) return;
    const handle = createFpsBuilderEngine({
      app,
      canvas,
      getState: () => stateRef.current,
      getCabinets: () =>
        cabinetBridgeRef?.current?.getUnitCabinets(stateRef.current.unit) ?? [],
      onHoverChange: setHovered,
      onCarryTelemetry: setCarryTelemetry,
    });
    engineRef.current = handle;
    return () => {
      handle.dispose();
      engineRef.current = null;
    };
  }, [app, canvas, cabinetBridgeRef]);

  // Toggle furniture catalog cleanly (auto-unlocks FPS when opening, re-locks after pick)
  const toggleCatalog = useCallback(() => {
    if (stateRef.current.unit <= 0 || stateRef.current.mode === "version") return;
    const opening = !stateRef.current.libraryOpen && !liveViewRef.current?.library;
    if (opening) {
      reopenLockRef.current = !!document.pointerLockElement;
      if (document.pointerLockElement) document.exitPointerLock();
      if (!isFurnitureSlot(stateRef.current.slot)) {
        onSelectSlot("move");
      }
      runEditableAction(() => {
        if (!liveViewRef.current?.library) {
          editor.openLibrary();
        }
        playFpsSound("tool");
      });
      return;
    }
    editor.openLibrary();
    playFpsSound("tool");
  }, [editor, runEditableAction, onSelectSlot]);

  // External Tab / I catalog trigger from interior.tsx
  const prevCatalogSeqRef = useRef(externalToggleCatalogSeq);
  useEffect(() => {
    if (externalToggleCatalogSeq === prevCatalogSeqRef.current) return;
    prevCatalogSeqRef.current = externalToggleCatalogSeq;
    toggleCatalog();
  }, [externalToggleCatalogSeq, toggleCatalog]);

  // Commit carried item cleanly with sound, pulse, clean empty hands, and optional Shift Multi-Place stamping
  const commitCarry = useCallback(
    (shiftHeld: boolean) => {
      const st = stateRef.current;
      const piece = st.selectedPiece;
      if (!st.carrying || !piece) return;
      if (st.invalid) {
        playFpsSound("invalid");
        return;
      }
      const pos = editor.position(piece);
      const keepSpawning = shouldMultiPlace(st.pendingCopy, shiftHeld);
      const placedId = piece.id;
      editor.use();
      // Clear stale post-drop selection so hands are immediately free and the newly
      // placed item (e.g. a wall fixture parked on the floor) can be hovered/re-picked right away.
      if (!keepSpawning && !editor.carrying) {
        editor.clear();
        engineRef.current?.invalidateHover();
      }
      playFpsSound("place");
      engineRef.current?.triggerPulse(
        [pos[0], pos[1], pos[2]],
        piece.size,
        0x4ade80,
      );
      if (keepSpawning) {
        queueMicrotask(() => {
          startAdd(placedId);
        });
      }
    },
    [editor, startAdd],
  );

  // Delete a specific piece cleanly with tactile sound, red pulse & Undo Toast
  const deletePieceNow = useCallback(
    (
      pieceId: string,
      label: string,
      pos?: [number, number, number],
      size?: number[],
    ) => {
      runEditableAction(() => {
        editor.select(pieceId);
        editor.erase();
        engineRef.current?.invalidateHover();
        playFpsSound("delete");
        if (pos && size) {
          engineRef.current?.triggerPulse(pos, size, 0xff5d47);
        }
        showUndoToast(`“${label}” silindi`);
      });
    },
    [editor, runEditableAction, showUndoToast],
  );

  // Unified actions for placed parametric cabinets/appliances from normal FPS / Mobile gameplay!
  const deleteCabinetNow = useCallback(
    (cabinet: PlacedCabinet, obb: CabinetWorldObb) => {
      const bridge = cabinetBridgeRef?.current;
      if (!bridge) return;
      const res = bridge.deleteCabinet(cabinet.id);
      if (!res.ok) return;
      setInspectedHit(null);
      engineRef.current?.setPinnedTarget(null);
      engineRef.current?.invalidateHover();
      playFpsSound("delete");
      engineRef.current?.triggerPulse(obb.center, obb.dims, 0xff5d47);
      showUndoToast(`“${res.label}” silindi`, !!res.undo, res.undo);
    },
    [cabinetBridgeRef, showUndoToast],
  );

  const rotateCabinetNow = useCallback(
    (cabinet: PlacedCabinet, obb: CabinetWorldObb, quarterTurns: number) => {
      const bridge = cabinetBridgeRef?.current;
      if (!bridge) return;
      const res = bridge.rotateCabinet(cabinet.id, quarterTurns);
      if (!res.ok) return;
      engineRef.current?.invalidateHover();
      playFpsSound("rotate");
      engineRef.current?.triggerPulse(obb.center, obb.dims, 0xffe4a8);
      showUndoToast(`“${res.label}” 90° döndürüldü`, !!res.undo, res.undo);
    },
    [cabinetBridgeRef, showUndoToast],
  );

  const moveCabinetNow = useCallback(
    (cabinet: PlacedCabinet) => {
      const bridge = cabinetBridgeRef?.current;
      if (!bridge) return;
      setInspectedHit(null);
      engineRef.current?.setPinnedTarget(null);
      if (bridge.startMoveCabinet(cabinet.id)) {
        onSelectSlot("cabinet");
        playFpsSound("pick");
      }
    },
    [cabinetBridgeRef, onSelectSlot],
  );

  const duplicateCabinetNow = useCallback(
    (cabinet: PlacedCabinet) => {
      const bridge = cabinetBridgeRef?.current;
      if (!bridge) return;
      setInspectedHit(null);
      engineRef.current?.setPinnedTarget(null);
      if (bridge.startDuplicateCabinet(cabinet.id)) {
        onSelectSlot("cabinet");
        playFpsSound("copy");
      }
    },
    [cabinetBridgeRef, onSelectSlot],
  );

  const inspectCabinetInPanelNow = useCallback(
    (cabinet: PlacedCabinet) => {
      const bridge = cabinetBridgeRef?.current;
      if (!bridge) return;
      setInspectedHit(null);
      engineRef.current?.setPinnedTarget(null);
      if (bridge.openInspectorForCabinet(cabinet.id)) {
        onSelectSlot("cabinet");
        playFpsSound("tool");
      }
    },
    [cabinetBridgeRef, onSelectSlot],
  );

  // Capture-phase House Flipper furniture controls + desktop short-click auto-lock FPS
  useEffect(() => {
    if (!canvas) return;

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

    function onKeyDown(e: KeyboardEvent) {
      const st = stateRef.current;
      if (!st.active || saveDialogOpen || isTypingTarget(e.target)) return;

      // Ctrl+Z / Ctrl+Y Undo & Redo (supports both furniture editor AND cabinet undo!)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.code === "KeyZ" || e.code === "KeyY") {
          e.preventDefault();
          e.stopImmediatePropagation();
          const undo = e.code === "KeyZ" && !e.shiftKey;
          if (undo && lastCustomUndoRef.current) {
            const fn = lastCustomUndoRef.current;
            lastCustomUndoRef.current = null;
            fn();
            engineRef.current?.invalidateHover();
            setUndoToast(null);
            playFpsSound("undo");
            return;
          }
          runEditableAction(() => {
            editor.history(undo);
            engineRef.current?.invalidateHover();
            if (undo) setUndoToast(null);
            playFpsSound("undo");
          });
        }
        return;
      }

      if (st.libraryOpen) return;

      // Q / R: rotate carried/selected piece OR rotate hovered furniture/cabinet in place immediately!
      if (!e.repeat && (e.code === "KeyQ" || e.code === "KeyR")) {
        const delta = e.code === "KeyQ" ? 90 : -90;
        if (st.carrying && st.selectedPiece) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (shouldBlockCarryWallRotate(st.selectedPiece.mode, st.forced)) {
            playFpsSound("tool");
            showUndoToast(
              canPark(st.selectedPiece)
                ? "Duvar eşyası baktığınız duvara otomatik döner · Zemine bırakmak için T"
                : "Duvar eşyası baktığınız duvara otomatik döner",
              false,
            );
            return;
          }
          editor.rotate(delta);
          playFpsSound("rotate");
          return;
        }
        if (st.selectedPiece) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const curMove = editor.position(st.selectedPiece);
          if (!canPieceRotateInPlace(st.selectedPiece, canPark(st.selectedPiece), curMove)) {
            playFpsSound("tool");
            showUndoToast(
              st.selectedPiece.mode === "ceiling"
                ? "Spot yuvarlak olduğu için döndürmeye gerek yok · Taşımak için E"
                : "Duvar eşyası baktığınız duvara otomatik döner · Taşımak için E",
              false,
            );
            return;
          }
          editor.rotate(delta);
          engineRef.current?.invalidateHover();
          playFpsSound("rotate");
          return;
        }
        const hit = engineRef.current?.getHovered();
        if (hit) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (hit.kind === "cabinet") {
            rotateCabinetNow(hit.cabinet, hit.obb, e.code === "KeyQ" ? -1 : 1);
            return;
          }
          if (!canPieceRotateInPlace(hit.piece, canPark(hit.piece), hit.move)) {
            playFpsSound("tool");
            showUndoToast(
              hit.piece.mode === "ceiling"
                ? "Spot yuvarlak olduğu için döndürmeye gerek yok · Taşımak için E"
                : "Duvar eşyası baktığınız duvara otomatik döner · Taşımak için E",
              false,
            );
            return;
          }
          const targetPiece = hit.piece;
          const prevAngle = hit.move[3];
          const hitPos: [number, number, number] = [hit.move[0], hit.move[1], hit.move[2]];
          runEditableAction(() => {
            editor.select(targetPiece.id);
            editor.cancel();
            editor.rotate(delta);
            const afterMove = editor.position(targetPiece);
            editor.clear();
            engineRef.current?.invalidateHover();
            if (afterMove[3] !== prevAngle) {
              playFpsSound("rotate");
              setHovered((prev) =>
                prev && prev.kind === "piece" && prev.piece.id === targetPiece.id
                  ? { ...prev, move: afterMove }
                  : prev,
              );
              engineRef.current?.triggerPulse(
                [afterMove[0], afterMove[1], afterMove[2]],
                targetPiece.size,
                0xffe4a8,
              );
              showUndoToast(`“${targetPiece.label}” 90° döndürüldü`, true);
            } else {
              playFpsSound("invalid");
              engineRef.current?.triggerPulse(
                hitPos,
                targetPiece.size,
                0xff5d47,
              );
              showUndoToast("Bu açıda sığmıyor · E ile taşıyıp döndürün", false);
            }
          });
        }
        return;
      }

      // 0 / Home: reset selected or hovered piece back to its original architectural spot
      if (!e.repeat && (e.code === "Digit0" || e.code === "Home")) {
        const hoveredHit = engineRef.current?.getHovered();
        const targetPiece =
          st.selectedPiece ??
          (hoveredHit?.kind === "piece" ? hoveredHit.piece : undefined);
        if (targetPiece && !isCopy(targetPiece)) {
          const curMove = editor.position(targetPiece);
          if (isPieceMovedFromOrigin(targetPiece, curMove)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const alreadySelected = st.selectedPiece?.id === targetPiece.id;
            runEditableAction(() => {
              if (!alreadySelected) {
                editor.select(targetPiece.id);
                editor.cancel();
              }
              editor.reset();
              editor.clear();
              engineRef.current?.invalidateHover();
              const restored = editor.position(targetPiece);
              setHovered((prev) =>
                prev && prev.kind === "piece" && prev.piece.id === targetPiece.id
                  ? { ...prev, move: restored }
                  : prev,
              );
              playFpsSound("undo");
              engineRef.current?.triggerPulse(
                [restored[0], restored[1], restored[2]],
                targetPiece.size,
                0x4ade80,
              );
              showUndoToast(`“${targetPiece.label}” ilk konumuna alındı`, true);
            });
          }
        }
        return;
      }

      // O: open parametric size/color inspector for hovered placed cabinet!
      if (!e.repeat && e.code === "KeyO" && !st.carrying) {
        const hit = engineRef.current?.getHovered();
        if (hit && hit.kind === "cabinet") {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (document.pointerLockElement) document.exitPointerLock();
          inspectCabinetInPanelNow(hit.cabinet);
          return;
        }
      }

      // F: enter FPS pointer lock from desktop free-cursor mode
      if (!e.repeat && e.code === "KeyF" && st.isDesktopFine && !st.locked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        fps();
        return;
      }

      // T / G / K / X while carrying: wall-floor park, group toggle, kitchen swap, cancel carry
      if (!e.repeat && st.carrying && st.selectedPiece) {
        if (e.code === "KeyT" && canPark(st.selectedPiece)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          editor.park();
          playFpsSound("tool");
          return;
        }
        if (
          e.code === "KeyG" &&
          !isCopy(st.selectedPiece) &&
          (st.selectedPiece.label === "Kombi dolabı" || parentOf(st.selectedPiece))
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          editor.toggleGroup();
          playFpsSound("tool");
          return;
        }
        if (e.code === "KeyK" && kitchenItem(st.selectedPiece)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          editor.planKitchen();
          playFpsSound("place");
          return;
        }
        if (e.code === "KeyX") {
          e.preventDefault();
          e.stopImmediatePropagation();
          editor.clear();
          playFpsSound("tool");
          return;
        }
      }

      // C: instant clone of selected or hovered piece/cabinet into hands
      if (!e.repeat && e.code === "KeyC") {
        if (st.selectedPiece && !st.pendingCopy) {
          e.preventDefault();
          e.stopImmediatePropagation();
          startAdd(st.selectedPiece.id, "copy");
          return;
        }
        const hit = engineRef.current?.getHovered();
        if (!st.carrying && hit) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (hit.kind === "cabinet") {
            duplicateCabinetNow(hit.cabinet);
          } else {
            startAdd(hit.piece.id, "copy");
          }
        }
        return;
      }

      // Delete / Backspace: instant delete of selected or hovered piece OR placed cabinet with Undo Toast
      if (!e.repeat && (e.code === "Delete" || e.code === "Backspace")) {
        if (st.selectedPiece) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const p = st.selectedPiece;
          const pos = editor.position(p);
          runEditableAction(() => {
            editor.erase();
            engineRef.current?.invalidateHover();
            playFpsSound("delete");
            engineRef.current?.triggerPulse(
              [pos[0], pos[1], pos[2]],
              p.size,
              0xff5d47,
            );
            showUndoToast(`“${p.label}” silindi`);
          });
          return;
        }
        const hit = engineRef.current?.getHovered();
        if (hit) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (hit.kind === "cabinet") {
            deleteCabinetNow(hit.cabinet, hit.obb);
          } else {
            deletePieceNow(
              hit.piece.id,
              hit.piece.label,
              [hit.move[0], hit.move[1], hit.move[2]],
              hit.piece.size,
            );
          }
        }
        return;
      }

      // E: pick up or place (or act with active tool on furniture OR placed cabinet!)
      if (!e.repeat && e.code === "KeyE") {
        if (st.carrying) {
          e.preventDefault();
          e.stopImmediatePropagation();
          commitCarry(e.shiftKey);
          return;
        }
        const hit = engineRef.current?.getHovered();
        if (hit) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (hit.kind === "cabinet") {
            if (st.tool === "delete") {
              deleteCabinetNow(hit.cabinet, hit.obb);
            } else if (st.tool === "copy") {
              duplicateCabinetNow(hit.cabinet);
            } else {
              moveCabinetNow(hit.cabinet);
            }
            return;
          }
          if (st.tool === "delete") {
            deletePieceNow(
              hit.piece.id,
              hit.piece.label,
              [hit.move[0], hit.move[1], hit.move[2]],
              hit.piece.size,
            );
          } else if (st.tool === "copy") {
            startAdd(hit.piece.id, "copy");
          } else {
            pickUpPiece(hit.piece);
          }
          return;
        }
        if (st.selectedPiece) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const selected = st.selectedPiece;
          runEditableAction(() => {
            editor.lift();
            applyInitialCarryReach(selected);
            playFpsSound("pick");
          });
          return;
        }
      }
    }

    // Shift + Wheel rotates carried furniture 90° smoothly;
    // Also prevent plain wheel from setting `manual = true` while wall-mounting (which would disable wall-snapping beyond reach).
    function onWheel(e: WheelEvent) {
      const st = stateRef.current;
      if (!st.active || st.libraryOpen || !st.carrying || !st.selectedPiece) return;
      const wallMounted = shouldBlockCarryWallRotate(st.selectedPiece.mode, st.forced);
      if (e.shiftKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (wallMounted) {
          playFpsSound("tool");
          showUndoToast(
            canPark(st.selectedPiece)
              ? "Duvar eşyası baktığınız duvara otomatik döner · Zemine bırakmak için T"
              : "Duvar eşyası baktığınız duvara otomatik döner",
            false,
          );
          return;
        }
        editor.rotate(e.deltaY > 0 ? -90 : 90);
        playFpsSound("rotate");
        return;
      }
      if (wallMounted) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }

    let freeDown: {
      x: number;
      y: number;
      time: number;
      pointerType: string;
      mode: "carry" | "copy" | "delete" | "autolock" | "mobile-tap";
    } | null = null;

    function onPointerDown(e: PointerEvent) {
      const st = stateRef.current;
      if (!st.active || st.libraryOpen) return;

      // Right-click: cancel carry OR return from Copy/Delete tool to Move tool
      if (e.button === 2) {
        if (st.carrying) {
          e.preventDefault();
          e.stopImmediatePropagation();
          editor.clear();
          playFpsSound("tool");
          return;
        }
        if (st.tool !== "move") {
          e.preventDefault();
          e.stopImmediatePropagation();
          onSelectSlot("move");
          playFpsSound("tool");
          return;
        }
        return;
      }

      if (e.button !== 0) return;

      // CASE 1: True Pointer-Locked FPS Mode -> instant House Flipper 1-click action under crosshair!
      if (st.locked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (st.carrying) {
          commitCarry(e.shiftKey);
          return;
        }
        const hit = engineRef.current?.getHovered();
        if (!hit) return;
        if (hit.kind === "cabinet") {
          if (st.tool === "delete") {
            deleteCabinetNow(hit.cabinet, hit.obb);
          } else if (st.tool === "copy") {
            duplicateCabinetNow(hit.cabinet);
          } else {
            moveCabinetNow(hit.cabinet);
          }
          return;
        }
        if (st.tool === "delete") {
          deletePieceNow(
            hit.piece.id,
            hit.piece.label,
            [hit.move[0], hit.move[1], hit.move[2]],
            hit.piece.size,
          );
        } else if (st.tool === "copy") {
          startAdd(hit.piece.id, "copy");
        } else {
          pickUpPiece(hit.piece);
        }
        return;
      }

      // CASE 2: Mobile / Touch Mode (!isDesktopFine or touch pointer)
      // NEVER hijacks swipe-to-look! Short taps inspect/illuminate furniture & placed cabinets cleanly.
      if (!st.isDesktopFine || e.pointerType === "touch") {
        freeDown = {
          x: e.clientX,
          y: e.clientY,
          time: performance.now(),
          pointerType: e.pointerType,
          mode: "mobile-tap",
        };
        return;
      }

      // CASE 3: Desktop Free-Cursor Mode (!locked)
      if (st.carrying) {
        freeDown = {
          x: e.clientX,
          y: e.clientY,
          time: performance.now(),
          pointerType: e.pointerType,
          mode: "carry",
        };
        return;
      }

      if (st.tool === "copy" || st.tool === "delete") {
        const hit = engineRef.current?.getHovered();
        if (hit) {
          freeDown = {
            x: e.clientX,
            y: e.clientY,
            time: performance.now(),
            pointerType: e.pointerType,
            mode: st.tool,
          };
          e.stopImmediatePropagation();
          return;
        }
      }

      // On desktop fine-pointer, track short click to seamlessly enter FPS mode
      if (st.isDesktopFine && e.pointerType === "mouse") {
        freeDown = {
          x: e.clientX,
          y: e.clientY,
          time: performance.now(),
          pointerType: e.pointerType,
          mode: "autolock",
        };
        return;
      }

      freeDown = null;
    }

    function releaseCaptureSafe(pointerId: number) {
      try {
        if (canvas?.hasPointerCapture?.(pointerId)) {
          canvas.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore if already released
      }
    }

    function onPointerUp(e: PointerEvent) {
      const st = stateRef.current;
      if (!freeDown || e.button !== 0) return;
      const info = freeDown;
      freeDown = null;
      const moved = Math.hypot(e.clientX - info.x, e.clientY - info.y);
      const durationMs = performance.now() - info.time;
      if (!st.active || st.libraryOpen) return;

      if (info.mode === "mobile-tap") {
        const picked =
          moved <= 14 && durationMs <= 480 && !st.carrying
            ? engineRef.current?.pickAtClientPoint(e.clientX, e.clientY) ?? null
            : null;
        const intent = classifyMobileCanvasTap({
          movedPx: moved,
          durationMs,
          hitPieceId: getHitTargetKey(picked),
          inspectedPieceId: st.inspectedTargetKey,
          carrying: st.carrying,
        });
        if (intent === "noop-carry") {
          return;
        }
        if (intent === "select" && picked) {
          e.stopImmediatePropagation();
          releaseCaptureSafe(e.pointerId);
          setInspectedHit(picked);
          engineRef.current?.setPinnedTarget(getHitPinnedTarget(picked));
          playFpsSound("tool");
          return;
        }
        if (intent === "deselect") {
          if (st.inspectedTargetKey) {
            setInspectedHit(null);
            engineRef.current?.setPinnedTarget(null);
          }
          return;
        }
        return;
      }

      if (moved > 7) return;

      if (info.mode === "carry") {
        e.stopImmediatePropagation();
        releaseCaptureSafe(e.pointerId);
        commitCarry(e.shiftKey);
        return;
      }

      if (info.mode === "autolock") {
        if (
          shouldAutoLockOnCanvasClick({
            isDesktopFinePointer: st.isDesktopFine,
            alreadyLocked: st.locked,
            overlayOpen: st.overlayOpen || st.libraryOpen,
            carryingFurniture: st.carrying,
            interactingWithUnlockedTool: false,
            pointerType: info.pointerType,
            movedPx: moved,
          })
        ) {
          e.stopImmediatePropagation();
          releaseCaptureSafe(e.pointerId);
          fps();
        }
        return;
      }

      const hit = engineRef.current?.getHovered();
      if (!hit) return;
      e.stopImmediatePropagation();
      releaseCaptureSafe(e.pointerId);
      if (hit.kind === "cabinet") {
        if (info.mode === "delete") {
          deleteCabinetNow(hit.cabinet, hit.obb);
        } else if (info.mode === "copy") {
          duplicateCabinetNow(hit.cabinet);
        }
        return;
      }
      if (info.mode === "delete") {
        deletePieceNow(
          hit.piece.id,
          hit.piece.label,
          [hit.move[0], hit.move[1], hit.move[2]],
          hit.piece.size,
        );
      } else if (info.mode === "copy") {
        startAdd(hit.piece.id, "copy");
      }
    }

    function onContextMenu(e: MouseEvent) {
      const st = stateRef.current;
      if (!st.active || st.libraryOpen) return;
      if (st.carrying || st.tool !== "move") {
        e.preventDefault();
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    canvas.addEventListener("wheel", onWheel, { capture: true, passive: false });
    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointerup", onPointerUp, true);
    canvas.addEventListener("contextmenu", onContextMenu, true);

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      canvas.removeEventListener("wheel", onWheel, true);
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("pointerup", onPointerUp, true);
      canvas.removeEventListener("contextmenu", onContextMenu, true);
    };
  }, [
    canvas,
    editor,
    fps,
    saveDialogOpen,
    commitCarry,
    deletePieceNow,
    deleteCabinetNow,
    rotateCabinetNow,
    moveCabinetNow,
    duplicateCabinetNow,
    inspectCabinetInPanelNow,
    runEditableAction,
    pickUpPiece,
    applyInitialCarryReach,
    startAdd,
    onSelectSlot,
    showUndoToast,
  ]);

  async function handleSaveVersion() {
    const clean = versionName.trim();
    if (!clean) {
      setSaveFeedback({ kind: "err", text: "Lütfen bir sürüm adı yazın." });
      return;
    }
    setSaveBusy(true);
    setSaveFeedback(null);
    try {
      const res = await fetch("/api/sanal-tur/surumler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          projectId,
          name: clean,
          lastRoomId: currentRoomId ?? null,
          layout: latestLayoutRef.current,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setSaveFeedback({
          kind: "err",
          text: err.error || "Sürüm kaydedilemedi.",
        });
        return;
      }
      setSaveFeedback({
        kind: "ok",
        text: `“${clean}” sürümü Düzenlerim listesine eklendi.`,
      });
      setVersionName("");
      setTimeout(() => {
        setSaveDialogOpen(false);
        setSaveFeedback(null);
      }, 950);
    } catch {
      setSaveFeedback({
        kind: "err",
        text: "Bağlantı hatası nedeniyle sürüm kaydedilemedi.",
      });
    } finally {
      setSaveBusy(false);
    }
  }

  function downloadCurrentLayout() {
    if (!isGuest && link.current) {
      link.current.download();
      return;
    }
    const blob = new Blob([serializeGuestLayout(latestLayoutRef.current)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = tourExportFilename(projectSlug, "duzen", "json");
    a.click();
    URL.revokeObjectURL(url);
  }

  const saveModal = saveDialogOpen && (
    <div
      className={styles.versionModalBackdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saveBusy) {
          setSaveDialogOpen(false);
          setSaveFeedback(null);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="surum-kaydet-title"
        className={styles.versionModal}
      >
        <h3 id="surum-kaydet-title">Sürüm olarak kaydet</h3>
        <p>
          Güncel yerleşiminizin değişmez bir kopyasını adlandırarak saklayın
          (ör. Mutfak A, Salon B). Mevcut düzeniniz çalışmaya devam eder.
        </p>
        <input
          type="text"
          maxLength={80}
          value={versionName}
          placeholder="Örn. Mutfak A"
          autoFocus
          onChange={(e) => setVersionName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleSaveVersion();
            } else if (e.key === "Escape" && !saveBusy) {
              setSaveDialogOpen(false);
            }
          }}
        />
        {saveFeedback && (
          <p
            style={{
              color: saveFeedback.kind === "ok" ? "#e1ff74" : "#fca5a5",
            }}
          >
            {saveFeedback.text}
          </p>
        )}
        <div className={styles.versionModalActions}>
          <button
            type="button"
            className={styles.versionModalSecondary}
            disabled={saveBusy}
            onClick={() => {
              setSaveDialogOpen(false);
              setSaveFeedback(null);
            }}
          >
            Vazgeç
          </button>
          <button
            type="button"
            className={styles.versionModalPrimary}
            disabled={saveBusy || !versionName.trim()}
            onClick={() => void handleSaveVersion()}
          >
            {saveBusy ? "Kaydediliyor…" : "Sürümü kaydet"}
          </button>
        </div>
      </div>
    </div>
  );

  if (mode === "version") {
    return <>{saveModal}</>;
  }

  const p = view?.piece;
  const carrying = !!view?.carrying && !!p;
  const wall = p?.mode === "wall";
  const kitchen = p && kitchenItem(p);
  const group = p && !isCopy(p) && (p.label === "Kombi dolabı" || parentOf(p));
  const groupHint =
    p?.label === "Kombi dolabı" ? "Sadece kombi" : p && parentOf(p)?.label;
  const trashCount = unit > 0 ? editor.trash().length : 0;

  const statusText = isGuest ? "Yerel taslak" : statusLabels[cloudStatus];
  const statusWarn =
    !isGuest && ["offline", "conflict", "failed"].includes(cloudStatus);

  const levelActive = laserHud.levelMode !== "off";

  const reticleState =
    slot === "laser"
      ? "laser"
      : slot === "cabinet"
        ? "cabinet"
        : carrying
          ? view?.invalid
            ? "invalid"
            : "valid"
          : hovered
            ? furnitureTool
            : "idle";

  const carryWall = carryTelemetry?.wallMetrics ?? null;
  const clearanceSummary = carryWall
    ? formatWallMountSummary(carryWall)
    : carryTelemetry
      ? formatRelativeClearanceSummary(carryTelemetry.clearances)
      : "";
  const carryWallEdgeText = carryWall?.nearestEdge
    ? [
        carryWall.nearestEdge.distanceCm <= 1
          ? `${carryWall.nearestEdge.fullLabel}a bitişik`
          : `${carryWall.nearestEdge.fullLabel} ${carryWall.nearestEdge.distanceCm} cm`,
        carryWall.oppositeEdge && carryWall.oppositeEdge.distanceCm <= 380
          ? `${carryWall.oppositeEdge.shortLabel} ${carryWall.oppositeEdge.distanceCm} cm`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const carryWallEdgeCompact = carryWall?.nearestEdge
    ? [
        carryWall.nearestEdge.distanceCm <= 1
          ? `${carryWall.nearestEdge.shortLabel} 0 cm`
          : `${carryWall.nearestEdge.shortLabel} ${carryWall.nearestEdge.distanceCm} cm`,
        carryWall.oppositeEdge && carryWall.oppositeEdge.distanceCm <= 300
          ? `${carryWall.oppositeEdge.shortLabel} ${carryWall.oppositeEdge.distanceCm} cm`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const carryWallHeightText = carryWall
    ? carryWall.isCompactFixture
      ? `Yerden ${carryWall.bottomHeightCm} cm (aks ${carryWall.centerHeightCm} cm)`
      : `Yerden ${carryWall.bottomHeightCm} cm`
    : "";
  const carryWallHeightCompact = carryWall
    ? carryWall.isCompactFixture
      ? `Yerden ${carryWall.bottomHeightCm} cm · Aks ${carryWall.centerHeightCm} cm`
      : `Yerden ${carryWall.bottomHeightCm} cm`
    : "";

  const hoverMoved =
    hovered?.kind === "piece"
      ? isPieceMovedFromOrigin(hovered.piece, hovered.move)
      : false;
  const hoverHintItems = !hovered
    ? []
    : hovered.kind === "piece"
      ? getHoverQuickActions({
          tool: furnitureTool,
          locked,
          canRotate: canPieceRotateInPlace(
            hovered.piece,
            canPark(hovered.piece),
            hovered.move,
          ),
          movedFromOrigin: hoverMoved,
          isCopyPiece: isCopy(hovered.piece),
        })
      : furnitureTool === "delete"
        ? [{ key: locked ? "Sol Tık / Del" : "Tık / Del", label: "Sil" }]
        : furnitureTool === "copy"
          ? [
              { key: locked ? "Sol Tık / C" : "Tık / C", label: "Kopyala" },
              { key: "Del", label: "Sil" },
            ]
          : [
              { key: locked ? "Sol Tık / E" : "E", label: "Taşı" },
              { key: "Q/R", label: "Döndür" },
              { key: "C", label: "Kopyala" },
              { key: "O", label: "Ölçü/Renk" },
              { key: "Del", label: "Sil" },
            ];

  const carriedPiece = carrying ? view?.piece : undefined;
  const canRotateCarried = carriedPiece
    ? !shouldBlockCarryWallRotate(carriedPiece.mode, !!view?.forced) &&
      carriedPiece.label !== "Spot"
    : false;
  const displayCarryReason =
    view?.forced && view?.reason === "Düz bir duvar seç"
      ? "Boş zemin seç · Biraz geri çekil"
      : view?.reason || "Yer uygun değil";
  const shortcutItems = getDesktopShortcutHints({
    slot,
    locked,
    carrying,
    pendingCopy: !!view?.pendingCopy,
    wallCarrying: carrying && carriedPiece?.mode === "wall" && !view?.forced,
    canParkCarried: carriedPiece ? canPark(carriedPiece) : false,
    forcedFloorPark: !!view?.forced,
    canRotateCarried,
    laserSubTool: laserHud.subTool,
    levelActive,
    cabinetArmed: !!cabinetHud.armedLabel || cabinetHud.moving,
    compareOriginal,
  });

  const showTopUtilities =
    !locked &&
    !overlayOpen &&
    !compareOriginal &&
    !view?.library &&
    isFurnitureSlot(slot) &&
    (isDesktopFine ||
      (!carrying &&
        (!!view?.undo ||
          !!view?.redo ||
          (!!onToggleCompare && mode === "personal"))));

  const showFpsPrompt =
    !locked &&
    isDesktopFine &&
    !overlayOpen &&
    !view?.library &&
    !carrying &&
    !p &&
    isFurnitureSlot(slot);

  const mp = activeInspected?.kind === "piece" ? activeInspected.piece : null;
  const mMove = mp ? editor.position(mp) : null;
  const mMoved = mp && mMove ? isPieceMovedFromOrigin(mp, mMove) : false;
  const mCanRot = mp ? canPieceRotateInPlace(mp, canPark(mp), mMove ?? undefined) : false;
  const mCab =
    activeInspected?.kind === "cabinet" ? activeInspected.cabinet : null;
  const mCabObb =
    activeInspected?.kind === "cabinet" ? activeInspected.obb : null;

  return (
    <>
      {saveModal}

      {/* Compact Top-Center Edit Utility Strip (ONLY when unlocked in furniture slots) */}
      {showTopUtilities && (
        <div
          className={hud.topBar}
          role="toolbar"
          aria-label="Düzenleme araçları"
        >
          <button
            type="button"
            className={`${hud.statusPill} ${hud.hideMobile}`}
            data-warn={statusWarn}
            data-guest={isGuest}
            disabled={!statusWarn && !isGuest}
            title={
              isGuest
                ? "Değişiklikler tarayıcıda saklanır. Buluta kaydetmek için giriş yapın."
                : statusText
            }
            onClick={() => {
              if (isGuest) account.openDialog();
              else if (statusWarn) link.current?.retry();
            }}
          >
            <span className={hud.statusDot} aria-hidden="true" />
            <span>{statusText}</span>
          </button>

          <button
            type="button"
            className={hud.topBtn}
            aria-label="Geri al"
            title="Geri al (Ctrl+Z)"
            disabled={!view?.undo}
            onClick={() => {
              runEditableAction(() => {
                editor.history(true);
                playFpsSound("undo");
              });
            }}
          >
            <Undo2 />
          </button>
          <button
            type="button"
            className={hud.topBtn}
            aria-label="Yinele"
            title="Yinele (Ctrl+Y)"
            disabled={!view?.redo}
            onClick={() => {
              runEditableAction(() => {
                editor.history(false);
                playFpsSound("undo");
              });
            }}
          >
            <Redo2 />
          </button>

          <button
            type="button"
            className={`${hud.topBtn} ${hud.hideMobile}`}
            aria-label={muted ? "Sesleri aç" : "Sesleri kapat"}
            title={
              muted ? "Etkileşim seslerini aç" : "Etkileşim seslerini kapat"
            }
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setFpsSoundMuted(next);
              if (!next) playFpsSound("tool");
            }}
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </button>

          {onToggleCompare && mode === "personal" && (
            <button
              type="button"
              className={hud.topBtn}
              aria-label="Orijinalle karşılaştır"
              title="Aynı kameradan önce/sonra karşılaştır (B)"
              onClick={() => {
                onToggleCompare();
                playFpsSound("tool");
              }}
            >
              <Columns2 />
              <span className={hud.hideMobile}>
                {changeCount > 0 ? `Önce/Sonra (${changeCount})` : "Önce/Sonra"}
              </span>
            </button>
          )}

          {!isGuest && (
            <button
              type="button"
              className={`${hud.topBtn} ${hud.hideMobile}`}
              aria-label="Sürüm olarak kaydet"
              title="Sürüm olarak kaydet"
              onClick={() => {
                setSaveFeedback(null);
                setSaveDialogOpen(true);
              }}
            >
              <BookmarkPlus />
              <span>Sürüm</span>
            </button>
          )}

          <button
            type="button"
            className={`${hud.topBtn} ${hud.hideMobile}`}
            aria-label="JSON indir"
            title="Düzeni JSON olarak indir"
            onClick={downloadCurrentLayout}
          >
            <Download />
          </button>

          {!isGuest && (
            <button
              type="button"
              className={`${hud.topBtn} ${hud.hideMobile}`}
              aria-label="Hesabım"
              title={account.user?.username}
              onClick={() => account.openDialog()}
            >
              <UserRound />
            </button>
          )}
        </div>
      )}

      {/* Non-blocking Undo Toast */}
      {undoToast && (
        <div
          key={undoToast.id}
          data-testid="fps-undo-toast"
          className={hud.undoToast}
          role="status"
          aria-live="polite"
        >
          <span>{undoToast.label}</span>
          {undoToast.undoable && (
            <button
              type="button"
              className={hud.undoBtn}
              onClick={() => {
                if (undoToast.onUndo) {
                  undoToast.onUndo();
                  lastCustomUndoRef.current = null;
                  engineRef.current?.invalidateHover();
                  playFpsSound("undo");
                  setUndoToast(null);
                  return;
                }
                runEditableAction(() => {
                  editor.history(true);
                  playFpsSound("undo");
                  setUndoToast(null);
                });
              }}
            >
              <Undo2 size={13} />
              Geri al
            </button>
          )}
        </div>
      )}

      {/* Precision Dynamic Crosshair Reticle (ALWAYS live in FPS lock or when carrying) */}
      {(locked || carrying) && !view?.library && !overlayOpen && (
        <div
          data-testid="fps-reticle"
          className={hud.reticle}
          data-state={reticleState}
          aria-hidden="true"
        >
          <span className={hud.reticleRing} />
          <span className={hud.reticleCrossH} />
          <span className={hud.reticleCrossV} />
          <span className={hud.reticleDot} />
        </div>
      )}

      {/* Diegetic Crosshair Readout — Carrying furniture (in FPS) */}
      {!overlayOpen && !view?.library && carrying && p && locked && (
        <div
          data-testid="fps-carry-readout"
          className={hud.targetReadout}
          data-tone={view?.invalid ? "invalid" : "valid"}
          role="status"
        >
          <span className={hud.targetTitle}>
            {p.label}
            {!carryWall && (
              <>
                {" · "}
                {view?.angle ?? 0}°{view?.narrow ? " · 58 cm" : ""}
              </>
            )}
          </span>
          {carryWall ? (
            <span
              data-testid="fps-wall-metrics"
              className={hud.wallMetricLine}
            >
              {carryWallEdgeText && (
                <span className={hud.wallMetricEdge}>{carryWallEdgeText}</span>
              )}
              {carryWallEdgeText && carryWallHeightText && (
                <span className={hud.wallMetricSep} aria-hidden="true">
                  ·
                </span>
              )}
              <span className={hud.wallMetricHeight}>{carryWallHeightText}</span>
            </span>
          ) : (
            clearanceSummary && (
              <span className={hud.targetMeta}>{clearanceSummary}</span>
            )
          )}
          <span className={hud.targetHintRow}>
            {view?.invalid ? (
              <span className={hud.targetHint}>{displayCarryReason}</span>
            ) : view?.pendingCopy ? (
              <>
                <span className={hud.hintItem}>
                  <kbd>Sol Tık</kbd>
                  <span>Bırak</span>
                </span>
                <span className={hud.hintItem}>
                  <kbd>Shift+Tık</kbd>
                  <span>Çoklu</span>
                </span>
              </>
            ) : (
              <>
                <span className={hud.hintItem}>
                  <kbd>Sol Tık</kbd>
                  <span>Bırak</span>
                </span>
                {p.mode === "wall" && canPark(p) && (
                  <span className={hud.hintItem}>
                    <kbd>T</kbd>
                    <span>{view?.forced ? "Duvara tak" : "Zemine al"}</span>
                  </span>
                )}
              </>
            )}
          </span>
        </div>
      )}

      {/* Diegetic Crosshair Readout — Hovering furniture OR placed cabinet (Desktop ONLY — mobile uses Thumb Inspect Sheet!) */}
      {isDesktopFine &&
        furnitureSlotActive &&
        !carrying &&
        !view?.library &&
        hovered && (
          <div
            data-testid="fps-target-readout"
            className={hud.targetReadout}
            data-tone={furnitureTool}
            role="status"
          >
            {hovered.kind === "piece" ? (
              <>
                <span className={hud.targetTitle}>
                  <span>{hovered.piece.label}</span>
                  {hoverMoved && (
                    <span className={hud.movedPill}>
                      {isCopy(hovered.piece) ? "Kopya" : "Taşındı"}
                    </span>
                  )}
                </span>
                <span className={hud.targetMeta}>
                  {formatPieceDimsCm(hovered.piece.size)}
                  {hovered.wallMetrics ? (
                    <>
                      {" · "}
                      {formatWallMountSummary(hovered.wallMetrics, { compact: true })}
                    </>
                  ) : (
                    <>
                      {" · "}
                      {mountLabel(hovered.piece.mode)}
                      {hovered.nearestWallCm !== null && (
                        <>
                          {" · "}
                          {hovered.nearestWallCm <= 1
                            ? "Duvara bitişik"
                            : `Duvara ${hovered.nearestWallCm} cm`}
                        </>
                      )}
                    </>
                  )}
                </span>
              </>
            ) : (
              <>
                <span className={hud.targetTitle}>
                  <span>{hovered.cabinet.label}</span>
                  <span className={hud.movedPill}>Dolap</span>
                </span>
                <span className={hud.targetMeta}>
                  {hovered.cabinet.widthCm} × {hovered.cabinet.depthCm} ×{" "}
                  {hovered.cabinet.heightCm} cm
                  {hovered.cabinet.elevationCm > 0
                    ? ` · Yerden ${hovered.cabinet.elevationCm} cm`
                    : " · Zeminde"}
                </span>
              </>
            )}
            <span className={hud.targetHintRow}>
              {hoverHintItems.map((item) => (
                <span key={item.key} className={hud.hintItem}>
                  <kbd>{item.key}</kbd>
                  <span>{item.label}</span>
                </span>
              ))}
            </span>
          </div>
        )}

      {/* Diegetic Crosshair Readout — FPS Laser Measurement (4 Ölçüm) */}
      {!overlayOpen && locked && slot === "laser" && !laserHud.noteComposing && (
        <div
          data-testid="fps-laser-readout"
          className={hud.targetReadout}
          data-tone="laser"
          role="status"
        >
          <span className={hud.targetTitle}>
            {LASER_SUBTOOL_LABELS[laserHud.subTool]}
            {levelActive ? ` · 360° +${Math.round(laserHud.levelKotCm)} cm` : ""}
          </span>
          {laserHud.liveDistanceText ? (
            <span className={hud.targetMetricBig}>
              {laserHud.liveDistanceText}
            </span>
          ) : (
            <span className={hud.targetMeta}>
              {laserHud.feedback ||
                (laserHud.subTool === "measure"
                  ? laserHud.hasAnchor
                    ? "2. noktaya tıklayın"
                    : "1. noktaya tıklayın"
                  : laserHud.subTool === "pin"
                    ? "İşaret koymak için tıklayın"
                    : laserHud.subTool === "note"
                      ? "Duvar notu için noktaya tıklayın"
                      : laserHud.hasAnchor
                        ? "Okun ucuna tıklayın"
                        : "Okun başlangıcına tıklayın")}
            </span>
          )}
          <span className={hud.targetHintRow}>
            <span className={hud.hintItem}>
              <kbd>Sol Tık</kbd>
              <span>{laserHud.hasAnchor ? "Bitir" : "Seç"}</span>
            </span>
            {laserHud.hasAnchor && (
              <span className={hud.hintItem}>
                <kbd>Sağ Tık</kbd>
                <span>İptal</span>
              </span>
            )}
            <span className={hud.hintItem}>
              <kbd>V</kbd>
              <span>Alt Mod</span>
            </span>
            <span className={hud.hintItem}>
              <kbd>L</kbd>
              <span>360°</span>
            </span>
          </span>
        </div>
      )}

      {/* Diegetic Crosshair Readout — FPS Cabinet Placement (5 Dolap) */}
      {!overlayOpen && locked && slot === "cabinet" && (
        <div
          data-testid="fps-cabinet-readout"
          className={hud.targetReadout}
          data-tone="cabinet"
          role="status"
        >
          <span className={hud.targetTitle}>
            {cabinetHud.armedLabel ??
              (cabinetHud.moving
                ? "Dolabı Yeni Duvara Taşı"
                : cabinetHud.selectedLabel ?? "Dolap & Cihaz")}
          </span>
          <span className={hud.targetHintRow}>
            {cabinetHud.armedLabel || cabinetHud.moving ? (
              <span className={hud.hintItem}>
                <kbd>Sol Tık</kbd>
                <span>Duvara Yerleştir</span>
              </span>
            ) : (
              <span className={hud.hintItem}>
                <kbd>Sol Tık</kbd>
                <span>Dolap Seç</span>
              </span>
            )}
            <span className={hud.hintItem}>
              <kbd>Esc</kbd>
              <span>Ölçü Panelini Aç</span>
            </span>
          </span>
        </div>
      )}

      {/* Single-Row Contextual Action Bar above Hotbar (Desktop unlocked selection & carrying) */}
      {isDesktopFine &&
        !overlayOpen &&
        !view?.library &&
        isFurnitureSlot(slot) &&
        p &&
        (!locked || !!group || !!kitchen || canPark(p)) && (
          <div
            data-testid="fps-context-bar"
            data-carrying={carrying}
            className={hud.contextBar}
            data-warn={!!view?.invalid}
            role="status"
          >
            <div className={hud.contextInfo}>
              <strong>{p.label}</strong>
              {!carryWall && (
                <span>
                  {view?.angle ?? 0}°{view?.narrow ? " · 58 cm" : ""}
                </span>
              )}
              {carrying && carryWall ? (
                <span
                  data-testid="fps-context-metrics"
                  className={hud.wallMetricLine}
                >
                  {carryWallEdgeCompact && (
                    <span className={hud.wallMetricEdge}>
                      {carryWallEdgeCompact}
                    </span>
                  )}
                  {carryWallEdgeCompact && carryWallHeightText && (
                    <span className={hud.wallMetricSep} aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span className={hud.wallMetricHeight}>
                    {carryWallHeightText}
                  </span>
                </span>
              ) : carrying && !view?.invalid && clearanceSummary ? (
                <span data-testid="fps-context-metrics">
                  · {clearanceSummary}
                </span>
              ) : null}
              {view?.invalid && (
                <span className={hud.contextWarn}>· {displayCarryReason}</span>
              )}
            </div>

            {!carrying && !locked && (
              <button
                type="button"
                className={`${hud.ctxBtn} ${hud.ctxBtnPrimary}`}
                title="Eline al ve taşı (E)"
                onClick={() => {
                  const target = p;
                  runEditableAction(() => {
                    editor.lift();
                    applyInitialCarryReach(target);
                    playFpsSound("pick");
                  });
                }}
              >
                <Hand />
                Eline al
              </button>
            )}

            {carrying && !locked && (
              <button
                type="button"
                className={`${hud.ctxBtn} ${hud.ctxBtnPrimary}`}
                disabled={!!view?.invalid}
                onClick={() => commitCarry(false)}
              >
                <Check />
                Yerleştir
              </button>
            )}

            {(!wall || (canPark(p) && !!view?.forced)) && p.label !== "Spot" && !locked && (
              <>
                <button
                  type="button"
                  className={hud.ctxBtn}
                  title="Sola 90° (Q)"
                  aria-label="Sola 90 derece döndür"
                  onClick={() => {
                    editor.rotate(90);
                    playFpsSound("rotate");
                  }}
                >
                  <RotateCcw />
                  <span>90°</span>
                </button>
                <button
                  type="button"
                  className={hud.ctxBtn}
                  title="Sağa 90° (R)"
                  aria-label="Sağa 90 derece döndür"
                  onClick={() => {
                    editor.rotate(-90);
                    playFpsSound("rotate");
                  }}
                >
                  <RotateCw />
                </button>
              </>
            )}

            {canPark(p) && (
              <button
                type="button"
                className={hud.ctxBtn}
                title="Zemin / Duvar geçişi (T)"
                onClick={editor.park}
              >
                {view?.forced ? "Duvara tak" : "Zemine al"}
              </button>
            )}

            {group && (
              <button
                type="button"
                className={hud.ctxBtn}
                title="Grup ayarı (G)"
                onClick={editor.toggleGroup}
              >
                {groupHint}
              </button>
            )}

            {kitchen && (
              <button
                type="button"
                className={hud.ctxBtn}
                title="Mutfak yerleşimi (K)"
                onClick={editor.planKitchen}
              >
                Kombi karşıya
              </button>
            )}

            {!view?.pendingCopy && !locked && (
              <button
                type="button"
                className={hud.ctxBtn}
                title="Kopyala (C)"
                aria-label="Kopyala"
                onClick={() => {
                  startAdd(p.id, "copy");
                }}
              >
                <Copy />
              </button>
            )}

            {!view?.pendingCopy && !locked && (
              <button
                type="button"
                className={`${hud.ctxBtn} ${hud.ctxBtnDanger}`}
                title="Sil (Del)"
                aria-label="Sil"
                onClick={() => {
                  const pos = editor.position(p);
                  runEditableAction(() => {
                    editor.erase();
                    engineRef.current?.invalidateHover();
                    playFpsSound("delete");
                    engineRef.current?.triggerPulse(
                      [pos[0], pos[1], pos[2]],
                      p.size,
                      0xff5d47,
                    );
                    showUndoToast(`“${p.label}” silindi`);
                  });
                }}
              >
                <Trash2 />
              </button>
            )}

            {!carrying && !isCopy(p) && view?.changed && !locked && (
              <button
                type="button"
                className={hud.ctxBtn}
                title="İlk konuma getir"
                aria-label="İlk konuma getir"
                onClick={() => {
                  editor.reset();
                  engineRef.current?.invalidateHover();
                  playFpsSound("undo");
                }}
              >
                <Home />
              </button>
            )}

            {!locked && (
              <button
                type="button"
                className={hud.ctxBtn}
                title="İptal (Sağ tık)"
                aria-label="İptal"
                onClick={() => {
                  editor.clear();
                  playFpsSound("tool");
                }}
              >
                <X />
              </button>
            )}
          </div>
        )}

      {/* Categorized Visual Catalog Drawer */}
      {view?.library && (
        <Library
          editor={editor}
          unit={unit}
          onAdd={(id) => startAdd(id)}
          onAfterPick={() => {
            playFpsSound("pick");
            if (reopenLockRef.current || isDesktopFine) {
              reopenLockRef.current = false;
              fps();
            }
          }}
        />
      )}

      {/* Unified Bottom Dock: Desktop House Flipper Hotbar + Dedicated Mobile Touch Bar */}
      {!overlayOpen && (
        <div className={hud.bottomDock}>
          {showFpsPrompt && (
            <button
              type="button"
              data-testid="fps-lock-prompt"
              className={hud.fpsPrompt}
              onClick={fps}
            >
              <Crosshair />
              <span>Sahneye tıkla · FPS modunda dolaş</span>
            </button>
          )}

          {/* Desktop Unified House Flipper Hotbar */}
          <nav
            data-testid="fps-hotbar"
            className={hud.hotbar}
            aria-label="FPS araç çubuğu"
          >
            <button
              type="button"
              className={hud.toolBtn}
              data-tool="move"
              data-active={!view?.library && !metrajOpen && slot === "move"}
              aria-pressed={!view?.library && !metrajOpen && slot === "move"}
              title="FPS modunda dolaş, eşya taşı ve döndür (1)"
              onClick={() => {
                onSelectSlot("move");
                playFpsSound("tool");
              }}
            >
              <span className={hud.keyBadge}>1</span>
              <Move />
              <span>Taşı</span>
            </button>

            <button
              type="button"
              className={hud.toolBtn}
              data-tool="copy"
              data-active={!view?.library && !metrajOpen && slot === "copy"}
              aria-pressed={!view?.library && !metrajOpen && slot === "copy"}
              title="Nişangâhtaki eşyayı tek tıkla kopyala (2)"
              onClick={() => {
                onSelectSlot("copy");
                playFpsSound("tool");
              }}
            >
              <span className={hud.keyBadge}>2</span>
              <Copy />
              <span>Kopyala</span>
            </button>

            <button
              type="button"
              className={hud.toolBtn}
              data-tool="delete"
              data-active={!view?.library && !metrajOpen && slot === "delete"}
              aria-pressed={!view?.library && !metrajOpen && slot === "delete"}
              title="Nişangâhtaki eşyayı tek tıkla sil (3)"
              onClick={() => {
                onSelectSlot("delete");
                playFpsSound("tool");
              }}
            >
              <span className={hud.keyBadge}>3</span>
              <Trash2 />
              <span>Sil</span>
              {trashCount > 0 && (
                <span
                  className={hud.trashCount}
                  aria-label={`${trashCount} silinen eşya`}
                >
                  {trashCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className={hud.toolBtn}
              data-tool="laser"
              data-active={!view?.library && !metrajOpen && slot === "laser"}
              aria-pressed={!view?.library && !metrajOpen && slot === "laser"}
              title="FPS nişangâhıyla ölçüm, işaret, duvar notu ve 360° lazer (4)"
              onClick={() => {
                onSelectSlot("laser");
                playFpsSound("tool");
              }}
            >
              <span className={hud.keyBadge}>4</span>
              <Ruler />
              <span>Ölçüm</span>
            </button>

            <button
              type="button"
              className={hud.toolBtn}
              data-tool="cabinet"
              data-active={!view?.library && !metrajOpen && slot === "cabinet"}
              aria-pressed={!view?.library && !metrajOpen && slot === "cabinet"}
              title="Özel ölçülü dolap ve beyaz eşya dene (5)"
              onClick={() => {
                onSelectSlot("cabinet");
                playFpsSound("tool");
              }}
            >
              <span className={hud.keyBadge}>5</span>
              <Box />
              <span>Dolap</span>
            </button>

            <span className={hud.dockDivider} aria-hidden="true" />

            <button
              type="button"
              className={hud.toolBtn}
              data-tool="catalog"
              data-active={!!view?.library}
              aria-pressed={!!view?.library}
              disabled={unit <= 0}
              title="Eşya kataloğu (Tab veya I)"
              onClick={toggleCatalog}
            >
              <span className={hud.keyBadge}>Tab</span>
              <Plus />
              <span>Katalog</span>
            </button>

            <button
              type="button"
              className={hud.toolBtn}
              data-tool="metraj"
              data-active={metrajOpen}
              aria-pressed={metrajOpen}
              title="Otomatik Metraj Özeti (J)"
              onClick={() => {
                onToggleMetraj();
                playFpsSound("tool");
              }}
            >
              <span className={hud.keyBadge}>J</span>
              <ClipboardList />
              <span>Metraj</span>
            </button>

            {levelActive && (
              <button
                type="button"
                className={hud.toolBtn}
                data-tool="level"
                data-color={laserHud.levelColor}
                title="360° Kot Lazerini kapat (L) · Yükseklik: [ / ]"
                onClick={onToggleLevelLaser}
              >
                <span className={hud.keyBadge}>L</span>
                <Radar />
                <span>+{Math.round(laserHud.levelKotCm)} cm</span>
              </button>
            )}
          </nav>

          {/* 1-Line Live Desktop Keycap Whisper */}
          <div
            data-testid="fps-shortcut-strip"
            className={hud.shortcutStrip}
            aria-hidden="true"
          >
            {shortcutItems.map((item) => (
              <span key={item.key} className={hud.shortcutItem}>
                <kbd>{item.key}</kbd>
                <span>{item.label}</span>
              </span>
            ))}
          </div>

          {/* Mobile Thumb-Zone Inspect Sheet (replaces dock cleanly when a piece OR placed cabinet is tapped) */}
          {mobileBottomMode === "inspect" &&
            activeInspected?.kind === "piece" &&
            mp &&
            mMove && (
              <section
                data-testid="mobile-inspect-sheet"
                className={hud.mobileSheet}
                aria-label={`${mp.label} işlemleri`}
              >
                <div className={hud.mobileSheetHeader}>
                  <div className={hud.mobileSheetInfo}>
                    <div className={hud.mobileSheetTitleRow}>
                      <strong>{mp.label}</strong>
                      {mMoved && (
                        <span className={hud.movedPill}>
                          {isCopy(mp) ? "Kopya" : "Taşındı"}
                        </span>
                      )}
                    </div>
                    {activeInspected.wallMetrics ? (
                      <>
                        <span className={hud.mobileSheetMeta}>
                          {formatPieceDimsCm(mp.size)} · {mountLabel(mp.mode)}
                        </span>
                        <span
                          data-testid="mobile-inspect-wall-metrics"
                          className={hud.mobileWallMetricLine}
                        >
                          {activeInspected.wallMetrics.nearestEdge && (
                            <span className={hud.wallMetricEdge}>
                              {activeInspected.wallMetrics.nearestEdge.distanceCm <= 1
                                ? `${activeInspected.wallMetrics.nearestEdge.shortLabel} 0 cm`
                                : `${activeInspected.wallMetrics.nearestEdge.shortLabel} ${activeInspected.wallMetrics.nearestEdge.distanceCm} cm`}
                              {activeInspected.wallMetrics.oppositeEdge &&
                                activeInspected.wallMetrics.oppositeEdge.distanceCm <= 300 &&
                                ` · ${activeInspected.wallMetrics.oppositeEdge.shortLabel} ${activeInspected.wallMetrics.oppositeEdge.distanceCm} cm`}
                            </span>
                          )}
                          {activeInspected.wallMetrics.nearestEdge && (
                            <span className={hud.wallMetricSep} aria-hidden="true">
                              ·
                            </span>
                          )}
                          <span className={hud.wallMetricHeight}>
                            {activeInspected.wallMetrics.isCompactFixture
                              ? `Yerden ${activeInspected.wallMetrics.bottomHeightCm} cm · Aks ${activeInspected.wallMetrics.centerHeightCm} cm`
                              : `Yerden ${activeInspected.wallMetrics.bottomHeightCm} cm`}
                          </span>
                        </span>
                      </>
                    ) : (
                      <span className={hud.mobileSheetMeta}>
                        {formatPieceDimsCm(mp.size)} · {mountLabel(mp.mode)}
                        {activeInspected.nearestWallCm !== null &&
                          (activeInspected.nearestWallCm <= 1
                            ? " · Duvara bitişik"
                            : ` · Duvara ${activeInspected.nearestWallCm} cm`)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={hud.mobileSheetClose}
                    aria-label="Seçimi kapat"
                    onClick={() => {
                      setInspectedHit(null);
                      engineRef.current?.setPinnedTarget(null);
                      playFpsSound("tool");
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className={hud.mobileSheetActions}>
                  <button
                    type="button"
                    className={`${hud.mobileActBtn} ${hud.mobileActPrimary}`}
                    onClick={() => {
                      const targetPiece = mp;
                      setInspectedHit(null);
                      engineRef.current?.setPinnedTarget(null);
                      pickUpPiece(targetPiece);
                    }}
                  >
                    <Hand size={17} />
                    <span>Taşı</span>
                  </button>

                  {mCanRot && (
                    <button
                      type="button"
                      className={hud.mobileActBtn}
                      onClick={() => {
                        const targetPiece = mp;
                        const prevAngle = mMove[3];
                        runEditableAction(() => {
                          editor.select(targetPiece.id);
                          editor.cancel();
                          editor.rotate(-90);
                          const afterMove = editor.position(targetPiece);
                          editor.clear();
                          engineRef.current?.invalidateHover();
                          if (afterMove[3] !== prevAngle) {
                            playFpsSound("rotate");
                            setInspectedHit((prev) =>
                              prev &&
                              prev.kind === "piece" &&
                              prev.piece.id === targetPiece.id
                                ? { ...prev, move: afterMove }
                                : prev,
                            );
                            engineRef.current?.setPinnedTarget({
                              kind: "piece",
                              id: targetPiece.id,
                            });
                            showUndoToast(`“${targetPiece.label}” 90° döndürüldü`, true);
                          } else {
                            playFpsSound("invalid");
                            showUndoToast(
                              "Bu açıda sığmıyor · Taşı ile yer açın",
                              false,
                            );
                          }
                        });
                      }}
                    >
                      <RotateCw size={17} />
                      <span>90°</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className={hud.mobileActBtn}
                    onClick={() => {
                      const targetId = mp.id;
                      setInspectedHit(null);
                      engineRef.current?.setPinnedTarget(null);
                      startAdd(targetId, "copy");
                    }}
                  >
                    <Copy size={17} />
                    <span>Kopyala</span>
                  </button>

                  <button
                    type="button"
                    className={`${hud.mobileActBtn} ${hud.mobileActDanger}`}
                    onClick={() => {
                      setInspectedHit(null);
                      engineRef.current?.setPinnedTarget(null);
                      deletePieceNow(
                        mp.id,
                        mp.label,
                        [mMove[0], mMove[1], mMove[2]],
                        mp.size,
                      );
                    }}
                  >
                    <Trash2 size={17} />
                    <span>Sil</span>
                  </button>
                </div>

                {!isCopy(mp) && mMoved && (
                  <div className={hud.mobileSheetExtras}>
                    <button
                      type="button"
                      className={hud.mobileExtraBtn}
                      onClick={() => {
                        const targetPiece = mp;
                        runEditableAction(() => {
                          editor.select(targetPiece.id);
                          editor.cancel();
                          editor.reset();
                          editor.clear();
                          engineRef.current?.invalidateHover();
                          const restored = editor.position(targetPiece);
                          setInspectedHit((prev) =>
                            prev &&
                            prev.kind === "piece" &&
                            prev.piece.id === targetPiece.id
                              ? { ...prev, move: restored }
                              : prev,
                          );
                          engineRef.current?.setPinnedTarget({
                            kind: "piece",
                            id: targetPiece.id,
                          });
                          playFpsSound("undo");
                          showUndoToast(`“${targetPiece.label}” ilk konumuna alındı`, true);
                        });
                      }}
                    >
                      <Home size={14} />
                      <span>İlk konuma al</span>
                    </button>
                  </div>
                )}
              </section>
            )}

          {mobileBottomMode === "inspect" &&
            activeInspected?.kind === "cabinet" &&
            mCab &&
            mCabObb && (
              <section
                data-testid="mobile-inspect-sheet"
                data-target-kind="cabinet"
                className={hud.mobileSheet}
                aria-label={`${mCab.label} işlemleri`}
              >
                <div className={hud.mobileSheetHeader}>
                  <div className={hud.mobileSheetInfo}>
                    <div className={hud.mobileSheetTitleRow}>
                      <strong>{mCab.label}</strong>
                      <span className={hud.movedPill}>Dolap</span>
                    </div>
                    <span className={hud.mobileSheetMeta}>
                      {mCab.widthCm} × {mCab.depthCm} × {mCab.heightCm} cm
                      {mCab.elevationCm > 0
                        ? ` · Yerden ${mCab.elevationCm} cm`
                        : " · Zeminde"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={hud.mobileSheetClose}
                    aria-label="Seçimi kapat"
                    onClick={() => {
                      setInspectedHit(null);
                      engineRef.current?.setPinnedTarget(null);
                      playFpsSound("tool");
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className={hud.mobileSheetActions}>
                  <button
                    type="button"
                    className={`${hud.mobileActBtn} ${hud.mobileActPrimary}`}
                    onClick={() => moveCabinetNow(mCab)}
                  >
                    <Hand size={17} />
                    <span>Taşı</span>
                  </button>

                  <button
                    type="button"
                    className={hud.mobileActBtn}
                    onClick={() => rotateCabinetNow(mCab, mCabObb, 1)}
                  >
                    <RotateCw size={17} />
                    <span>90°</span>
                  </button>

                  <button
                    type="button"
                    className={hud.mobileActBtn}
                    onClick={() => duplicateCabinetNow(mCab)}
                  >
                    <Copy size={17} />
                    <span>Kopyala</span>
                  </button>

                  <button
                    type="button"
                    className={hud.mobileActBtn}
                    onClick={() => inspectCabinetInPanelNow(mCab)}
                  >
                    <SlidersHorizontal size={17} />
                    <span>Ölçü</span>
                  </button>

                  <button
                    type="button"
                    className={`${hud.mobileActBtn} ${hud.mobileActDanger}`}
                    onClick={() => deleteCabinetNow(mCab, mCabObb)}
                  >
                    <Trash2 size={17} />
                    <span>Sil</span>
                  </button>
                </div>
              </section>
            )}

          {/* Mobile Thumb-Zone Carry Sheet (replaces dock cleanly while carrying furniture) */}
          {mobileBottomMode === "carry" && p && (
            <section
              data-testid="mobile-carry-sheet"
              className={hud.mobileSheet}
              data-warn={!!view?.invalid}
              aria-label={`${p.label} yerleştirme`}
            >
              <div className={hud.mobileSheetHeader}>
                <div className={hud.mobileSheetInfo}>
                  <div className={hud.mobileSheetTitleRow}>
                    <strong>{p.label}</strong>
                    {!carryWall && (
                      <span className={hud.mobileSheetAngle}>
                        {view?.angle ?? 0}°{view?.narrow ? " · 58 cm" : ""}
                      </span>
                    )}
                  </div>
                  {carryWall ? (
                    <>
                      <span
                        data-testid="mobile-wall-metrics"
                        className={hud.mobileWallMetricLine}
                      >
                        {carryWallEdgeCompact && (
                          <span className={hud.wallMetricEdge}>
                            {carryWallEdgeCompact}
                          </span>
                        )}
                        {carryWallEdgeCompact && carryWallHeightCompact && (
                          <span className={hud.wallMetricSep} aria-hidden="true">
                            ·
                          </span>
                        )}
                        <span className={hud.wallMetricHeight}>
                          {carryWallHeightCompact}
                        </span>
                      </span>
                      {view?.invalid && (
                        <span className={hud.mobileSheetWarn}>
                          {displayCarryReason}
                        </span>
                      )}
                    </>
                  ) : view?.invalid ? (
                    <span className={hud.mobileSheetWarn}>
                      {displayCarryReason}
                    </span>
                  ) : (
                    <span className={hud.mobileSheetMeta}>
                      {clearanceSummary || "Kamerayla hedefleyin, yerleştirin"}
                    </span>
                  )}
                </div>
              </div>

              <div className={hud.mobileCarryRow}>
                <button
                  type="button"
                  className={hud.mobileActBtn}
                  aria-label="İptal"
                  onClick={() => {
                    editor.clear();
                    playFpsSound("tool");
                  }}
                >
                  <X size={18} />
                  <span>İptal</span>
                </button>

                {(!wall || !!view?.forced) && (
                  <>
                    <button
                      type="button"
                      className={hud.mobileActBtn}
                      aria-label="Yaklaştır"
                      onClick={() => {
                        editor.range(-0.35);
                        playFpsSound("tool");
                      }}
                    >
                      <Minus size={18} />
                      <span>Yakın</span>
                    </button>

                    <button
                      type="button"
                      className={hud.mobileActBtn}
                      aria-label="Uzaklaştır"
                      onClick={() => {
                        editor.range(0.35);
                        playFpsSound("tool");
                      }}
                    >
                      <Plus size={18} />
                      <span>Uzak</span>
                    </button>
                  </>
                )}

                {canPark(p) && (
                  <button
                    type="button"
                    className={hud.mobileActBtn}
                    aria-label={view?.forced ? "Duvara tak" : "Zemine al"}
                    onClick={() => {
                      editor.park();
                      playFpsSound("tool");
                    }}
                  >
                    <Columns2 size={17} />
                    <span>{view?.forced ? "Duvara" : "Zemine"}</span>
                  </button>
                )}

                {(!wall || (canPark(p) && !!view?.forced)) && p.label !== "Spot" && (
                  <button
                    type="button"
                    className={hud.mobileActBtn}
                    aria-label="90 derece döndür"
                    onClick={() => {
                      editor.rotate(-90);
                      playFpsSound("rotate");
                    }}
                  >
                    <RotateCw size={18} />
                    <span>90°</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`${hud.mobileActBtn} ${hud.mobileActConfirm}`}
                  disabled={!!view?.invalid}
                  onClick={() => commitCarry(false)}
                >
                  <Check size={18} />
                  <span>Yerleştir</span>
                </button>
              </div>

              {(!!group || !!kitchen) && (
                <div className={hud.mobileSheetExtras}>
                  {group && (
                    <button
                      type="button"
                      className={hud.mobileExtraBtn}
                      onClick={editor.toggleGroup}
                    >
                      {groupHint}
                    </button>
                  )}
                  {kitchen && (
                    <button
                      type="button"
                      className={hud.mobileExtraBtn}
                      onClick={editor.planKitchen}
                    >
                      Kombi karşıya
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Dedicated Mobile Touch Bar (ZERO keyboard badges, >= 46px tap targets, mutually exclusive with sheets) */}
          {mobileBottomMode === "dock" && (
            <nav
              data-testid="mobile-touch-dock"
              className={hud.mobileDock}
              aria-label="Mobil araç çubuğu"
            >
              <button
                type="button"
                className={hud.mobileBtn}
                data-tool="move"
                data-active={!view?.library && !metrajOpen && isFurnitureSlot(slot)}
                aria-pressed={!view?.library && !metrajOpen && isFurnitureSlot(slot)}
                onClick={() => {
                  if (view?.library) editor.openLibrary();
                  onSelectSlot("move");
                }}
              >
                <Move />
                <span>Eşya</span>
              </button>

              <button
                type="button"
                className={hud.mobileBtn}
                data-tool="catalog"
                data-active={!!view?.library}
                aria-pressed={!!view?.library}
                disabled={unit <= 0}
                onClick={toggleCatalog}
              >
                <Plus />
                <span>Katalog</span>
              </button>

              <button
                type="button"
                className={hud.mobileBtn}
                data-tool="laser"
                data-active={!view?.library && !metrajOpen && slot === "laser"}
                aria-pressed={!view?.library && !metrajOpen && slot === "laser"}
                onClick={() => onSelectSlot("laser")}
              >
                <Ruler />
                <span>Ölçüm</span>
              </button>

              <button
                type="button"
                className={hud.mobileBtn}
                data-tool="cabinet"
                data-active={!view?.library && !metrajOpen && slot === "cabinet"}
                aria-pressed={!view?.library && !metrajOpen && slot === "cabinet"}
                onClick={() => onSelectSlot("cabinet")}
              >
                <Box />
                <span>Dolap</span>
              </button>

              <button
                type="button"
                className={hud.mobileBtn}
                data-tool="metraj"
                data-active={metrajOpen}
                aria-pressed={metrajOpen}
                onClick={onToggleMetraj}
              >
                <ClipboardList />
                <span>Metraj</span>
              </button>
            </nav>
          )}
        </div>
      )}
    </>
  );
}
