import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TURKISH_CATALOG } from "../../src/lib/sanal-tur/cabinet-catalog";
import type { PlacedCabinet } from "../../src/lib/sanal-tur/cabinet-parametric";
import { buildCabinetPreview } from "../../src/lib/sanal-tur/cabinet-preview";
import {
  computeCabinetBasis,
  computeSmartWallClamp,
  getCabinetWorldObb,
  pickCabinetByRayObb,
  rotateNormalQuarterTurns,
} from "../../src/lib/sanal-tur/cabinet-interaction";
import { getMobileBottomMode } from "../../src/lib/sanal-tur/fps-workspace";

function makePlacedCabinet(overrides: Partial<PlacedCabinet> = {}): PlacedCabinet {
  return {
    id: "cab-test-1",
    unit: 10,
    roomId: 1,
    roomLabel: "Salon",
    presetId: "gardolap-standart",
    label: "Gardolap",
    anchor: [0, 0, 0],
    normal: [0, 1],
    floorZ: 0,
    widthCm: 160,
    depthCm: 60,
    heightCm: 220,
    elevationCm: 0,
    finish: "matte-white",
    doorStyle: "hinged",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Cabinet isometric visual preview renderer", () => {
  it("generates valid non-empty isometric SVG polygons and ground shadow for all 23 catalog models", () => {
    assert.equal(TURKISH_CATALOG.length, 23);
    for (const preset of TURKISH_CATALOG) {
      const render = buildCabinetPreview({ presetId: preset.id });
      assert.equal(render.viewBox, "0 0 148 104");
      assert.ok(
        render.polygons.length >= 6,
        `expected >= 6 polygons for ${preset.id}, got ${render.polygons.length}`,
      );
      assert.ok(render.shadow !== null, `expected shadow ellipse for ${preset.id}`);
      for (const poly of render.polygons) {
        const pairs = poly.points.trim().split(/\s+/);
        assert.equal(pairs.length, 4, `polygon in ${preset.id} should be a quad`);
        for (const pair of pairs) {
          const [xStr, yStr] = pair.split(",");
          assert.ok(Number.isFinite(Number(xStr)), `invalid X coord in ${preset.id}`);
          assert.ok(Number.isFinite(Number(yStr)), `invalid Y coord in ${preset.id}`);
        }
      }
    }
  });

  it("reflects finish color changes and hinged vs sliding door style updates", () => {
    const white = buildCabinetPreview({
      presetId: "gardolap-standart",
      finish: "matte-white",
      doorStyle: "hinged",
    });
    const walnut = buildCabinetPreview({
      presetId: "gardolap-standart",
      finish: "walnut",
      doorStyle: "hinged",
    });
    const sliding = buildCabinetPreview({
      presetId: "gardolap-standart",
      finish: "matte-white",
      doorStyle: "sliding",
    });

    assert.notDeepEqual(
      white.polygons.map((p) => p.fill),
      walnut.polygons.map((p) => p.fill),
      "different finishes should produce different polygon fill palettes",
    );
    assert.notDeepEqual(
      white.polygons.map((p) => p.points),
      sliding.polygons.map((p) => p.points),
      "sliding doors should differ geometrically from hinged doors",
    );
  });
});

describe("Cabinet ray-OBB picking, quarter-turn rotation, and smart wall clamping", () => {
  it("rotates wall normals by exact orthogonal quarter turns", () => {
    const cw1 = rotateNormalQuarterTurns([0, 1], 1);
    assert.ok(Math.abs(cw1[0] - 1) < 1e-6 && Math.abs(cw1[1] - 0) < 1e-6);

    const ccw1 = rotateNormalQuarterTurns([0, 1], -1);
    assert.ok(Math.abs(ccw1[0] + 1) < 1e-6 && Math.abs(ccw1[1] - 0) < 1e-6);

    const flip = rotateNormalQuarterTurns([0, 1], 2);
    assert.ok(Math.abs(flip[0] - 0) < 1e-6 && Math.abs(flip[1] + 1) < 1e-6);

    const full = rotateNormalQuarterTurns([0, 1], 4);
    assert.ok(Math.abs(full[0] - 0) < 1e-6 && Math.abs(full[1] - 1) < 1e-6);
  });

  it("picks the closest visible cabinet via ray-OBB and respects wall occlusion and distance", () => {
    const nearCab = makePlacedCabinet({
      id: "cab-near",
      anchor: [0, 0, 0],
      normal: [0, 1],
      widthCm: 140,
      depthCm: 60,
      heightCm: 200,
    });
    const farCab = makePlacedCabinet({
      id: "cab-far",
      anchor: [0, -2.5, 0],
      normal: [0, 1],
      widthCm: 140,
      depthCm: 60,
      heightCm: 200,
    });

    // Camera stands at y = 3.0m looking toward -Y at height 1.1m
    const hit = pickCabinetByRayObb([0, 3.0, 1.1], [0, -1, 0], [farCab, nearCab], 9.0);
    assert.ok(hit !== null);
    assert.equal(hit.cabinet.id, "cab-near");
    assert.ok(hit.distance > 2.2 && hit.distance < 2.6);

    // Occluded by closer wall at 1.5m -> should not pick cabinet behind wall
    const occluded = pickCabinetByRayObb([0, 3.0, 1.1], [0, -1, 0], [nearCab], 9.0, 1.5);
    assert.equal(occluded, null);

    // Ray pointing away -> miss
    const away = pickCabinetByRayObb([0, 3.0, 1.1], [0, 1, 0], [nearCab], 9.0);
    assert.equal(away, null);

    // OBB center should project half-depth into the room (+Y)
    const obb = getCabinetWorldObb(nearCab);
    assert.ok(Math.abs(obb.center[1] - 0.3) < 1e-6);
    assert.ok(Math.abs(obb.center[2] - 1.0) < 1e-6);
  });

  it("smart-clamps cabinets out of wall corners without clipping into perpendicular walls", () => {
    // Wall normal [0, 1] => viewerLeft = [1, 0], viewerRight = [-1, 0]
    const basis = computeCabinetBasis([0, 1]);
    assert.deepEqual(basis.viewerLeft, [1, 0]);

    // 180cm wide cabinet (halfW = 0.90m). Left wall is only 0.25m away, right wall is 2.20m away.
    const clampLeft = computeSmartWallClamp([0, 0, 0], [0, 1], 180, 0.25, 2.2, 0);
    assert.equal(clampLeft.clampedSide, "left");
    assert.ok(clampLeft.shiftedCm >= 65 && clampLeft.shiftedCm <= 68);
    // Should move toward viewerRight (-X)
    assert.ok(clampLeft.anchor[0] < -0.6);

    // Mirror case: right wall is only 0.20m away, left wall is 2.00m away -> push toward viewerLeft (+X)
    const clampRight = computeSmartWallClamp([0, 0, 0], [0, 1], 180, 2.0, 0.2, 0);
    assert.equal(clampRight.clampedSide, "right");
    assert.ok(clampRight.anchor[0] > 0.65);

    // Wall segment narrower than cabinet (left 0.40m, right 0.80m -> total 1.20m < 1.80m): center cleanly!
    const centered = computeSmartWallClamp([0, 0, 0], [0, 1], 180, 0.4, 0.8, 0);
    assert.equal(centered.clampedSide, "centered");
    assert.ok(Math.abs(centered.anchor[0] - -0.2) < 1e-4);

    // Plenty of room on both sides -> zero shift
    const ok = computeSmartWallClamp([0, 0, 0], [0, 1], 120, 1.5, 1.5, 0);
    assert.equal(ok.clampedSide, "none");
    assert.equal(ok.shiftedCm, 0);
  });

  it("hides the mobile bottom touch dock while cabinet slot is active to prevent double-stacking", () => {
    assert.equal(
      getMobileBottomMode({
        overlayOpen: false,
        libraryOpen: false,
        slot: "cabinet",
        carrying: false,
        hasInspectedPiece: false,
      }),
      "none",
    );
  });
});
