import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import { MUSTAFA_SELVI_PROJECT, type CatalogRoom } from "../../src/lib/sanal-tur/catalog";
import {
  buildWalkthroughTimeline,
  evaluateWalkthroughAtTime,
  findWalkableGridPath,
  isGridPointWalkable,
  SELVI_ENTRANCE_PORTALS,
  shortestAngleDelta,
  type WalkNavGrid,
} from "../../src/lib/sanal-tur/walkthrough-path";

function makeSyntheticApartmentGrid(): { grid: WalkNavGrid; rooms: CatalogRoom[] } {
  // 12m x 8m grid at 25 cells/m (300 x 200)
  const scale = 25;
  const width = 300;
  const height = 200;
  const data = new Uint8Array(width * height);

  const fillRect = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    val: number,
  ) => {
    for (let y = Math.round(y0 * scale); y < Math.round(y1 * scale); y++) {
      for (let x = Math.round(x0 * scale); x < Math.round(x1 * scale); x++) {
        if (x >= 0 && y >= 0 && x < width && y < height) {
          data[x + y * width] = val;
        }
      }
    }
  };

  // Room 1: Antre (left)
  fillRect(1.0, 1.0, 4.5, 7.0, 129);
  // Solid dividing wall at x=4.5..5.0 EXCEPT doorway strictly into Salon at y=4.5..5.8
  fillRect(4.4, 4.5, 5.2, 5.8, 129);
  // Room 2: Salon (right-top)
  fillRect(5.0, 4.0, 11.0, 7.0, 130);
  // Room 3: Mutfak (right-bottom) connected via doorway at x=6.2..7.6, y=3.4..4.4
  fillRect(5.0, 1.0, 11.0, 3.6, 131);
  fillRect(6.2, 3.4, 7.6, 4.4, 131);

  const rooms: CatalogRoom[] = [
    { id: 1, unit: 1, label: "Antre", x: 2.5, y: 4.0, yaw: 1.5, area: 14 },
    { id: 2, unit: 1, label: "Salon", x: 9.0, y: 5.8, yaw: 0.4, area: 24 },
    { id: 3, unit: 1, label: "Mutfak", x: 9.2, y: 2.2, yaw: -1.1, area: 16 },
  ];

  return { grid: { data, width, height, scale }, rooms };
}

test("findWalkableGridPath routes cleanly through doorways without clipping solid walls", () => {
  const { grid, rooms } = makeSyntheticApartmentGrid();
  const pathPts = findWalkableGridPath(
    grid,
    { x: rooms[0].x, y: rooms[0].y },
    { x: rooms[2].x, y: rooms[2].y },
  );

  assert.ok(pathPts && pathPts.length >= 3, "Expected multi-waypoint doorway path");
  // Every waypoint on the path must be strictly inside walkable space
  for (const pt of pathPts) {
    assert.equal(
      isGridPointWalkable(grid, pt.x, pt.y),
      true,
      `Waypoint (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}) must stay walkable`,
    );
  }
});

test("buildWalkthroughTimeline + evaluateWalkthroughAtTime produces continuous, zero-veil handheld walk", () => {
  const { grid, rooms } = makeSyntheticApartmentGrid();
  const timeline = buildWalkthroughTimeline({
    rooms,
    activeUnit: 1,
    scope: "unit",
    grid,
  });

  assert.equal(timeline.stops.length, 3);
  assert.ok(timeline.totalDuration > 10);
  assert.equal(timeline.stopStartTimes.length, 3);
  assert.equal(timeline.stopEndTimes.length, 3);

  // Sample continuously across the entire timeline and verify smooth motion & zero NaNs
  let prevSample = evaluateWalkthroughAtTime({
    timeline,
    timelineSeconds: 0,
    speed: 1,
  });
  assert.ok(prevSample);
  let sawWalk = false;
  let sawShowcase = false;

  for (let t = 0.1; t <= timeline.totalDuration; t += 0.15) {
    const sample = evaluateWalkthroughAtTime({
      timeline,
      timelineSeconds: t,
      speed: 1,
    });
    assert.ok(sample);
    assert.ok(Number.isFinite(sample.x) && Number.isFinite(sample.y) && Number.isFinite(sample.z));
    assert.ok(Number.isFinite(sample.yaw) && Number.isFinite(sample.pitch));

    if (sample.phase === "walk") sawWalk = true;
    if (sample.phase === "showcase") sawShowcase = true;

    // Position jumps must stay tiny (< 0.45m per 150ms step) -> true one-shot continuous walk!
    const stepDist = Math.hypot(sample.x - prevSample!.x, sample.y - prevSample!.y);
    assert.ok(stepDist < 0.45, `Unexpected camera jump of ${stepDist.toFixed(2)}m at t=${t.toFixed(2)}`);

    // Yaw must rotate smoothly with no 180-degree snap
    const yawDelta = Math.abs(shortestAngleDelta(prevSample!.yaw, sample.yaw));
    assert.ok(yawDelta < 0.85, `Unexpected yaw snap of ${yawDelta.toFixed(2)} rad at t=${t.toFixed(2)}`);

    // Mid-reel veil must stay 0 (no slideshow fades between connected rooms!)
    if (t > 0.6 && t < timeline.totalDuration - 0.8) {
      assert.equal(sample.veilAlpha, 0, `Expected continuous zero-veil walkthrough at t=${t.toFixed(2)}`);
    }

    prevSample = sample;
  }

  assert.ok(sawWalk, "Timeline must contain walking transitions");
  assert.ok(sawShowcase, "Timeline must contain room showcase pauses");
});

test("GLB / gridless fallback builds a continuous walkthrough timeline cleanly", () => {
  const { rooms } = makeSyntheticApartmentGrid();
  const timeline = buildWalkthroughTimeline({
    rooms,
    activeUnit: 1,
    scope: "unit",
    grid: null,
  });

  assert.equal(timeline.stops.length, 3);
  assert.equal(timeline.startsOutsideDoor, false);
  const mid = evaluateWalkthroughAtTime({
    timeline,
    timelineSeconds: timeline.totalDuration * 0.5,
    speed: 1,
  });
  assert.ok(mid && Number.isFinite(mid.x) && Number.isFinite(mid.yaw));
});

test("Real Mustafa Selvi map.bin: all 6 apartments open outside their front door and stay continuously connected", (t) => {
  const candidates = [
    path.join(process.cwd(), "public", "selvi", "map.bin"),
    path.join(os.tmpdir(), "selvi-cache-a99c10d8", "map.bin"),
    path.join(os.tmpdir(), "selvi-cache-c308961b", "map.bin"),
  ];
  const mapPath = candidates.find((c) => fs.existsSync(c));
  if (!mapPath) {
    t.skip("Local Mustafa Selvi map.bin not present");
    return;
  }

  const raw = fs.readFileSync(mapPath);
  const decompressed =
    raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
  const grid: WalkNavGrid = {
    data: new Uint8Array(
      decompressed.buffer,
      decompressed.byteOffset,
      decompressed.byteLength,
    ),
    width: 1190,
    height: 590,
    scale: 25,
  };

  for (const unit of [10, 11, 12, 13, 14, 15]) {
    const timeline = buildWalkthroughTimeline({
      rooms: MUSTAFA_SELVI_PROJECT.rooms,
      activeUnit: unit,
      unitLabels: MUSTAFA_SELVI_PROJECT.unitLabels,
      scope: "unit",
      grid,
      portals: SELVI_ENTRANCE_PORTALS,
    });

    assert.equal(
      timeline.startsOutsideDoor,
      true,
      `Daire ${unit} should start outside its 3D entrance door in Kat Holü`,
    );
    const disconnectedWalks = timeline.segments.filter(
      (s) => s.kind === "walk" && s.disconnected,
    );
    assert.equal(
      disconnectedWalks.length,
      0,
      `Daire ${unit} should have 0 disconnected teleport cuts`,
    );
  }
});
