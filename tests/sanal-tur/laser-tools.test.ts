import test from "node:test";
import assert from "node:assert/strict";
import sample from "../canli-tur/example.json";
import {
  buildDimensionTicks,
  buildSurfaceShapePoints,
  computeElevation,
  computeMeasurement,
  createEmptyStore,
  nextItemCode,
  parseSoloStore,
  pickBadgeAnchors,
  pickItemAlongRay,
  pushUndoSnapshot,
  relocateSoloItem,
  segmentLaserHits,
  serializeSoloStore,
  sliceHorizontalPlaneTriangles,
  sliceVerticalPlaneTriangles,
  sweep2DSegments,
  wallTextScaleMultiplier,
  type LaserRaySample,
  type SoloLaserItem,
  type Vec3,
} from "../../src/lib/sanal-tur/laser-math";
import { stroke } from "../../src/lib/canli-tur/stroke";
import { validate } from "../../src/lib/canli-tur/validate";
import { receiver } from "../../src/lib/canli-tur/transport";

test("computeElevation computes accurate floor-to-point height and drop-line", () => {
  const elev = computeElevation([4.2, 3.1, 1.154], 0.0);
  assert.equal(elev.heightCm, 115.4);
  assert.equal(elev.shortLabel, "+115,4 cm");
  assert.equal(elev.label, "Kot +115,4 cm");
  assert.deepEqual(elev.dropStart, [4.2, 3.1, 0]);
  assert.deepEqual(elev.dropEnd, [4.2, 3.1, 1.154]);

  const offset = computeElevation([4.2, 3.1, 2.52], 0.02);
  assert.equal(offset.heightCm, 250);
  assert.equal(offset.shortLabel, "+250,0 cm");
});

test("computeMeasurement computes 3D distance, horizontal span, and delta Kot", () => {
  const m = computeMeasurement([5.5, 2.0, 1.1], [5.5, 3.425, 1.45], 0, true);
  assert.equal(m.horizontalCm, 142.5);
  assert.equal(m.deltaZCm, 35);
  assert.equal(m.kotACm, 110);
  assert.equal(m.kotBCm, 145);
  assert.equal(m.sameSurface, true);
  assert.ok(Math.abs(m.totalCm - Math.hypot(142.5, 35)) < 0.15);
  assert.match(m.detail, /Yatay 142,5 cm/);
  assert.match(m.detail, /ΔKot \+35,0 cm/);
});

test("buildSurfaceShapePoints stays coplanar on wall, floor, and ceiling", () => {
  const wallStart: Vec3 = [5.5, 3.0, 1.2];
  const wallEnd: Vec3 = [5.5, 4.1, 1.8];
  for (const kind of ["line", "arrow", "circle", "rect"] as const) {
    const pts = buildSurfaceShapePoints(kind, wallStart, wallEnd, [1, 0, 0]);
    assert.ok(pts.length >= 2);
    for (const p of pts) {
      assert.ok(Math.abs(p[0] - 5.5) < 1e-6, `wall ${kind} x drifted: ${p[0]}`);
    }
  }

  const ceilStart: Vec3 = [3.2, 3.5, 2.55];
  const ceilEnd: Vec3 = [4.0, 4.1, 2.55];
  for (const kind of ["line", "arrow", "circle", "rect"] as const) {
    const pts = buildSurfaceShapePoints(kind, ceilStart, ceilEnd, [0, 0, -1]);
    assert.ok(pts.length >= 2);
    for (const p of pts) {
      assert.ok(Math.abs(p[2] - 2.55) < 1e-6, `ceiling ${kind} z drifted: ${p[2]}`);
    }
    if (kind === "rect") assert.equal(pts.length, 5);
    if (kind === "circle") assert.equal(pts.length, 49);
  }

  const floorStart: Vec3 = [3.2, 3.5, 0.0];
  const floorEnd: Vec3 = [3.8, 3.9, 0.0];
  const floorRect = buildSurfaceShapePoints("rect", floorStart, floorEnd, [0, 0, 1]);
  assert.equal(floorRect.length, 5);
  assert.ok(floorRect.every((p) => Math.abs(p[2]) < 1e-6));
});

test("buildDimensionTicks creates orthogonal end ticks on wall and ceiling", () => {
  const wallTicks = buildDimensionTicks([5.5, 2.0, 1.1], [5.5, 3.5, 1.1], [1, 0, 0], 0.05);
  assert.equal(wallTicks.length, 2);
  for (const [a, b] of wallTicks) {
    assert.ok(Math.abs(a[0] - 5.5) < 1e-6);
    assert.ok(Math.abs(b[0] - 5.5) < 1e-6);
    assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - 0.1) < 1e-6);
  }
});

test("segmentLaserHits splits across doorways and merges wrap-around segments", () => {
  const samples: LaserRaySample[] = [
    { point: [0, 0, 1.1], valid: true, dist: 2.0 },
    { point: [0.1, 0, 1.1], valid: true, dist: 2.0 },
    // Open doorway jump
    { point: [0.1, 2.5, 1.1], valid: true, dist: 4.5 },
    { point: [0.2, 2.5, 1.1], valid: true, dist: 4.5 },
    // Miss
    { point: [0, 0, 0], valid: false, dist: 0 },
    // Wrap back near start
    { point: [-0.15, 0, 1.1], valid: true, dist: 2.0 },
    { point: [-0.05, 0, 1.1], valid: true, dist: 2.0 },
  ];
  const segs = segmentLaserHits(samples, 0.3, true);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].length, 4); // merged wrap-around segment
  assert.equal(segs[1].length, 2);

  const badges = pickBadgeAnchors(
    [
      [
        [0, 0, 1.1],
        [2.4, 0, 1.1],
      ],
      [
        [2.4, 0, 1.1],
        [2.4, 2.8, 1.1],
      ],
    ],
    1.0,
    4,
  );
  assert.equal(badges.length, 2);
});

test("SoloLaserStore serializes, parses, and increments codes cleanly", () => {
  const empty = createEmptyStore();
  assert.equal(nextItemCode(empty.items, "measure"), "Ö-01");
  assert.equal(nextItemCode(empty.items, "kot"), "KOT-01");
  assert.equal(nextItemCode(empty.items, "note", "defect"), "H-01");

  const item: SoloLaserItem = {
    id: "m1",
    code: "Ö-01",
    kind: "measure",
    status: "open",
    roomId: 10,
    unit: 10,
    roomLabel: "Salon",
    surface: "wall",
    world: [5.5, 3.0, 1.1],
    normal: [1, 0, 0],
    points: [
      [5.5, 3.0, 1.1],
      [5.5, 4.2, 1.1],
    ],
    floorZ: 0,
    elevationCm: 110,
    text: "TV duvarı",
    color: "#38bdf8",
    createdAt: "2026-12-20T00:00:00.000Z",
  };
  const roundTripped = parseSoloStore(serializeSoloStore({ schema: "selvi-laser-v1", items: [item] }));
  assert.equal(roundTripped.items.length, 1);
  assert.equal(roundTripped.items[0].code, "Ö-01");
  assert.equal(nextItemCode(roundTripped.items, "measure"), "Ö-02");
});

test("Canlı Tur validator & stroke accept valid ceiling and floor marks and reject invalid ones", () => {
  const doc = validate(sample);
  const base = doc.after.annotations[0];
  const roomId = base.roomId;
  const pose = doc.after.places[0].pose;

  // Ceiling annotation with circle stroke
  const ceilAnchor = {
    world: [pose.x, pose.y, 2.55] as Vec3,
    normal: [0, 0, -1] as Vec3,
    surface: "ceiling" as const,
    faceKey: `ceiling/${roomId}`,
  };
  const ceilCircle = stroke("circle", ceilAnchor, [pose.x + 0.25, pose.y, 2.55]);
  assert.equal(ceilCircle.length, 49);
  assert.ok(ceilCircle.every((p) => Math.abs(p[2] - 2.55) < 1e-6));

  // Floor annotation with arrow stroke
  const floorAnchor = {
    world: [pose.x, pose.y, 0.0] as Vec3,
    normal: [0, 0, 1] as Vec3,
    surface: "floor" as const,
    faceKey: `floor/${roomId}`,
  };
  const floorArrow = stroke("arrow", floorAnchor, [pose.x + 0.3, pose.y + 0.15, 0.0]);
  assert.ok(floorArrow.every((p) => Math.abs(p[2]) < 1e-6));

  const validDoc = structuredClone(doc);
  validDoc.after.annotations.push(
    {
      ...base,
      id: "ceil-1",
      code: "D-91",
      kind: "circle",
      anchor: ceilAnchor,
      points: ceilCircle,
    },
    {
      ...base,
      id: "floor-1",
      code: "D-92",
      kind: "arrow",
      anchor: floorAnchor,
      points: floorArrow,
    },
  );
  assert.equal(validate(validDoc).after.annotations.length, doc.after.annotations.length + 2);

  // Invalid ceiling z (0.5m is not ceiling)
  const badCeil = structuredClone(doc);
  badCeil.after.annotations.push({
    ...base,
    id: "ceil-bad",
    code: "D-93",
    kind: "note",
    anchor: { ...ceilAnchor, world: [pose.x, pose.y, 0.5] },
    points: undefined,
  });
  assert.throws(() => validate(badCeil));

  // Invalid floor normal ([0,0,-1] on floor)
  const badFloor = structuredClone(doc);
  badFloor.after.annotations.push({
    ...base,
    id: "floor-bad",
    code: "D-94",
    kind: "note",
    anchor: { ...floorAnchor, normal: [0, 0, -1] },
    points: undefined,
  });
  assert.throws(() => validate(badFloor));
});

test("Canlı Tur transport accepts host 360° level sync and rejects non-host level packets", () => {
  const sessionId = crypto.randomUUID();
  const members = new Set(["host-1", "guest-1"]);
  const received: string[] = [];
  const recv = receiver(sessionId, 1, "host-1", members, (_sender, p) => {
    received.push(p.type);
  });

  // Non-host trying to broadcast 360° level laser must be ignored
  recv("guest-1", {
    v: 1,
    sessionId,
    epoch: 1,
    seq: 1,
    type: "level",
    mode: "horizontal",
    color: "green",
    origin: [4.0, 3.0, 1.1],
    yaw: 0,
    floorZ: 0,
    roomId: 10,
  });
  assert.deepEqual(received, []);

  // Host broadcasting 360° level laser must succeed
  recv("host-1", {
    v: 1,
    sessionId,
    epoch: 1,
    seq: 1,
    type: "level",
    mode: "cross",
    color: "green",
    origin: [4.0, 3.0, 1.1],
    yaw: 0.4,
    floorZ: 0,
    roomId: 10,
  });
  assert.deepEqual(received, ["level"]);

  // Guest enriched laser pointer packet with kotCm/surface/normal must succeed
  recv("guest-1", {
    v: 1,
    sessionId,
    epoch: 1,
    seq: 2,
    type: "laser",
    world: [5.5, 3.0, 1.15],
    roomId: 10,
    poseSeq: 1,
    surface: "wall",
    normal: [1, 0, 0],
    kotCm: 115,
  });
  assert.deepEqual(received, ["level", "laser"]);
});

test("sliceHorizontalPlaneTriangles + sweep2DSegments hits room walls accurately and returns -1 through open doorway", () => {
  // Build a 4m x 4m room centered at (0,0), z in [0, 3], with an open doorway on +X wall for y in [-0.5, 0.5]
  const out: number[] = [];
  const addQuad = (
    a: Vec3, b: Vec3, c: Vec3, d: Vec3,
  ) => {
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  // -X wall at x = -2
  addQuad([-2, -2, 0], [-2, 2, 0], [-2, 2, 3], [-2, -2, 3]);
  // -Y wall at y = -2
  addQuad([-2, -2, 0], [2, -2, 0], [2, -2, 3], [-2, -2, 3]);
  // +Y wall at y = +2
  addQuad([-2, 2, 0], [2, 2, 0], [2, 2, 3], [-2, 2, 3]);
  // +X wall split with doorway gap y in [-0.5, 0.5]
  addQuad([2, -2, 0], [2, -0.5, 0], [2, -0.5, 3], [2, -2, 3]);
  addQuad([2, 0.5, 0], [2, 2, 0], [2, 2, 3], [2, 0.5, 3]);

  const tris = new Float32Array(out);
  const segs = sliceHorizontalPlaneTriangles(tris, 1.1, 0, 0, 10);
  assert.ok(segs.length >= 5);

  const dists = sweep2DSegments(segs, 360, 0.08, 10);
  // Angle 0 (+X) shoots straight through the doorway -> miss (-1)
  assert.equal(dists[0], -1);
  // Angle 90 (+Y), 180 (-X), 270 (-Y) hit walls at exact 2.0m
  assert.ok(Math.abs(dists[90] - 2.0) < 1e-4, `expected 2.0 got ${dists[90]}`);
  assert.ok(Math.abs(dists[180] - 2.0) < 1e-4, `expected 2.0 got ${dists[180]}`);
  assert.ok(Math.abs(dists[270] - 2.0) < 1e-4, `expected 2.0 got ${dists[270]}`);
  // Angle 135 hits corner (-2, 2) at sqrt(8)
  assert.ok(Math.abs(dists[135] - Math.SQRT2 * 2) < 1e-3);
});

test("sliceVerticalPlaneTriangles hits floor, walls, and ceiling and stays fast on 20k triangles", () => {
  const out: number[] = [];
  const addQuad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  // Floor at z=0, ceiling at z=2.8, walls at y=-2 and y=2 (x in [-2, 2])
  addQuad([-2, -2, 0], [2, -2, 0], [2, 2, 0], [-2, 2, 0]);
  addQuad([-2, -2, 2.8], [2, -2, 2.8], [2, 2, 2.8], [-2, 2, 2.8]);
  addQuad([-2, -2, 0], [2, -2, 0], [2, -2, 2.8], [-2, -2, 2.8]);
  addQuad([-2, 2, 0], [2, 2, 0], [2, 2, 2.8], [-2, 2, 2.8]);

  // Vertical plane along +Y (planeDirX=0, planeDirY=1) from origin (0, 0, 1.1)
  const vSegs = sliceVerticalPlaneTriangles(new Float32Array(out), 0, 0, 1.1, 0, 1, 10);
  const vDists = sweep2DSegments(vSegs, 144, 0.08, 10);
  // i=0 (+Y horizontal) -> 2.0m, i=36 (+Z ceiling) -> 1.7m, i=72 (-Y) -> 2.0m, i=108 (-Z floor) -> 1.1m
  assert.ok(Math.abs(vDists[0] - 2.0) < 1e-4);
  assert.ok(Math.abs(vDists[36] - 1.7) < 1e-4);
  assert.ok(Math.abs(vDists[72] - 2.0) < 1e-4);
  assert.ok(Math.abs(vDists[108] - 1.1) < 1e-4);

  // Performance guard: 20,000 triangles sliced & swept in < 120ms
  const big = new Float32Array(20000 * 9);
  for (let i = 0; i < 20000; i++) {
    const base = i * 9;
    const x = ((i % 200) - 100) * 0.1;
    const y = (Math.floor(i / 200) - 50) * 0.1;
    const z = i % 10 === 0 ? 0.5 : 3.5;
    big[base] = x; big[base + 1] = y; big[base + 2] = z;
    big[base + 3] = x + 0.08; big[base + 4] = y; big[base + 5] = z;
    big[base + 6] = x; big[base + 7] = y + 0.08; big[base + 8] = z + 1.0;
  }
  const t0 = performance.now();
  const perfSegs = sliceHorizontalPlaneTriangles(big, 1.1, 0, 0, 14.8);
  sweep2DSegments(perfSegs, 216, 0.08, 14.2);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 120, `20k-triangle horizontal sweep took ${elapsed.toFixed(1)}ms (> 120ms)`);
});

test("segmentLaserHits preserves oblique walls and SoloLaserStore preserves endNormal", () => {
  // Oblique wall where consecutive rays have 0.35m spatial gap but small radial distance change
  const oblique: LaserRaySample[] = [
    { point: [3.0, 0.0, 1.1], valid: true, dist: 3.0 },
    { point: [3.1, 0.34, 1.1], valid: true, dist: 3.12 },
    { point: [3.2, 0.68, 1.1], valid: true, dist: 3.27 },
  ];
  const segs = segmentLaserHits(oblique, 0.42, false, 0.28);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].length, 3);

  const item: SoloLaserItem = {
    id: "m-cross",
    code: "Ö-05",
    kind: "measure",
    status: "open",
    roomId: 10,
    unit: 10,
    roomLabel: "Salon",
    surface: "wall",
    world: [5.5, 3.0, 1.1],
    normal: [1, 0, 0],
    endNormal: [0, 0, -1],
    points: [
      [5.5, 3.0, 1.1],
      [4.5, 3.0, 2.6],
    ],
    floorZ: 0,
    elevationCm: 110,
    text: "Duvar-tavan çapraz",
    color: "#38bdf8",
    createdAt: "2026-12-20T00:00:00.000Z",
  };
  const parsed = parseSoloStore(serializeSoloStore({ schema: "selvi-laser-v1", items: [item] }));
  assert.deepEqual(parsed.items[0].endNormal, [0, 0, -1]);
});

test("relocateSoloItem moves notes and re-orients wall drawings cleanly onto rotated walls", () => {
  const note: SoloLaserItem = {
    id: "n-1",
    code: "N-01",
    kind: "note",
    status: "open",
    roomId: 10,
    unit: 10,
    roomLabel: "Salon",
    surface: "wall",
    world: [5.5, 2.0, 1.2],
    normal: [-1, 0, 0],
    floorZ: 0,
    elevationCm: 120,
    text: "Priz +30 cm",
    textScale: "lg",
    color: "#111827",
    createdAt: "2026-12-22T00:00:00.000Z",
  };

  const movedNote = relocateSoloItem(note, {
    world: [3.2, 4.8, 1.55],
    normal: [0, -1, 0],
    surface: "wall",
    floorZ: 0.02,
    roomId: 11,
    unit: 10,
    roomLabel: "Mutfak",
  });
  assert.deepEqual(movedNote.world, [3.2, 4.8, 1.55]);
  assert.deepEqual(movedNote.normal, [0, -1, 0]);
  assert.equal(movedNote.elevationCm, 153);
  assert.equal(movedNote.roomLabel, "Mutfak");
  assert.equal(movedNote.text, "Priz +30 cm");
  assert.equal(movedNote.textScale, "lg");

  // Drawing on +X wall (normal [1,0,0]) relocated to +Y wall (normal [0,1,0]) stays coplanar at y=4.0
  const arrowPts = buildSurfaceShapePoints("arrow", [2.0, 1.0, 1.2], [2.0, 1.8, 1.6], [1, 0, 0]);
  const drawItem: SoloLaserItem = {
    ...note,
    id: "d-1",
    kind: "draw",
    drawShape: "arrow",
    world: arrowPts[0],
    normal: [1, 0, 0],
    points: arrowPts,
    text: "",
  };
  const movedDraw = relocateSoloItem(drawItem, {
    world: [3.5, 4.0, 1.4],
    normal: [0, 1, 0],
    surface: "wall",
    floorZ: 0,
    roomId: 10,
    unit: 10,
    roomLabel: "Salon",
  });
  assert.ok(movedDraw.points && movedDraw.points.length === arrowPts.length);
  for (const p of movedDraw.points) {
    assert.ok(Math.abs(p[1] - 4.0) < 1e-6, `relocated drawing drifted off y=4 plane: ${p[1]}`);
  }
});

test("pickItemAlongRay selects wall notes, pins, and drawings accurately while respecting occlusion", () => {
  const base: SoloLaserItem = {
    id: "pin-1",
    code: "N-01",
    kind: "note",
    status: "open",
    roomId: 10,
    unit: 10,
    roomLabel: "Salon",
    surface: "wall",
    world: [4.0, 0.0, 1.2],
    normal: [-1, 0, 0],
    floorZ: 0,
    elevationCm: 120,
    text: "",
    color: "#ef4444",
    createdAt: "2026-12-22T00:00:00.000Z",
  };
  const farNote: SoloLaserItem = {
    ...base,
    id: "note-far",
    world: [7.0, 0.0, 1.2],
    text: "Arka oda",
  };
  const drawLine: SoloLaserItem = {
    ...base,
    id: "draw-1",
    kind: "draw",
    points: [
      [4.0, 0.8, 1.0],
      [4.0, 0.8, 1.8],
    ],
    world: [4.0, 0.8, 1.0],
  };

  // Ray from (0,0,1.2) along +X hits pin-1 directly
  const hitPin = pickItemAlongRay([base, farNote, drawLine], 10, [0, 0, 1.2], [1, 0, 0], 4.0);
  assert.equal(hitPin?.id, "pin-1");

  // Ray occluded by a closer wall at 2.5m rejects pin-1 at 4.0m
  const occluded = pickItemAlongRay([base, farNote], 10, [0, 0, 1.2], [1, 0, 0], 2.5);
  assert.equal(occluded, null);

  // Ray aimed at middle of vertical drawing hits draw-1
  const hitDraw = pickItemAlongRay([base, drawLine], 10, [0, 0.8, 1.4], [1, 0, 0], 4.0);
  assert.equal(hitDraw?.id, "draw-1");

  // Scale multipliers and bounded undo stack
  assert.ok(wallTextScaleMultiplier("sm") < wallTextScaleMultiplier("md"));
  assert.ok(wallTextScaleMultiplier("lg") > wallTextScaleMultiplier("md"));
  let stack: number[] = [];
  for (let i = 1; i <= 35; i++) stack = pushUndoSnapshot(stack, i, 30);
  assert.equal(stack.length, 30);
  assert.equal(stack[0], 6);
  assert.equal(stack[29], 35);
});

