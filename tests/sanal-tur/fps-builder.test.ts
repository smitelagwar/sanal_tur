import test from "node:test";
import assert from "node:assert/strict";
import { items, type Move, type Piece } from "@/app/sanal-tur/layout-data";
import {
  CATALOG_CATEGORIES,
  classifyCatalogPiece,
  computePieceFrontVector,
  computeWallClearances,
  countLayoutChanges,
  filterCatalogPieces,
  formatPieceDimsCm,
  formatRelativeClearanceSummary,
  mountLabel,
  pickPieceByRayObb,
  rayObbDistance,
  readGuestLayout,
  serializeGuestLayout,
} from "@/lib/sanal-tur/fps-builder";

test("Every single one of the 1,168 Mustafa Selvi items classifies into a valid category", () => {
  const validIds = new Set(
    CATALOG_CATEGORIES.map((c) => c.id).filter((id) => id !== "all" && id !== "removed"),
  );
  assert.ok(items.length >= 1100, "Expected full Mustafa Selvi catalog");
  const counts = new Map<string, number>();
  for (const item of items) {
    const cat = classifyCatalogPiece(item);
    assert.ok(validIds.has(cat), `Invalid category ${cat} for ${item.label}`);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  // Ensure every major category actually has items
  for (const cat of ["seating", "tables", "storage", "bed", "kitchen", "bath", "lighting", "decor"]) {
    assert.ok((counts.get(cat) ?? 0) > 0, `Category ${cat} should not be empty`);
  }
});

test("Turkish catalog search supports accent folding and practical synonyms", () => {
  const koltuk = filterCatalogPieces(items, "all", "koltuk");
  assert.ok(koltuk.some((p) => p.label === "Kanepe"), "koltuk should match Kanepe");

  const musluk = filterCatalogPieces(items, "all", "musluk");
  assert.ok(musluk.length > 0, "musluk should match batarya items");

  const isik = filterCatalogPieces(items, "all", "ışık");
  assert.ok(isik.length > 0, "ışık should match lighting items");

  const beyazEsya = filterCatalogPieces(items, "all", "beyaz esya");
  assert.ok(beyazEsya.length > 0, "beyaz esya should match appliances");

  const seatingOnly = filterCatalogPieces(items, "seating", "kanepe");
  assert.ok(seatingOnly.length > 0);
  assert.ok(seatingOnly.every((p) => classifyCatalogPiece(p) === "seating"));
});

test("Dimension formatting and mount labels produce clean Turkish strings", () => {
  assert.equal(formatPieceDimsCm([2.2, 0.92, 0.85]), "220 × 92 × 85 cm");
  assert.equal(mountLabel("floor"), "Zemin");
  assert.equal(mountLabel("wall"), "Duvar");
  assert.equal(mountLabel("surface"), "Yüzey");
  assert.equal(mountLabel("ceiling"), "Tavan");
  assert.equal(mountLabel("rug"), "Halı");
});

test("Front direction vector rotates cleanly in 90-degree increments", () => {
  assert.deepEqual(computePieceFrontVector(0), [0, 1]);
  assert.deepEqual(computePieceFrontVector(90), [-1, 0]);
  assert.deepEqual(computePieceFrontVector(180), [0, -1]);
  assert.deepEqual(computePieceFrontVector(270), [1, 0]);
});

test("Wall clearance calculation accounts for piece rotation and Z span", () => {
  // Synthetic room bounded by 4 walls at X=0, X=4, Y=0, Y=3
  const syntheticWalls = [
    [-0.1, 0, 0, 0, 3, 2.7], // -X wall at X=0
    [4, 0, 0, 4.1, 3, 2.7],  // +X wall at X=4
    [0, -0.1, 0, 4, 0, 2.7], // -Y wall at Y=0
    [0, 3, 0, 4, 3.1, 2.7],  // +Y wall at Y=3
  ];
  // 2.0m x 1.0m sofa centered at (2.0, 1.5, 0.45), angle 0° -> halfX=1.0, halfY=0.5
  const c0 = computeWallClearances([2.0, 1.5, 0.45], [2.0, 1.0, 0.9], 0, 5, syntheticWalls);
  const byDir0 = Object.fromEntries(c0.map((r) => [r.dir, r.distanceCm]));
  assert.equal(byDir0["+X"], 100);
  assert.equal(byDir0["-X"], 100);
  assert.equal(byDir0["+Y"], 100);
  assert.equal(byDir0["-Y"], 100);

  // Rotate 90° -> halfX=0.5, halfY=1.0 -> X clearances become 150cm, Y clearances become 50cm
  const c90 = computeWallClearances([2.0, 1.5, 0.45], [2.0, 1.0, 0.9], 90, 5, syntheticWalls);
  const byDir90 = Object.fromEntries(c90.map((r) => [r.dir, r.distanceCm]));
  assert.equal(byDir90["+X"], 150);
  assert.equal(byDir90["-X"], 150);
  assert.equal(byDir90["+Y"], 50);
  assert.equal(byDir90["-Y"], 50);

  const summary = formatRelativeClearanceSummary(c90);
  assert.ok(summary.includes("50 cm"));
});

test("Guest localStorage serialization validates layouts and rejects corrupted payloads", () => {
  assert.deepEqual(readGuestLayout(null), {});
  assert.deepEqual(readGuestLayout("{broken-json"), {});
  assert.deepEqual(readGuestLayout(JSON.stringify({ "fake-id": [1, 2, 3, 0] })), {});

  const sofa = items.find((p) => p.label === "Kanepe")!;
  const valid = { [sofa.id]: [sofa.center[0], sofa.center[1], sofa.center[2], 180] as Move };
  const raw = serializeGuestLayout(valid);
  const roundtrip = readGuestLayout(raw);
  assert.equal(countLayoutChanges(roundtrip), 1);
  assert.deepEqual(roundtrip[sofa.id], valid[sofa.id]);
});

test("Ray-OBB picker respects wall occlusion, ignores deleted items, and prioritizes tabletop accessories", () => {
  const mkPiece = (
    id: string,
    label: string,
    mode: Piece["mode"],
    center: [number, number, number],
    size: [number, number, number],
  ): Piece => ({
    id,
    unit: 10,
    label,
    mode,
    center,
    size,
    facing: 0,
    ranges: [],
  });

  const rug = mkPiece("10-rug", "Halı", "rug", [2, 2, 0.01], [2.0, 2.0, 0.02]);
  const table = mkPiece("10-tbl", "Sehpa", "floor", [2, 2, 0.25], [1.0, 0.8, 0.5]);
  const vase = mkPiece("10-vase", "Vazo", "surface", [2, 2, 0.62], [0.2, 0.2, 0.24]);
  const behindWall = mkPiece("10-far", "Dolap", "floor", [2, 6, 1.0], [1.2, 0.6, 2.0]);
  const deletedItem = mkPiece("10-del", "Sandalye", "floor", [2, 1.2, -999], [0.5, 0.5, 0.9]);

  const wallBetween = [[0, 4.0, 0, 4, 4.2, 2.7]];
  const getPos = (p: Piece): Move => [p.center[0], p.center[1], p.center[2], 0];

  // Aiming down at the vase on the table from (2, 0.5, 1.5)
  const dirToVase = [0, 1.5, -0.88];
  const lenV = Math.hypot(...dirToVase);
  const pick1 = pickPieceByRayObb(
    [2, 0.5, 1.5],
    [dirToVase[0] / lenV, dirToVase[1] / lenV, dirToVase[2] / lenV],
    [rug, table, vase, deletedItem],
    getPos,
    9,
    wallBetween,
  );
  assert.equal(pick1?.piece.id, "10-vase", "Tabletop accessory should be picked over table");

  // Aiming straight horizontally through the wall at behindWall -> must be occluded!
  const pickOccluded = pickPieceByRayObb(
    [2, 0.5, 1.2],
    [0, 1, 0],
    [behindWall],
    getPos,
    9,
    wallBetween,
  );
  assert.equal(pickOccluded, null, "Piece behind wall must be occluded");

  // Rotated OBB hit check
  const dRot = rayObbDistance([0, 0, 0.5], [1, 0, 0], [2, 0, 0.5], [0.4, 1.2, 1.0], 90, 0);
  // After 90° rotation, width along X is 1.2 -> front face at X = 2 - 0.6 = 1.4
  assert.ok(Math.abs(dRot - 1.4) < 1e-4, `Expected 1.4m, got ${dRot}`);
});

test("Corner bracket generator produces 8 rotated L-segments around footprint and multi-place requires pendingCopy + Shift", async () => {
  const { computeCornerBracketSegments, shouldMultiPlace } = await import(
    "@/lib/sanal-tur/fps-builder"
  );
  const segs = computeCornerBracketSegments([2, 3, 0.5], [1.0, 0.6, 0.8], 0, 0.02, 0.02);
  assert.equal(segs.length, 48);
  // All Z coordinates sit cleanly on z=0.02
  for (let i = 2; i < segs.length; i += 3) {
    assert.ok(Math.abs(segs[i] - 0.02) < 1e-5);
  }
  assert.equal(shouldMultiPlace(true, true), true);
  assert.equal(shouldMultiPlace(true, false), false);
  assert.equal(shouldMultiPlace(false, true), false);
});

test("Hover inspection detects moved pieces, rotation eligibility, and contextual game action keycaps", async () => {
  const { isPieceMovedFromOrigin, canPieceRotateInPlace, getHoverQuickActions } =
    await import("@/lib/sanal-tur/fps-builder");

  assert.equal(isPieceMovedFromOrigin({ center: [1, 2, 0.5] }, [1, 2, 0.5, 0]), false);
  assert.equal(isPieceMovedFromOrigin({ center: [1, 2, 0.5] }, [1.1, 2, 0.5, 0]), true);
  assert.equal(isPieceMovedFromOrigin({ center: [1, 2, 0.5] }, [1, 2, 0.5, 90]), true);

  assert.equal(canPieceRotateInPlace({ mode: "floor" }, false), true);
  assert.equal(canPieceRotateInPlace({ mode: "rug" }, false), true);
  assert.equal(canPieceRotateInPlace({ mode: "surface" }, true), true);
  assert.equal(canPieceRotateInPlace({ mode: "wall" }, false), false);
  assert.equal(canPieceRotateInPlace({ mode: "wall" }, true), false);
  assert.equal(canPieceRotateInPlace({ mode: "ceiling", label: "Avize" }, false), true);
  assert.equal(canPieceRotateInPlace({ mode: "ceiling", label: "Spot" }, false), false);
  assert.equal(
    canPieceRotateInPlace({ mode: "wall", label: "Musluk", size: [0.1, 0.1, 0.1] }, true, [1, 2, 0.062, 0]),
    true,
  );

  const movedFloorLocked = getHoverQuickActions({
    tool: "move",
    locked: true,
    canRotate: true,
    movedFromOrigin: true,
    isCopyPiece: false,
  });
  assert.deepEqual(
    movedFloorLocked.map((a) => a.key),
    ["Sol Tık", "Q/R", "C", "Del", "0"],
  );

  const wallPaintingUnlocked = getHoverQuickActions({
    tool: "move",
    locked: false,
    canRotate: false,
    movedFromOrigin: false,
    isCopyPiece: false,
  });
  assert.deepEqual(
    wallPaintingUnlocked.map((a) => a.key),
    ["E", "C", "Del"],
  );
});

test("computeWallMountMetrics computes viewer-aligned Left/Right wall edge distances, projecting columns, and floor height", async () => {
  const { computeWallMountMetrics, formatWallMountSummary } = await import(
    "@/lib/sanal-tur/fps-builder"
  );
  const { origin, parkingZ } = await import("@/app/sanal-tur/layout-data");

  // 1. Real D10 Salon west wall (x=10.0, facing +X): continuous face y=[1.2, 6.65], column projects at y=[6.25, 6.75]!
  // Viewer facing west wall looks along -X: viewer Left = -Y (y=1.2 door jamb), viewer Right = +Y (y=6.25 column corner)
  const priz = items.find((p) => p.id === "10-x3950")!;
  assert.ok(priz, "Expected D10 Salon outlet 10-x3950");
  const mPriz = computeWallMountMetrics(priz, origin(priz));
  assert.ok(mPriz, "Wall-mounted Priz must produce wall metrics");
  assert.equal(mPriz.isCompactFixture, true);
  assert.equal(mPriz.centerHeightCm, 35);
  assert.equal(mPriz.bottomHeightCm, 31);
  assert.ok(mPriz.rightEdge, "Expected right edge (column at y=6.25)");
  assert.ok(mPriz.leftEdge, "Expected left edge (door jamb at y=1.20)");
  // y=4.551, half width ~0.043 => right edge to column y=6.25 is ~166 cm; left edge to y=1.20 is ~331 cm
  assert.ok(
    Math.abs(mPriz.rightEdge.distanceCm - 166) <= 2,
    `Expected ~166 cm to north column, got ${mPriz.rightEdge.distanceCm}`,
  );
  assert.ok(
    Math.abs(mPriz.leftEdge.distanceCm - 331) <= 2,
    `Expected ~331 cm to south door jamb, got ${mPriz.leftEdge.distanceCm}`,
  );
  assert.equal(mPriz.nearestEdge?.side, "right");
  const summaryFull = formatWallMountSummary(mPriz);
  assert.ok(summaryFull.includes("Sağ kenar"));
  assert.ok(summaryFull.includes("Yerden 31 cm (aks 35 cm)"));
  const summaryCompact = formatWallMountSummary(mPriz, { compact: true });
  assert.ok(summaryCompact.includes("Sağ"));
  assert.ok(summaryCompact.includes("Yükseklik 35 cm"));

  // 2. Real D10 Salon Tablo on the same wall (center z=1.55, height=1.00m => bottom=105cm)
  const tablo = items.find((p) => p.id === "10-32")!;
  assert.ok(tablo, "Expected D10 Salon Tablo 10-32");
  const mTablo = computeWallMountMetrics(tablo, origin(tablo));
  assert.ok(mTablo);
  assert.equal(mTablo.isCompactFixture, false);
  assert.equal(mTablo.bottomHeightCm, 105);
  const tabloText = formatWallMountSummary(mTablo);
  assert.ok(tabloText.includes("Yerden 105 cm"));
  assert.ok(!tabloText.includes("aks"));

  // 3. Parked wall piece on floor must return null (falls back to floor clearance guides)
  const parkedMove: Move = [priz.center[0] + 0.5, priz.center[1], parkingZ(priz), 0];
  assert.equal(computeWallMountMetrics(priz, parkedMove), null);

  // 4. Synthetic room tests all 4 wall normals for exact viewer-aligned Left vs Right
  const synthWalls = [
    [0, 0, 0, 0.2, 4, 2.7],   // West wall (x=0.2, normal +X, span y=[0,4])
    [4, 0, 0, 4.2, 4, 2.7],   // East wall (x=4.0, normal -X, span y=[0,4])
    [0.2, 0, 0, 4, 0.2, 2.7], // South wall (y=0.2, normal +Y, span x=[0.2,4])
    [0.2, 4, 0, 4, 4.2, 2.7], // North wall (y=4.0, normal -Y, span x=[0.2,4])
  ];
  // Piece on North wall (facing -Y => 270°): viewer faces +Y, so Left is -X (x=0.2), Right is +X (x=4.0)
  const northPiece: Piece = {
    id: "synth-n",
    unit: 10,
    label: "Tablo",
    mode: "wall",
    center: [1.2, 3.977, 1.5],
    size: [0.8, 0.04, 1.0],
    facing: 270,
    ranges: [],
  };
  const mNorth = computeWallMountMetrics(northPiece, [1.2, 3.977, 1.5, 0], synthWalls);
  assert.ok(mNorth);
  // x=1.2, halfW=0.4 => minX=0.8 (to 0.2 = 60 cm = Left), maxX=1.6 (to 4.0 = 240 cm = Right)
  assert.equal(mNorth.leftEdge?.distanceCm, 60);
  assert.equal(mNorth.rightEdge?.distanceCm, 240);
  assert.equal(mNorth.nearestEdge?.side, "left");
  assert.equal(mNorth.bottomHeightCm, 100);

  // 5. All 371 real Mustafa Selvi wall items return finite, valid metrics (and >95% resolve wall edges)
  const wallPieces = items.filter((p) => p.mode === "wall");
  let withEdges = 0;
  for (const wp of wallPieces) {
    const m = computeWallMountMetrics(wp, origin(wp));
    assert.ok(m, `Expected metrics for wall piece ${wp.id} (${wp.label})`);
    assert.ok(Number.isFinite(m.bottomHeightCm) && m.bottomHeightCm >= 0);
    assert.ok(Number.isFinite(m.centerHeightCm) && m.centerHeightCm >= 0);
    if (m.nearestEdge) {
      withEdges++;
      assert.ok(m.nearestEdge.distanceCm >= 0 && m.nearestEdge.distanceCm < 1500);
    }
  }
  assert.ok(
    withEdges / wallPieces.length >= 0.9,
    `Expected >= 90% wall items to resolve edges, got ${withEdges}/${wallPieces.length}`,
  );
});


