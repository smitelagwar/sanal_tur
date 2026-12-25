import assert from "node:assert/strict";
import test from "node:test";

import { MUSTAFA_SELVI_PROJECT } from "../../src/lib/sanal-tur/catalog";
import {
  buildDollhouseUnitPins,
  buildPresentationRoute,
  computeDollhouseBounds,
  computeDollhouseCameraPosition,
  computeRouteTotalDuration,
  evaluateCinematicStopPose,
  formatCinemaTime,
  getDollhouseViewPreset,
  getRoomStoryPriority,
  pickDollhouseRoomAtPoint,
} from "../../src/lib/sanal-tur/dollhouse-cinema";
import { resolveWorkspaceShortcut } from "../../src/lib/sanal-tur/fps-workspace";

test("buildPresentationRoute orders apartment rooms in natural architectural storytelling flow", () => {
  const route = buildPresentationRoute({
    rooms: MUSTAFA_SELVI_PROJECT.rooms,
    activeUnit: 10,
    unitLabels: MUSTAFA_SELVI_PROJECT.unitLabels,
    scope: "unit",
  });

  assert.ok(route.length >= 8);
  assert.ok(route.every((s) => s.room.unit === 10));
  // Entrance -> Living Room -> Kitchen appear before WC/Kiler
  const antreIdx = route.findIndex((s) => /antre/i.test(s.title));
  const salonIdx = route.findIndex((s) => /salon/i.test(s.title));
  const mutfakIdx = route.findIndex((s) => /mutfak/i.test(s.title));
  const wcIdx = route.findIndex((s) => /^wc$/i.test(s.title));

  assert.ok(antreIdx >= 0 && salonIdx >= 0 && mutfakIdx >= 0);
  assert.ok(antreIdx < salonIdx);
  assert.ok(salonIdx < mutfakIdx);
  if (wcIdx >= 0) {
    assert.ok(mutfakIdx < wcIdx);
  }
  assert.ok(route[salonIdx].subtitle.includes("Daire 10"));
  assert.ok(route[salonIdx].caption.length > 12);
});

test("buildPresentationRoute curates full-floor tour starting with active unit", () => {
  const floorRoute = buildPresentationRoute({
    rooms: MUSTAFA_SELVI_PROJECT.rooms,
    activeUnit: 12,
    unitLabels: MUSTAFA_SELVI_PROJECT.unitLabels,
    scope: "floor",
  });

  // Curated 77-room floor stays concise & engaging (~15-22 hero stops instead of 77)
  assert.ok(floorRoute.length >= 10 && floorRoute.length <= 24);
  assert.equal(floorRoute[0].room.unit, 12);
  const totalSec = computeRouteTotalDuration(floorRoute, 1);
  assert.ok(totalSec > 40 && totalSec < 200);
  assert.equal(formatCinemaTime(65), "1:05");
  assert.equal(formatCinemaTime(0), "0:00");
});

test("evaluateCinematicStopPose produces smooth S-curve pan, veil fade, and reduced-motion damping", () => {
  const route = buildPresentationRoute({
    rooms: MUSTAFA_SELVI_PROJECT.rooms,
    activeUnit: 10,
    scope: "unit",
  });
  const salon = route.find((s) => /salon/i.test(s.title)) ?? route[0];

  const start = evaluateCinematicStopPose({
    stop: salon,
    elapsedSeconds: 0,
    speed: 1,
  });
  const mid = evaluateCinematicStopPose({
    stop: salon,
    elapsedSeconds: salon.dwellSeconds * 0.5,
    speed: 1,
  });
  const end = evaluateCinematicStopPose({
    stop: salon,
    elapsedSeconds: salon.dwellSeconds,
    speed: 1,
  });
  const reduced = evaluateCinematicStopPose({
    stop: salon,
    elapsedSeconds: salon.dwellSeconds,
    speed: 1,
    reducedMotion: true,
  });

  // Soft curtain veil fades in/out at edges and is completely clear in the middle
  assert.equal(start.veilAlpha, 1);
  assert.equal(mid.veilAlpha, 0);
  assert.equal(end.veilAlpha, 1);

  // Smooth pan sweeps symmetrically across room.yaw
  assert.ok(start.yaw < salon.room.yaw);
  assert.ok(Math.abs(mid.yaw - salon.room.yaw) < 1e-6);
  assert.ok(end.yaw > salon.room.yaw);

  // Reduced motion shrinks pan amplitude cleanly
  assert.ok(Math.abs(reduced.yaw - salon.room.yaw) < Math.abs(end.yaw - salon.room.yaw));
});

test("Dollhouse bounds, presets, and Z-Up / Y-Up camera positions compute cleanly", () => {
  const unitRooms = MUSTAFA_SELVI_PROJECT.rooms.filter((r) => r.unit === 10);
  const unitBounds = computeDollhouseBounds(unitRooms);
  const floorBounds = computeDollhouseBounds(MUSTAFA_SELVI_PROJECT.rooms);

  assert.ok(floorBounds.spanX > unitBounds.spanX);
  assert.ok(unitBounds.radius > 3);

  const iso = getDollhouseViewPreset(unitBounds, "isometric", 16 / 9);
  const top = getDollhouseViewPreset(unitBounds, "top", 16 / 9);
  const showcase = getDollhouseViewPreset(unitBounds, "showcase", 16 / 9);

  assert.ok(top.polar < iso.polar);
  assert.ok(iso.polar < showcase.polar);

  // Z-Up camera elevation is along +Z
  const camZ = computeDollhouseCameraPosition(iso, "z");
  assert.ok(camZ[2] > unitBounds.centerZ + 4);

  // Y-Up camera elevation is along +Y
  const camY = computeDollhouseCameraPosition(iso, "y");
  assert.ok(camY[1] > unitBounds.centerZ + 4);
});

test("buildDollhouseUnitPins & pickDollhouseRoomAtPoint resolve units and floor clicks accurately", () => {
  const unitPins = buildDollhouseUnitPins(
    MUSTAFA_SELVI_PROJECT.rooms,
    MUSTAFA_SELVI_PROJECT.unitLabels,
  );
  assert.equal(unitPins.length, 7); // Kat holü (0) + D10..D15
  assert.ok(unitPins.every((p) => p.totalArea > 0 && p.roomCount > 0));

  const unitRooms = MUSTAFA_SELVI_PROJECT.rooms.filter((r) => r.unit === 10);
  const salon = unitRooms.find((r) => /salon/i.test(r.label))!;
  const hit = pickDollhouseRoomAtPoint(unitRooms, salon.x + 0.4, salon.y - 0.3);
  assert.equal(hit?.id, salon.id);

  // Far-away click in outer void returns null
  const miss = pickDollhouseRoomAtPoint(unitRooms, salon.x + 40, salon.y + 40);
  assert.equal(miss, null);
});

test("getRoomStoryPriority & workspace shortcuts KeyO / KeyP route cleanly", () => {
  assert.ok(getRoomStoryPriority("Antre", 8) < getRoomStoryPriority("Salon", 28));
  assert.ok(getRoomStoryPriority("Salon", 28) < getRoomStoryPriority("WC", 2.5));

  const openDollhouse = resolveWorkspaceShortcut({
    code: "KeyO",
    activeSlot: "move",
    levelActive: false,
    blocked: false,
    overlay: "none",
  });
  assert.deepEqual(openDollhouse, { type: "toggle-dollhouse" });

  const openCinema = resolveWorkspaceShortcut({
    code: "KeyP",
    activeSlot: "move",
    levelActive: false,
    blocked: false,
    overlay: "none",
  });
  assert.deepEqual(openCinema, { type: "toggle-cinema" });

  // Inside dollhouse overlay, KeyO closes dollhouse while other keys are ignored
  assert.deepEqual(
    resolveWorkspaceShortcut({
      code: "KeyO",
      activeSlot: "move",
      levelActive: false,
      blocked: false,
      overlay: "dollhouse",
    }),
    { type: "toggle-dollhouse" },
  );
  assert.equal(
    resolveWorkspaceShortcut({
      code: "Digit2",
      activeSlot: "move",
      levelActive: false,
      blocked: false,
      overlay: "dollhouse",
    }),
    null,
  );
});
