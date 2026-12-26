import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  WORKSPACE_SLOTS,
  classifyMobileCanvasTap,
  getDesktopShortcutHints,
  getMobileBottomMode,
  isFurnitureSlot,
  nextLaserSubTool,
  resolveWorkspaceShortcut,
  shouldAutoLockOnCanvasClick,
  shouldEnableDirectDragEditor,
} from "../../src/lib/sanal-tur/fps-workspace";

describe("Unified House Flipper FPS/FPV Workspace", () => {
  it("defines 5 ordered desktop slots covering furniture, measurement, and cabinets", () => {
    assert.deepEqual(
      WORKSPACE_SLOTS.map((s) => `${s.keyLabel}:${s.id}`),
      ["1:move", "2:copy", "3:delete", "4:laser", "5:cabinet"],
    );
    assert.equal(isFurnitureSlot("move"), true);
    assert.equal(isFurnitureSlot("copy"), true);
    assert.equal(isFurnitureSlot("delete"), true);
    assert.equal(isFurnitureSlot("laser"), false);
    assert.equal(isFurnitureSlot("cabinet"), false);
  });

  it("routes all global FPS hotkeys cleanly without hijacking typing or modifier combos", () => {
    const base = {
      activeSlot: "move" as const,
      levelActive: false,
      blocked: false,
      overlay: "none" as const,
    };

    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "Digit1" }), {
      type: "slot",
      slot: "move",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "Digit4" }), {
      type: "slot",
      slot: "laser",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "Digit5" }), {
      type: "slot",
      slot: "cabinet",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "Tab" }), {
      type: "toggle-catalog",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyJ" }), {
      type: "toggle-metraj",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyL" }), {
      type: "toggle-level",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyM" }), {
      type: "toggle-plan",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyN" }), {
      type: "toggle-night",
    });
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyB" }), {
      type: "toggle-compare",
    });

    // V cycles render look outside laser slot, and cycles laser sub-tool when laser slot is active
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyV" }), {
      type: "cycle-render-look",
    });
    assert.deepEqual(
      resolveWorkspaceShortcut({ ...base, activeSlot: "laser", code: "KeyV" }),
      { type: "cycle-laser-subtool" },
    );
    assert.deepEqual(resolveWorkspaceShortcut({ ...base, code: "KeyG" }), {
      type: "toggle-pano",
    });

    // [ and ] only step 360° level height when level is active
    assert.equal(resolveWorkspaceShortcut({ ...base, code: "BracketRight" }), null);
    assert.deepEqual(
      resolveWorkspaceShortcut({ ...base, levelActive: true, code: "BracketRight" }),
      { type: "step-level", deltaCm: 10 },
    );
    assert.deepEqual(
      resolveWorkspaceShortcut({ ...base, levelActive: true, code: "BracketLeft" }),
      { type: "step-level", deltaCm: -10 },
    );

    // Never triggers when typing/blocked or with Ctrl/Meta/Alt modifiers or repeat
    assert.equal(resolveWorkspaceShortcut({ ...base, blocked: true, code: "Digit4" }), null);
    assert.equal(resolveWorkspaceShortcut({ ...base, ctrlKey: true, code: "KeyJ" }), null);
    assert.equal(resolveWorkspaceShortcut({ ...base, repeat: true, code: "KeyL" }), null);
  });

  it("allows closing open overlays with their own toggle shortcut while ignoring other slots", () => {
    assert.deepEqual(
      resolveWorkspaceShortcut({
        code: "Tab",
        activeSlot: "move",
        levelActive: false,
        blocked: false,
        overlay: "catalog",
      }),
      { type: "toggle-catalog" },
    );
    assert.deepEqual(
      resolveWorkspaceShortcut({
        code: "KeyJ",
        activeSlot: "move",
        levelActive: false,
        blocked: false,
        overlay: "metraj",
      }),
      { type: "toggle-metraj" },
    );
    assert.equal(
      resolveWorkspaceShortcut({
        code: "Digit4",
        activeSlot: "move",
        levelActive: false,
        blocked: false,
        overlay: "metraj",
      }),
      null,
    );
  });

  it("cycles laser sub-tools cleanly: measure -> pin -> note -> draw -> measure", () => {
    assert.equal(nextLaserSubTool("measure"), "pin");
    assert.equal(nextLaserSubTool("pin"), "note");
    assert.equal(nextLaserSubTool("note"), "draw");
    assert.equal(nextLaserSubTool("draw"), "measure");
  });

  it("auto-locks desktop mouse clicks into FPS mode but never locks touch/mobile or drags", () => {
    assert.equal(
      shouldAutoLockOnCanvasClick({
        isDesktopFinePointer: true,
        alreadyLocked: false,
        overlayOpen: false,
        carryingFurniture: false,
        interactingWithUnlockedTool: false,
        pointerType: "mouse",
        movedPx: 1,
      }),
      true,
    );
    // Touch/mobile must NEVER pointer-lock
    assert.equal(
      shouldAutoLockOnCanvasClick({
        isDesktopFinePointer: false,
        alreadyLocked: false,
        overlayOpen: false,
        carryingFurniture: false,
        interactingWithUnlockedTool: false,
        pointerType: "touch",
        movedPx: 0,
      }),
      false,
    );
    // Dragging to look while unlocked should not unexpectedly lock
    assert.equal(
      shouldAutoLockOnCanvasClick({
        isDesktopFinePointer: true,
        alreadyLocked: false,
        overlayOpen: false,
        carryingFurniture: false,
        interactingWithUnlockedTool: false,
        pointerType: "mouse",
        movedPx: 18,
      }),
      false,
    );
  });

  it("returns concise context-aware desktop keycap hints for walking, carrying, laser, and cabinet", () => {
    const walking = getDesktopShortcutHints({
      slot: "move",
      locked: true,
      carrying: false,
      pendingCopy: false,
      laserSubTool: "measure",
      levelActive: false,
      cabinetArmed: false,
    });
    assert.ok(walking.some((h) => h.key === "WASD"));
    assert.ok(walking.some((h) => h.key === "Q/R"));
    assert.ok(walking.some((h) => h.key === "B"));
    assert.ok(walking.some((h) => h.key === "Tab"));

    const comparing = getDesktopShortcutHints({
      slot: "move",
      locked: true,
      carrying: false,
      pendingCopy: false,
      laserSubTool: "measure",
      levelActive: false,
      cabinetArmed: false,
      compareOriginal: true,
    });
    assert.equal(comparing[0]?.key, "B");

    const laserLevel = getDesktopShortcutHints({
      slot: "laser",
      locked: true,
      carrying: false,
      pendingCopy: false,
      laserSubTool: "measure",
      levelActive: true,
      cabinetArmed: false,
    });
    assert.ok(laserLevel.some((h) => h.key === "V"));
    assert.ok(laserLevel.some((h) => h.key === "[ / ]"));
  });

  it("classifies mobile canvas taps without hijacking look swipes or accidentally dropping carried furniture", () => {
    // Camera swipe (> 12px) or long press (> 450ms) must be ignored
    assert.equal(
      classifyMobileCanvasTap({
        movedPx: 18,
        durationMs: 120,
        hitPieceId: "d10-sofa",
        inspectedPieceId: null,
        carrying: false,
      }),
      "ignore",
    );
    assert.equal(
      classifyMobileCanvasTap({
        movedPx: 3,
        durationMs: 520,
        hitPieceId: "d10-sofa",
        inspectedPieceId: null,
        carrying: false,
      }),
      "ignore",
    );
    // While carrying on mobile, canvas taps must never accidentally drop furniture
    assert.equal(
      classifyMobileCanvasTap({
        movedPx: 2,
        durationMs: 90,
        hitPieceId: null,
        inspectedPieceId: null,
        carrying: true,
      }),
      "noop-carry",
    );
    // Short tap on furniture selects & illuminates it; tapping same piece keeps it; tapping floor deselects
    assert.equal(
      classifyMobileCanvasTap({
        movedPx: 4,
        durationMs: 110,
        hitPieceId: "d10-sofa",
        inspectedPieceId: null,
        carrying: false,
      }),
      "select",
    );
    assert.equal(
      classifyMobileCanvasTap({
        movedPx: 2,
        durationMs: 90,
        hitPieceId: "d10-sofa",
        inspectedPieceId: "d10-sofa",
        carrying: false,
      }),
      "keep",
    );
    assert.equal(
      classifyMobileCanvasTap({
        movedPx: 3,
        durationMs: 95,
        hitPieceId: null,
        inspectedPieceId: "d10-sofa",
        carrying: false,
      }),
      "deselect",
    );
  });

  it("arbitrates a single bottom mobile surface and keeps editor drag disarmed during explore", () => {
    assert.equal(
      getMobileBottomMode({
        overlayOpen: false,
        libraryOpen: false,
        slot: "move",
        carrying: false,
        hasInspectedPiece: false,
      }),
      "dock",
    );
    assert.equal(
      getMobileBottomMode({
        overlayOpen: false,
        libraryOpen: false,
        slot: "move",
        carrying: false,
        hasInspectedPiece: true,
      }),
      "inspect",
    );
    assert.equal(
      getMobileBottomMode({
        overlayOpen: false,
        libraryOpen: false,
        slot: "move",
        carrying: true,
        hasInspectedPiece: true,
      }),
      "carry",
    );
    assert.equal(
      getMobileBottomMode({
        overlayOpen: false,
        libraryOpen: true,
        slot: "move",
        carrying: false,
        hasInspectedPiece: false,
      }),
      "none",
    );

    // Explore mode on mobile must NEVER arm editor drag so finger swipes always look around
    assert.equal(
      shouldEnableDirectDragEditor({
        mode: "personal",
        compareOriginal: false,
        slot: "move",
        overlayOpen: false,
        locked: false,
        carrying: false,
        libraryOpen: false,
        hasEditorPiece: false,
      }),
      false,
    );
    assert.equal(
      shouldEnableDirectDragEditor({
        mode: "personal",
        compareOriginal: false,
        slot: "move",
        overlayOpen: false,
        locked: false,
        carrying: true,
        libraryOpen: false,
        hasEditorPiece: true,
      }),
      true,
    );
    // In-flight async editor.add() or queued original->personal mutation must keep editor armed
    assert.equal(
      shouldEnableDirectDragEditor({
        mode: "personal",
        compareOriginal: false,
        slot: "move",
        overlayOpen: false,
        locked: false,
        carrying: false,
        libraryOpen: false,
        hasEditorPiece: false,
        pendingAction: true,
      }),
      true,
    );
    // Opening Kat planı (overlayOpen=true) while carrying MUST keep editor active so furniture carries across rooms!
    assert.equal(
      shouldEnableDirectDragEditor({
        mode: "personal",
        compareOriginal: false,
        slot: "move",
        overlayOpen: true,
        locked: false,
        carrying: true,
        libraryOpen: false,
        hasEditorPiece: true,
      }),
      true,
    );
  });

  it("hides T Zemine Al for non-parkable Tablo and hides Q/R for circular ceiling Spot", () => {
    const tabloHints = getDesktopShortcutHints({
      slot: "move",
      locked: true,
      carrying: true,
      pendingCopy: false,
      wallCarrying: true,
      canParkCarried: false,
      forcedFloorPark: false,
      canRotateCarried: false,
      laserSubTool: "measure",
      levelActive: false,
      cabinetArmed: false,
    });
    assert.equal(tabloHints.some((h) => h.key === "T"), false);
    assert.equal(tabloHints.some((h) => h.key === "Q/R"), false);

    const parkedMuslukHints = getDesktopShortcutHints({
      slot: "move",
      locked: true,
      carrying: true,
      pendingCopy: false,
      wallCarrying: false,
      canParkCarried: true,
      forcedFloorPark: true,
      canRotateCarried: true,
      laserSubTool: "measure",
      levelActive: false,
      cabinetArmed: false,
    });
    assert.equal(parkedMuslukHints.some((h) => h.key === "T" && h.label === "Duvara Tak"), true);
    assert.equal(parkedMuslukHints.some((h) => h.key === "Q/R"), true);

    const spotHints = getDesktopShortcutHints({
      slot: "move",
      locked: true,
      carrying: true,
      pendingCopy: false,
      wallCarrying: false,
      canParkCarried: false,
      forcedFloorPark: false,
      canRotateCarried: false,
      laserSubTool: "measure",
      levelActive: false,
      cabinetArmed: false,
    });
    assert.equal(spotHints.some((h) => h.key === "Q/R"), false);
  });
});


