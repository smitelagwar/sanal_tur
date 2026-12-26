/**
 * Pure state, shortcut routing, and desktop-FPS vs mobile-touch coordination
 * for the unified House Flipper-style 3D FPS/FPV workspace.
 *
 * Strictly zero DOM / Three.js side effects so every rule is deterministically
 * verified with node:test.
 */

export type WorkspaceSlot = "move" | "copy" | "delete" | "laser" | "cabinet";

export type LaserSubTool = "measure" | "pin" | "note" | "draw";

export type WorkspaceOverlay =
  | "none"
  | "catalog"
  | "metraj"
  | "plan"
  | "help"
  | "gallery"
  | "dollhouse"
  | "cinema"
  | "pano";

export type ShortcutAction =
  | { type: "slot"; slot: WorkspaceSlot }
  | { type: "toggle-catalog" }
  | { type: "toggle-metraj" }
  | { type: "toggle-plan" }
  | { type: "toggle-help" }
  | { type: "toggle-dollhouse" }
  | { type: "toggle-cinema" }
  | { type: "toggle-pano" }
  | { type: "cycle-render-look" }
  | { type: "toggle-level" }
  | { type: "step-level"; deltaCm: number }
  | { type: "cycle-laser-subtool" }
  | { type: "toggle-night" }
  | { type: "toggle-compare" };

export type WorkspaceSlotMeta = {
  id: WorkspaceSlot;
  keyLabel: string;
  label: string;
  mobileLabel: string;
  title: string;
  accent: "teal" | "cyan" | "coral" | "sky" | "amber";
};

export const WORKSPACE_SLOTS: readonly WorkspaceSlotMeta[] = [
  {
    id: "move",
    keyLabel: "1",
    label: "Taşı",
    mobileLabel: "Taşı",
    title: "FPS modunda dolaş, eşyaları al, taşı ve döndür (1)",
    accent: "teal",
  },
  {
    id: "copy",
    keyLabel: "2",
    label: "Kopyala",
    mobileLabel: "Kopyala",
    title: "Nişangâhtaki eşyayı tek tıkla kopyala (2)",
    accent: "cyan",
  },
  {
    id: "delete",
    keyLabel: "3",
    label: "Sil",
    mobileLabel: "Sil",
    title: "Nişangâhtaki eşyayı tek tıkla sil (3)",
    accent: "coral",
  },
  {
    id: "laser",
    keyLabel: "4",
    label: "Ölçüm",
    mobileLabel: "Ölçüm",
    title: "FPS nişangâhıyla ölçüm, işaret, duvar notu ve 360° lazer (4)",
    accent: "sky",
  },
  {
    id: "cabinet",
    keyLabel: "5",
    label: "Dolap",
    mobileLabel: "Dolap",
    title: "Özel ölçülü dolap ve beyaz eşya yerleştir (5)",
    accent: "amber",
  },
] as const;

export const LASER_SUBTOOL_ORDER: readonly LaserSubTool[] = [
  "measure",
  "pin",
  "note",
  "draw",
] as const;

export const LASER_SUBTOOL_LABELS: Record<LaserSubTool, string> = {
  measure: "Ölçüm",
  pin: "İşaret",
  note: "Duvar Notu",
  draw: "Ok / Çizim",
};

export function nextLaserSubTool(current: LaserSubTool): LaserSubTool {
  const idx = LASER_SUBTOOL_ORDER.indexOf(current);
  if (idx < 0) return "measure";
  return LASER_SUBTOOL_ORDER[(idx + 1) % LASER_SUBTOOL_ORDER.length];
}

export function isFurnitureSlot(slot: WorkspaceSlot): boolean {
  return slot === "move" || slot === "copy" || slot === "delete";
}

export type ShortcutInput = {
  code: string;
  key?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  activeSlot: WorkspaceSlot;
  levelActive: boolean;
  /** True when user is typing in an input/textarea/select or a blocking modal dialog is open */
  blocked: boolean;
  /** True when furniture catalog, metraj, plan, or help overlay is currently open */
  overlay: WorkspaceOverlay;
};

/**
 * Pure global desktop FPS keyboard shortcut resolver.
 * Never intercepts WASD, Arrow keys, Shift, Q/R/C/E/Del/Ctrl+Z (handled by movement/furniture).
 */
export function resolveWorkspaceShortcut(
  input: ShortcutInput,
): ShortcutAction | null {
  if (input.blocked || input.repeat || input.ctrlKey || input.metaKey || input.altKey) {
    return null;
  }

  // Overlays only accept their own toggle key to close cleanly
  if (input.overlay !== "none") {
    if (
      input.overlay === "catalog" &&
      (input.code === "Tab" || input.code === "KeyI")
    ) {
      return { type: "toggle-catalog" };
    }
    if (input.overlay === "metraj" && input.code === "KeyJ") {
      return { type: "toggle-metraj" };
    }
    if (input.overlay === "plan" && input.code === "KeyM") {
      return { type: "toggle-plan" };
    }
    if (input.overlay === "help" && (input.code === "KeyH" || input.key === "?")) {
      return { type: "toggle-help" };
    }
    if (input.overlay === "dollhouse" && input.code === "KeyO") {
      return { type: "toggle-dollhouse" };
    }
    if (input.overlay === "cinema" && input.code === "KeyP") {
      return { type: "toggle-cinema" };
    }
    if (input.overlay === "pano" && input.code === "KeyG") {
      return { type: "toggle-pano" };
    }
    return null;
  }

  switch (input.code) {
    case "Digit1":
      return { type: "slot", slot: "move" };
    case "Digit2":
      return { type: "slot", slot: "copy" };
    case "Digit3":
      return { type: "slot", slot: "delete" };
    case "Digit4":
      return { type: "slot", slot: "laser" };
    case "Digit5":
      return { type: "slot", slot: "cabinet" };
    case "Tab":
    case "KeyI":
      return { type: "toggle-catalog" };
    case "KeyJ":
      return { type: "toggle-metraj" };
    case "KeyM":
      return { type: "toggle-plan" };
    case "KeyO":
      return { type: "toggle-dollhouse" };
    case "KeyP":
      return { type: "toggle-cinema" };
    case "KeyG":
      return { type: "toggle-pano" };
    case "KeyL":
      return { type: "toggle-level" };
    case "KeyN":
      return { type: "toggle-night" };
    case "KeyB":
      return { type: "toggle-compare" };
    case "KeyH":
      return { type: "toggle-help" };
    case "KeyV":
      if (input.activeSlot === "laser") {
        return { type: "cycle-laser-subtool" };
      }
      return { type: "cycle-render-look" };
    case "BracketLeft":
    case "Minus":
      if (input.levelActive) {
        return { type: "step-level", deltaCm: -10 };
      }
      return null;
    case "BracketRight":
    case "Equal":
      if (input.levelActive) {
        return { type: "step-level", deltaCm: 10 };
      }
      return null;
    default:
      if (input.key === "?") {
        return { type: "toggle-help" };
      }
      return null;
  }
}

export type CanvasAutoLockContext = {
  isDesktopFinePointer: boolean;
  alreadyLocked: boolean;
  overlayOpen: boolean;
  carryingFurniture: boolean;
  /** True when user clicked directly on a wall/furniture while in unlocked laser/cabinet drawer editing */
  interactingWithUnlockedTool: boolean;
  pointerType: string;
  movedPx: number;
};

/**
 * Determines whether a short click on the 3D canvas should immediately lock
 * the mouse into default FPS/FPV mouselook on desktop.
 * Mobile / touch devices ALWAYS return false.
 */
export function shouldAutoLockOnCanvasClick(ctx: CanvasAutoLockContext): boolean {
  if (!ctx.isDesktopFinePointer) return false;
  if (ctx.alreadyLocked) return false;
  if (ctx.overlayOpen) return false;
  if (ctx.carryingFurniture) return false;
  if (ctx.interactingWithUnlockedTool) return false;
  if (ctx.pointerType !== "mouse") return false;
  if (ctx.movedPx > 6) return false;
  return true;
}

export type ShortcutHintItem = {
  key: string;
  label: string;
};

/**
 * Builds the 1-line live keycap whisper below the unified desktop hotbar.
 * Strictly concise (5–7 items max) so it never wraps or clutters the 3D viewport.
 */
export function getDesktopShortcutHints(params: {
  slot: WorkspaceSlot;
  locked: boolean;
  carrying: boolean;
  pendingCopy: boolean;
  wallCarrying?: boolean;
  canParkCarried?: boolean;
  forcedFloorPark?: boolean;
  canRotateCarried?: boolean;
  laserSubTool: LaserSubTool;
  levelActive: boolean;
  cabinetArmed: boolean;
  compareOriginal?: boolean;
}): ShortcutHintItem[] {
  if (params.compareOriginal) {
    return [
      { key: "B", label: "Düzenime Dön" },
      { key: "WASD", label: "Yürü" },
      { key: "N", label: "Gündüz/Akşam" },
      { key: "M", label: "Plan" },
    ];
  }

  if (params.carrying) {
    if (params.wallCarrying) {
      const wallHints: ShortcutHintItem[] = [
        { key: "Sol Tık", label: "Bırak" },
      ];
      if (params.pendingCopy) {
        wallHints.push({ key: "Shift+Tık", label: "Çoklu" });
      }
      if (params.canParkCarried !== false) {
        wallHints.push({ key: "T", label: "Zemine Al" });
      }
      wallHints.push(
        { key: "M", label: "Plan" },
        { key: "Sağ Tık", label: "İptal" },
      );
      return wallHints;
    }
    const hints: ShortcutHintItem[] = [{ key: "Sol Tık", label: "Bırak" }];
    if (params.pendingCopy) {
      hints.push({ key: "Shift+Tık", label: "Çoklu" });
    }
    if (params.canRotateCarried !== false) {
      hints.push({ key: "Q/R", label: "Döndür" });
    }
    if (params.forcedFloorPark && params.canParkCarried) {
      hints.push({ key: "T", label: "Duvara Tak" });
    }
    hints.push({ key: "Tekerlek", label: "Mesafe" });
    if (!params.pendingCopy) {
      hints.push({ key: "M", label: "Plan" });
    }
    hints.push({ key: "Sağ Tık", label: "İptal" });
    return hints;
  }

  if (params.slot === "laser") {
    const items: ShortcutHintItem[] = [
      { key: "Sol Tık", label: LASER_SUBTOOL_LABELS[params.laserSubTool] },
      { key: "V", label: "Alt Mod" },
      { key: "L", label: params.levelActive ? "360° Kapat" : "360° Lazer" },
    ];
    if (params.levelActive) {
      items.push({ key: "[ / ]", label: "±10 cm" });
    }
    items.push({ key: "Ctrl+Z", label: "Geri Al" });
    items.push({ key: params.locked ? "Esc" : "Tıkla", label: params.locked ? "İmleç" : "FPS Bakış" });
    return items;
  }

  if (params.slot === "cabinet") {
    return [
      { key: "Sol Tık", label: params.cabinetArmed ? "Duvara Koy" : "Dolap Seç" },
      { key: "Ctrl+Z", label: "Geri Al" },
      { key: "1-5", label: "Araçlar" },
      { key: params.locked ? "Esc" : "5", label: params.locked ? "Paneli Aç" : "FPS / Panel" },
    ];
  }

  if (params.locked) {
    return [
      { key: "WASD", label: "Yürü" },
      { key: "E / Tık", label: "Taşı" },
      { key: "Q/R", label: "Döndür" },
      { key: "B", label: "Önce/Sonra" },
      { key: "Tab", label: "Katalog" },
      { key: "L", label: "360°" },
      { key: "Esc", label: "İmleç" },
    ];
  }

  return [
    { key: "Sahneye Tıkla", label: "FPS Bakış" },
    { key: "E", label: "Taşı" },
    { key: "Q/R", label: "Döndür" },
    { key: "B", label: "Önce/Sonra" },
    { key: "Tab", label: "Katalog" },
    { key: "J", label: "Metraj" },
  ];
}

export type MobileTapIntent = "ignore" | "noop-carry" | "select" | "keep" | "deselect";

export type MobileCanvasTapInput = {
  movedPx: number;
  durationMs: number;
  hitPieceId: string | null;
  inspectedPieceId: string | null;
  carrying: boolean;
};

/**
 * Classifies a touch tap on the 3D canvas for mobile/tablet devices.
 * - Swipes (> 12px) or long presses (> 450ms) are camera look gestures -> never select/drop.
 * - While carrying furniture, canvas taps never accidentally drop (explicit "Yerleştir" button commits).
 * - Short taps on furniture illuminate & inspect the piece; taps on empty floor/wall clear inspection.
 */
export function classifyMobileCanvasTap(
  input: MobileCanvasTapInput,
): MobileTapIntent {
  if (input.movedPx > 12 || input.durationMs > 450) return "ignore";
  if (input.carrying) return "noop-carry";
  if (!input.hitPieceId) return "deselect";
  if (input.hitPieceId === input.inspectedPieceId) return "keep";
  return "select";
}

export type MobileBottomMode = "none" | "carry" | "inspect" | "dock";

/**
 * Arbitrates the single active thumb-zone surface at the bottom of a mobile screen
 * so furniture action sheets NEVER double-stack on top of the 5-button navigation dock.
 */
export function getMobileBottomMode(params: {
  overlayOpen: boolean;
  libraryOpen: boolean;
  slot: WorkspaceSlot;
  carrying: boolean;
  hasInspectedPiece: boolean;
}): MobileBottomMode {
  if (params.overlayOpen || params.libraryOpen) return "none";
  if (params.slot === "cabinet") return "none";
  if (isFurnitureSlot(params.slot)) {
    if (params.carrying) return "carry";
    if (params.hasInspectedPiece) return "inspect";
  }
  return "dock";
}

/**
 * Determines whether the underlying editor drag handler should be armed.
 * On BOTH desktop unlocked and mobile explore modes, keep drag disabled until
 * the user explicitly picks up, opens the catalog, or locks into FPS — so
 * swiping on a phone screen ALWAYS rotates the camera instead of ripping furniture.
 */
export function shouldEnableDirectDragEditor(params: {
  mode: "original" | "personal" | "version";
  compareOriginal: boolean;
  slot: WorkspaceSlot;
  overlayOpen: boolean;
  locked: boolean;
  carrying: boolean;
  libraryOpen: boolean;
  hasEditorPiece: boolean;
  pendingAction?: boolean;
}): boolean {
  if (
    params.mode === "version" ||
    params.compareOriginal ||
    !isFurnitureSlot(params.slot)
  ) {
    return false;
  }
  // Never tear down an active carry when opening Kat planı (M) so users can carry
  // furniture between rooms of the same apartment seamlessly!
  if (params.carrying) {
    return true;
  }
  if (params.overlayOpen) {
    return false;
  }
  return (
    params.locked ||
    params.libraryOpen ||
    params.hasEditorPiece ||
    !!params.pendingAction
  );
}


