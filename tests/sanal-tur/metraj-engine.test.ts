import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import {
  buildFurnitureMask,
  computeUnitRawMetraj,
  decodeBinaryToMeshData,
  DEFAULT_METRAJ_OPTIONS,
  evaluateMetrajScope,
  formatMetrajCsv,
  formatMetrajPlainText,
  type ArchitecturalMeshData,
  type PieceExclusionRecord,
  type RoomRecord,
  type UnitRawMetraj,
} from "../../src/lib/sanal-tur/metraj-engine";

function findSceneBinary(filename: string): string | null {
  const candidates = [
    path.resolve("public/selvi", filename),
    path.join(os.tmpdir(), "selvi-cache-a99c10d8", filename),
    path.join(os.tmpdir(), "selvi-cache-c308961b", filename),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function readGzipAsset(filename: string): Uint8Array {
  const filePath = findSceneBinary(filename);
  if (!filePath) throw new Error(`Missing scene asset: ${filename}`);
  return new Uint8Array(gunzipSync(readFileSync(filePath)));
}

function loadRealSceneData() {
  const mapPath = findSceneBinary("map.bin");
  const shellPath = findSceneBinary("kat-0.bin");
  if (!mapPath || !shellPath) return null;

  const rooms = JSON.parse(
    readFileSync(path.resolve("public/selvi/rooms.json"), "utf8"),
  ) as RoomRecord[];
  const piecesJson = JSON.parse(
    readFileSync(path.resolve("src/app/sanal-tur/pieces.json"), "utf8"),
  ) as { items: PieceExclusionRecord[] };
  const pieces = piecesJson.items;
  const grid = readGzipAsset("map.bin");
  const shellMesh = decodeBinaryToMeshData(readGzipAsset("kat-0.bin"), 0, pieces);
  return { rooms, pieces, grid, shellMesh };
}

test("buildFurnitureMask marks only matching unit opaque pass-0 triangles", () => {
  const pieces: PieceExclusionRecord[] = [
    {
      id: "sofa-1",
      unit: 10,
      label: "Koltuk",
      center: [5, 5, 0.5],
      size: [2, 1, 0.8],
      ranges: [
        [0, 10, 4],
        [1, 0, 5],
      ],
    },
    {
      id: "table-2",
      unit: 11,
      label: "Masa",
      center: [5, 5, 0.5],
      size: [1, 1, 0.8],
      ranges: [[0, 2, 3]],
    },
  ];
  const mask = buildFurnitureMask(20, 10, pieces);
  assert.equal(mask[2], 0);
  assert.equal(mask[9], 0);
  assert.equal(mask[10], 1);
  assert.equal(mask[13], 1);
  assert.equal(mask[14], 0);
});

test("evaluateMetrajScope applies anti-overlap, waste math, options, and formatters cleanly", () => {
  const raw: UnitRawMetraj = {
    unit: 10,
    unitLabel: "Daire 10",
    rooms: [
      {
        roomId: 1,
        unit: 10,
        label: "Salon",
        planAreaM2: 30,
        isBalcony: false,
        isWetRoom: false,
        parquetM2: 30,
        ceramicFloorM2: 0,
        ceramicWallM2: 0,
        clipInCeilingM2: 0,
        clipInHeightM: null,
        wallPlasterM2: 60,
        beamSidesM2: 5,
        kitchenCabinetWallM2: 0,
        parquetSkirtingM: 20,
        ceramicSkirtingM: 0,
      },
      {
        roomId: 2,
        unit: 10,
        label: "Mutfak",
        planAreaM2: 18,
        isBalcony: false,
        isWetRoom: false,
        parquetM2: 0,
        ceramicFloorM2: 18,
        ceramicWallM2: 0,
        clipInCeilingM2: 0,
        clipInHeightM: null,
        wallPlasterM2: 40,
        beamSidesM2: 3,
        kitchenCabinetWallM2: 6,
        parquetSkirtingM: 0,
        ceramicSkirtingM: 12,
      },
      {
        roomId: 3,
        unit: 10,
        label: "Banyo",
        planAreaM2: 6,
        isBalcony: false,
        isWetRoom: true,
        parquetM2: 0,
        ceramicFloorM2: 6,
        ceramicWallM2: 24,
        clipInCeilingM2: 6,
        clipInHeightM: 2.48,
        wallPlasterM2: 24,
        beamSidesM2: 0,
        kitchenCabinetWallM2: 0,
        parquetSkirtingM: 0,
        ceramicSkirtingM: 0,
      },
      {
        roomId: 4,
        unit: 10,
        label: "Balkon",
        planAreaM2: 12,
        isBalcony: true,
        isWetRoom: false,
        parquetM2: 0,
        ceramicFloorM2: 12,
        ceramicWallM2: 0,
        clipInCeilingM2: 0,
        clipInHeightM: null,
        wallPlasterM2: 22,
        beamSidesM2: 0,
        kitchenCabinetWallM2: 0,
        parquetSkirtingM: 0,
        ceramicSkirtingM: 10,
      },
    ],
  };

  // Default options: beams ON, kitchen cabinet deduction ON, balcony paint OFF
  const def = evaluateMetrajScope(raw, null, DEFAULT_METRAJ_OPTIONS);
  assert.equal(def.totals.parquetM2, 30);
  assert.equal(def.totals.ceramicFloorM2, 36); // Mutfak 18 + Banyo 6 + Balkon 12
  assert.equal(def.totals.ceramicWallM2, 24);
  assert.equal(def.totals.clipInCeilingM2, 6);
  assert.equal(def.totals.wallGypsumM2, 100); // Salon 60 + Mutfak 40 (Banyo 0, Balkon 0)
  assert.equal(def.totals.wallPaintM2, 94); // 100 - 6 kitchen cabinet deduction
  assert.equal(def.totals.ceilingFlatM2, 48); // Salon 30 + Mutfak 18 (Banyo clip-in excluded, Balkon excluded)
  assert.equal(def.totals.beamSidesM2, 8); // Salon 5 + Mutfak 3
  assert.equal(def.totals.ceilingPaintM2, 56);
  assert.equal(def.totals.totalGypsumM2, 156); // 100 + 56

  // Check waste order quantities
  const parquetItem = def.items.find((i) => i.id === "parquet")!;
  assert.equal(parquetItem.orderAmount, 32.4); // 30 * 1.08
  const skirtItem = def.items.find((i) => i.id === "parquet-skirting")!;
  assert.equal(skirtItem.orderAmount, 21.4); // 20 * 1.07
  const cerItem = def.items.find((i) => i.id === "ceramic-floor")!;
  assert.equal(cerItem.orderAmount, 39.6); // 36 * 1.10

  // Toggle options: beams OFF, kitchen deduction OFF, balcony paint ON
  const toggled = evaluateMetrajScope(raw, null, {
    includeBeams: false,
    deductKitchenCabinetWall: false,
    includeBalconyPaint: true,
  });
  assert.equal(toggled.totals.beamSidesM2, 0);
  assert.equal(toggled.totals.wallPaintM2, 122); // 60 + 40 + 22
  assert.equal(toggled.totals.ceilingPaintM2, 60); // 30 + 18 + 12 (no beams)

  // Single-room scope: Banyo has zero paint/gypsum
  const banyoOnly = evaluateMetrajScope(raw, 3, DEFAULT_METRAJ_OPTIONS);
  assert.equal(banyoOnly.totals.wallPaintM2, 0);
  assert.equal(banyoOnly.totals.ceilingPaintM2, 0);
  assert.equal(banyoOnly.totals.totalGypsumM2, 0);
  assert.equal(banyoOnly.totals.ceramicWallM2, 24);
  assert.equal(banyoOnly.totals.clipInCeilingM2, 6);

  // Formatters
  const text = formatMetrajPlainText(def);
  assert.match(text, /Mustafa Selvi — Daire 10/);
  assert.match(text, /İç Duvar Boyası: 94,0 m²/);
  assert.match(text, /Oda Bazlı Özet:/);

  const csv = formatMetrajCsv(def);
  assert.ok(csv.startsWith("\uFEFF"), "CSV must start with UTF-8 BOM for Excel");
  assert.match(csv, /"Kalem";"Net Miktar";"Birim";"Sipariş \/ Açıklama"/);
  assert.match(csv, /"Salon";"30,0";"30,0"/);
});

test("computeUnitRawMetraj ignores floor undersides and excluded furniture triangles on synthetic mesh", () => {
  // 1 room (id=1) occupying x=[2,4], y=[2,4] (2x2 = 4 m²)
  const grid = new Uint8Array(1190 * 590);
  for (let gy = 50; gy < 100; gy++) {
    for (let gx = 50; gx < 100; gx++) {
      grid[gy * 1190 + gx] = 1;
    }
  }
  const rooms: RoomRecord[] = [
    { id: 1, unit: 10, label: "Salon", x: 3, y: 3, yaw: 0, area: 4 },
  ];
  const emptyShell: ArchitecturalMeshData = {
    positions: new Float32Array(0),
    normals: new Float32Array(0),
    kinds: new Uint8Array(0),
    indices: new Uint32Array(0),
  };

  // 3 quads (6 tris):
  // 0-1: parquet top face at z=0.01 (nz=+1) => 4 m² (COUNT)
  // 2-3: parquet underside at z=0.0 (nz=-1) => 4 m² (MUST SKIP)
  // 4-5: furniture quad at z=0.02 (nz=+1) marked in excludedTriangles => 4 m² (MUST SKIP)
  const positions = new Float32Array([
    // top face
    2, 2, 0.01, 4, 2, 0.01, 4, 4, 0.01, 2, 4, 0.01,
    // bottom face
    2, 2, 0.0, 2, 4, 0.0, 4, 4, 0.0, 4, 2, 0.0,
    // furniture face
    2, 2, 0.02, 4, 2, 0.02, 4, 4, 0.02, 2, 4, 0.02,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
  ]);
  const kinds = new Uint8Array(12).fill(2);
  const indices = new Uint32Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
  ]);
  const excludedTriangles = new Uint8Array([0, 0, 0, 0, 1, 1]);

  const raw = computeUnitRawMetraj({
    unit: 10,
    rooms,
    grid,
    shellMesh: emptyShell,
    unitMesh: { positions, normals, kinds, indices, excludedTriangles },
    pieces: [],
  });
  assert.equal(raw.rooms.length, 1);
  assert.ok(
    Math.abs(raw.rooms[0].parquetM2 - 4.0) < 0.05,
    `Expected ~4.0 m² parquet, got ${raw.rooms[0].parquetM2}`,
  );
});

test("Real Mustafa Selvi 3D binaries: all 6 apartments + Kat holü pass symmetry, integrity, and anti-overlap checks", (t) => {
  const scene = loadRealSceneData();
  if (!scene) {
    t.skip("Local Selvi .bin assets not present in public/selvi or tmp cache");
    return;
  }

  const { rooms, pieces, grid, shellMesh } = scene;
  const results = new Map<number, ReturnType<typeof evaluateMetrajScope>>();

  for (const unit of [10, 11, 12, 13, 14, 15, 0]) {
    const unitMesh =
      unit !== 0 ? decodeBinaryToMeshData(readGzipAsset(`kat-${unit}.bin`), unit, pieces) : null;
    const raw = computeUnitRawMetraj({ unit, rooms, grid, shellMesh, unitMesh, pieces });
    const summary = evaluateMetrajScope(raw, null, DEFAULT_METRAJ_OPTIONS);
    results.set(unit, summary);

    if (unit > 0) {
      // 1. Floor integrity: parquet + ceramic floor closely matches planAreaM2
      const totalFloor = summary.totals.parquetM2 + summary.totals.ceramicFloorM2;
      const floorDiffPct = Math.abs(totalFloor - summary.planAreaM2) / summary.planAreaM2;
      assert.ok(
        floorDiffPct < 0.025,
        `Daire ${unit}: floor total (${totalFloor} m²) deviated >2.5% from plan area (${summary.planAreaM2} m²)`,
      );

      // 2. Wet rooms have zero paint, zero gypsum, zero parquet, positive ceramic wall & clip-in
      for (const r of summary.rooms) {
        if (["Banyo", "Ebeveyn duşu", "Lavabo", "WC"].includes(r.label)) {
          assert.equal(r.parquetM2, 0, `Daire ${unit} ${r.label} must not have parquet`);
          assert.equal(r.wallPaintM2, 0, `Daire ${unit} ${r.label} is fully tiled so wall paint must be 0`);
          assert.equal(r.ceilingPaintM2, 0, `Daire ${unit} ${r.label} has clip-in so ceiling paint must be 0`);
          assert.equal(r.totalGypsumM2, 0, `Daire ${unit} ${r.label} must have 0 gypsum`);
          assert.ok(r.clipInCeilingM2 > 1, `Daire ${unit} ${r.label} must detect clip-in ceiling`);
          assert.ok(r.ceramicWallM2 > 6, `Daire ${unit} ${r.label} must detect wall ceramic`);
        }
        if (r.isBalcony) {
          assert.equal(r.wallPaintM2, 0, `Daire ${unit} Balkon excluded from interior wall paint by default`);
          assert.equal(r.ceilingPaintM2, 0, `Daire ${unit} Balkon excluded from interior ceiling paint by default`);
          assert.ok(r.ceramicFloorM2 > 5, `Daire ${unit} Balkon must have ceramic floor`);
        }
      }

      // 3. Kitchen cabinet wall deduction reduces wallPaintM2 while preserving wallGypsumM2
      const noKitchenDeduct = evaluateMetrajScope(raw, null, {
        ...DEFAULT_METRAJ_OPTIONS,
        deductKitchenCabinetWall: false,
      });
      assert.ok(
        summary.totals.kitchenDeductedM2 > 2.5,
        `Daire ${unit}: expected kitchen cabinet wall deduction > 2.5 m², got ${summary.totals.kitchenDeductedM2}`,
      );
      assert.equal(summary.totals.wallGypsumM2, noKitchenDeduct.totals.wallGypsumM2);
      assert.ok(summary.totals.wallPaintM2 < noKitchenDeduct.totals.wallPaintM2 - 2);

      // 4. Beam toggle drops ceiling paint & gypsum cleanly
      const noBeams = evaluateMetrajScope(raw, null, {
        ...DEFAULT_METRAJ_OPTIONS,
        includeBeams: false,
      });
      assert.ok(summary.totals.beamSidesM2 > 20, `Daire ${unit}: expected >20 m² exposed beam sides`);
      assert.equal(noBeams.totals.beamSidesM2, 0);
      assert.ok(
        Math.abs(
          summary.totals.ceilingPaintM2 - noBeams.totals.ceilingPaintM2 - summary.totals.beamSidesM2,
        ) <= 0.2,
      );

      // 5. Balcony paint toggle adds balcony wall & ceiling paint
      const withBalcony = evaluateMetrajScope(raw, null, {
        ...DEFAULT_METRAJ_OPTIONS,
        includeBalconyPaint: true,
      });
      assert.ok(withBalcony.totals.wallPaintM2 > summary.totals.wallPaintM2 + 5);
      assert.ok(withBalcony.totals.ceilingPaintM2 > summary.totals.ceilingPaintM2 + 5);
    } else {
      // Kat holü (unit 0)
      assert.equal(summary.rooms.length, 1);
      assert.ok(summary.totals.ceramicFloorM2 > 20, "Kat holü should have >20 m² ceramic floor");
      assert.ok(summary.totals.wallPaintM2 > 30, "Kat holü should have >30 m² paintable walls");
    }
  }

  // 6. Strict mirror symmetry across identical architectural apartment types
  const checkSymmetry = (
    group: number[],
    label: string,
    keys: Array<keyof ReturnType<typeof evaluateMetrajScope>["totals"]>,
    maxSpreadPct = 0.025,
  ) => {
    for (const key of keys) {
      const vals = group.map((u) => results.get(u)!.totals[key]);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const spreadPct = max > 0 ? (max - min) / max : 0;
      assert.ok(
        spreadPct <= maxSpreadPct,
        `Mirror symmetry failed for ${label} metric "${key}": ${vals.join(", ")} (spread ${(spreadPct * 100).toFixed(1)}%)`,
      );
    }
  };

  const areaMetrics: Array<keyof ReturnType<typeof evaluateMetrajScope>["totals"]> = [
    "parquetM2",
    "ceramicFloorM2",
    "ceramicWallM2",
    "wallPaintM2",
    "ceilingPaintM2",
    "totalGypsumM2",
    "clipInCeilingM2",
  ];
  checkSymmetry([10, 11, 13, 14], "148m² corner flats (D10/D11/D13/D14)", areaMetrics, 0.02);
  checkSymmetry([10, 11, 13, 14], "148m² corner flats ceramic skirting", ["ceramicSkirtingM"], 0.03);
  checkSymmetry([10, 11, 13, 14], "148m² corner flats parquet skirting", ["parquetSkirtingM"], 0.04);
  checkSymmetry([12, 15], "135m² middle flats (D12/D15)", areaMetrics, 0.02);
  checkSymmetry([12, 15], "135m² middle flats ceramic skirting", ["ceramicSkirtingM"], 0.03);
  // kat-15.bin physically includes ~5.4 m more modeled k=0 skirting than kat-12.bin
  assert.ok(results.get(12)!.totals.parquetSkirtingM >= 55 && results.get(12)!.totals.parquetSkirtingM <= 70);
  assert.ok(results.get(15)!.totals.parquetSkirtingM >= 55 && results.get(15)!.totals.parquetSkirtingM <= 70);
});
