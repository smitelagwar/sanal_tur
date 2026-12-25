import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import {
  allowed,
  fits,
  items,
  lookup,
  origin,
  parkingZ,
  standOff,
  type Move,
  type Piece,
} from "@/app/sanal-tur/layout-data";
import {
  extractPieceLocalBoundsFromArrays,
  resolvePieceWorldVisualBounds,
  type LivePieceOffset,
  type PassGeometryArrays,
} from "@/lib/sanal-tur/live-piece-bounds";
import {
  canPieceRotateInPlace,
  computeInitialCarryReach,
  computeWallClearances,
  pickPieceByRayObb,
  shouldBlockCarryWallRotate,
} from "@/lib/sanal-tur/fps-builder";

function loadKat10Passes(): PassGeometryArrays[] | null {
  const path = "/tmp/selvi-cache-a99c10d8/kat-10.bin";
  if (!fs.existsSync(path)) return null;
  let buf = fs.readFileSync(path);
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const header = new Uint32Array(ab, 0, 4);
  let start = 16;
  const passes: PassGeometryArrays[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const count = header[pass * 2];
    const length = header[pass * 2 + 1];
    const data = new Uint8Array(ab, start, count * 24);
    const xyz = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 3; j++) {
        xyz[i * 3 + j] =
          (data[i + 2 * j * count] + 256 * data[i + (2 * j + 1) * count]) / 1250 - 2;
      }
    }
    start += data.length;
    const indices = new Uint32Array(ab, start, length);
    start += length * 4;
    passes.push({ positions: xyz, indices });
  }
  return passes;
}

function unitRay(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
): [number, number, number] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  return [dx / len, dy / len, dz / len];
}

test("live geometry bounds extract real 2.848m Z for D10 LED Spots and pick them accurately", () => {
  const d10 = items.filter((p) => p.unit === 10);
  const salonSpot = d10.find((p) => p.id === "10-x2071")!;
  assert.equal(salonSpot.label, "Spot");
  assert.equal(salonSpot.mode, "ceiling");

  const passes = loadKat10Passes();
  const liveMap = new Map<string, LivePieceOffset>();
  if (passes) {
    for (const p of d10) {
      const b = extractPieceLocalBoundsFromArrays(p, origin(p), passes);
      if (b) liveMap.set(p.id, b);
    }
    const spotOffset = liveMap.get(salonSpot.id)!;
    assert.ok(spotOffset, "Salon Spot should have extracted live bounds");
    assert.ok(
      Math.abs(spotOffset.offset[2] - 0.35) < 0.015,
      `Expected ~+0.35m Z offset on LED Spot, got ${spotOffset.offset[2]}`,
    );
  } else {
    // Deterministic fallback if asset cache is absent
    liveMap.set(salonSpot.id, { offset: [0, 0, 0.35], size: [0.095, 0.096, 0.009] });
  }

  const visual = resolvePieceWorldVisualBounds(salonSpot, origin(salonSpot), liveMap);
  assert.ok(
    Math.abs(visual.center[2] - 2.848) < 0.015,
    `Live Spot center Z should be ~2.848m, got ${visual.center[2]}`,
  );

  // Standing in Salon looking straight up at the visible LED Spot on the 2.85m ceiling
  const eye: [number, number, number] = [11.6, 3.2, 1.6];
  const dir = unitRay(eye, visual.center);

  // WITHOUT live bounds, aiming at 2.848m misses the stale 2.498m pieces.json OBB
  const hitWithoutLive = pickPieceByRayObb(eye, dir, d10, (p) => origin(p), 12.0);
  assert.notEqual(hitWithoutLive?.piece.id, salonSpot.id);

  // WITH live bounds, aiming at the visible 2.848m LED Spot picks it cleanly!
  const hitWithLive = pickPieceByRayObb(eye, dir, d10, (p) => origin(p), 12.0, undefined, liveMap);
  assert.equal(hitWithLive?.piece.id, salonSpot.id);
  assert.equal(hitWithLive?.piece.label, "Spot");

  // Cloned copy of a Spot also inherits its source's live +0.35m offset!
  const spotCopy = lookup(`${salonSpot.id}~10abcdef123456`) as Piece;
  const copyMove: Move = [11.5, 3.0, salonSpot.center[2], 0];
  const copyVisual = resolvePieceWorldVisualBounds(spotCopy, copyMove, liveMap);
  assert.ok(Math.abs(copyVisual.center[2] - 2.848) < 0.015);
});

test("ceiling LED Spot & Avize compute live ceiling-level wall clearances", () => {
  const salonSpot = items.find((p) => p.id === "10-x2071")!;
  const clearances = computeWallClearances(
    [salonSpot.center[0], salonSpot.center[1], 2.848],
    [0.095, 0.096, 0.009],
    0,
    3.5,
    undefined,
    "ceiling",
  );
  assert.ok(clearances.length >= 2, "Ceiling LED spot should report clearances to nearby walls");
  assert.ok(
    clearances[0].start[2] >= 2.75 && clearances[0].start[2] <= 2.83,
    `Ceiling clearance laser Z should be near ceiling, got ${clearances[0].start[2]}`,
  );
});

test("WC Musluk parked on floor (even inside overlapping WC alcove wall box) is cleanly selectable", () => {
  const d10 = items.filter((p) => p.unit === 10);
  const musluk = d10.find((p) => p.label === "Musluk")!;
  assert.equal(musluk.mode, "wall");

  // Place Musluk on the WC floor inside the left walkable alcove (x=11.40, inside oversized walls box [11.05..11.55])
  const parkedInAlcove: Move = [11.4, 10.6, parkingZ(musluk), 90];
  assert.equal(allowed(musluk, parkedInAlcove), true);
  assert.equal(fits(musluk, parkedInAlcove, {}), true);

  // Standing in the middle of the WC looking down at the parked Musluk
  const eye: [number, number, number] = [11.75, 10.2, 1.6];
  const dir = unitRay(eye, [parkedInAlcove[0], parkedInAlcove[1], parkedInAlcove[2]]);
  const hit = pickPieceByRayObb(
    eye,
    dir,
    d10,
    (p) => (p.id === musluk.id ? parkedInAlcove : origin(p)),
    12.0,
  );
  assert.equal(hit?.piece.id, musluk.id, "Parked Musluk inside WC alcove must NOT be falsely occluded");

  // Meanwhile, a piece in the NEXT ROOM (Kiler) behind that same wall MUST remain occluded!
  const kilerShelf = d10.find((p) => p.label === "Kiler rafı")!;
  const kilerDir = unitRay(eye, [kilerShelf.center[0], kilerShelf.center[1], kilerShelf.center[2]]);
  const kilerHit = pickPieceByRayObb(eye, kilerDir, d10, (p) => origin(p), 12.0);
  assert.notEqual(
    kilerHit?.piece.id,
    kilerShelf.id,
    "Pieces behind solid walls in another room must remain occluded",
  );
});

test("WC Musluk moves cleanly to adjacent walls, and Q/R wall-carry guard prevents accidental floor drop", () => {
  const musluk = items.find((p) => p.unit === 10 && p.label === "Musluk")!;

  // While carrying in wall-mount mode (forced=false), Q/R MUST be blocked so wall-snapping stays active
  assert.equal(shouldBlockCarryWallRotate("wall", false), true);
  // Once explicitly parked on floor via T (forced=true), Q/R rotates freely on floor
  assert.equal(shouldBlockCarryWallRotate("wall", true), false);
  // Floor, ceiling, rug, surface pieces ALWAYS rotate freely while carrying
  assert.equal(shouldBlockCarryWallRotate("floor", false), false);
  assert.equal(shouldBlockCarryWallRotate("ceiling", false), false);
  assert.equal(shouldBlockCarryWallRotate("surface", false), false);

  // Adjacent WC walls (left x=11.55 and right x=11.95) both accept Musluk with auto-rotation
  const leftWallMove: Move = [11.55 + standOff(musluk), 10.6, 0.7, (0 - musluk.facing + 360) % 360];
  const rightWallMove: Move = [11.95 - standOff(musluk), 10.6, 0.7, (180 - musluk.facing + 360) % 360];
  assert.equal(fits(musluk, leftWallMove, {}), true);
  assert.equal(fits(musluk, rightWallMove, {}), true);

  // Parked Musluk on floor supports in-place Q/R rotation, whereas wall-mounted Musluk does not
  assert.equal(canPieceRotateInPlace(musluk, true, origin(musluk)), false);
  assert.equal(canPieceRotateInPlace(musluk, true, [11.75, 10.15, parkingZ(musluk), 0]), true);
});

test("ceiling fixtures (Avize, Perde, LED panel, Antre sarkıtı) rotate in place and get 5.5m 1:1 ceiling carry reach", () => {
  const d10 = items.filter((p) => p.unit === 10);
  const avize = d10.find((p) => p.label === "Avize")!;
  const spot = d10.find((p) => p.label === "Spot")!;
  const perde = d10.find((p) => p.label === "Perde")!;
  const ledPanel = d10.find((p) => p.label === "LED panel")!;

  assert.equal(canPieceRotateInPlace(avize), true);
  assert.equal(canPieceRotateInPlace(perde), true);
  assert.equal(canPieceRotateInPlace(ledPanel), true);
  assert.equal(canPieceRotateInPlace(spot), false); // Circular spot hides redundant Q/R hint

  assert.equal(computeInitialCarryReach("ceiling", 1.2), 5.5);
  assert.equal(computeInitialCarryReach("wall", 3.5), null);
  assert.equal(computeInitialCarryReach("surface", 3.5), null);
  assert.equal(computeInitialCarryReach("floor", 1.5), null);
  assert.equal(computeInitialCarryReach("floor", 3.4), 3.4);
  assert.equal(computeInitialCarryReach("floor", 8.0), 4.2);
});

test("collapsed sofas.ts placeholder indices return null so all 36 Kanepe sofas keep full pickable bounds", () => {
  const sofa = items.find((p) => p.unit === 10 && p.label === "Kanepe")!;
  // Simulate sofas.ts collapsing every triangle index in sofa.ranges[0] to a single sentinel vertex
  const [passIdx, firstTri, triCount] = sofa.ranges[0];
  const sentinelVertex = 5;
  const indices = new Uint32Array((firstTri + triCount) * 3);
  indices.fill(sentinelVertex, firstTri * 3, (firstTri + triCount) * 3);
  const positions = new Float32Array((sentinelVertex + 1) * 3);
  positions[sentinelVertex * 3] = sofa.center[0] + 0.9;
  positions[sentinelVertex * 3 + 1] = sofa.center[1] + 0.4;
  positions[sentinelVertex * 3 + 2] = 0.02;

  const passes: (PassGeometryArrays | null)[] = [null, null];
  passes[passIdx] = { positions, indices };

  const extracted = extractPieceLocalBoundsFromArrays(sofa, origin(sofa), passes);
  assert.equal(extracted, null, "Collapsed sentinel-vertex sofa mesh must fall back to pieces.json bounds");

  const visual = resolvePieceWorldVisualBounds(sofa, origin(sofa), new Map());
  assert.deepEqual(visual.size, sofa.size);
  assert.deepEqual(visual.center, sofa.center);
});

test("L-shaped Mutfak tezgâhı tests real counter arms so kitchen table, fridge, Avize and Spots are all pickable", () => {
  const d10 = items.filter((p) => p.unit === 10);
  const table = d10.find((p) => p.label === "Mutfak masası")!;
  const fridge = d10.find((p) => p.label === "Buzdolabı")!;
  const kitchenAvize = d10.find((p) => p.id === "10-x6514")!;
  const counter = d10.find((p) => p.id === "10-x4644")!;

  // Standing in the open center of D10 Mutfak (inside the giant 3.3m × 3.4m hollow AABB of Mutfak tezgâhı!)
  const kitchenEye: [number, number, number] = [7.4, 4.9, 1.6];

  const hitTable = pickPieceByRayObb(
    kitchenEye,
    unitRay(kitchenEye, [table.center[0], table.center[1], table.center[2]]),
    d10,
    (p) => origin(p),
    12.0,
  );
  assert.equal(hitTable?.piece.id, table.id, "Mutfak masası must be picked instead of hollow Mutfak tezgâhı");

  const hitFridge = pickPieceByRayObb(
    kitchenEye,
    unitRay(kitchenEye, [fridge.center[0], fridge.center[1], fridge.center[2]]),
    d10,
    (p) => origin(p),
    12.0,
  );
  assert.equal(hitFridge?.piece.id, fridge.id, "Buzdolabı must be picked cleanly inside Mutfak");

  const hitAvize = pickPieceByRayObb(
    kitchenEye,
    unitRay(kitchenEye, [kitchenAvize.center[0], kitchenAvize.center[1], kitchenAvize.center[2]]),
    d10,
    (p) => origin(p),
    12.0,
  );
  assert.equal(hitAvize?.piece.id, kitchenAvize.id, "Mutfak Avize must be picked cleanly looking up");

  // Aiming directly at the real west counter arm (x=5.81, y=4.66, z=0.88) still picks Mutfak tezgâhı!
  const hitCounter = pickPieceByRayObb(
    kitchenEye,
    unitRay(kitchenEye, [5.81, 4.66, 0.7]),
    d10,
    (p) => origin(p),
    12.0,
  );
  assert.equal(hitCounter?.piece.id, counter.id, "Aiming directly at counter arm must pick Mutfak tezgâhı");
});

test("Kiler Çamaşır makinesi inside open Kiler rafı frame is cleanly pickable from Kiler", () => {
  const d10 = items.filter((p) => p.unit === 10);
  const washer = d10.find((p) => p.label === "Çamaşır makinesi")!;
  const kilerEye: [number, number, number] = [10.35, 10.2, 1.5];

  const hitWasher = pickPieceByRayObb(
    kilerEye,
    unitRay(kilerEye, [washer.center[0], washer.center[1], washer.center[2]]),
    d10,
    (p) => origin(p),
    12.0,
  );
  assert.equal(hitWasher?.piece.id, washer.id, "Çamaşır makinesi should win over enclosing open Kiler rafı");
});

