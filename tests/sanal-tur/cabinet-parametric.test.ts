import test from "node:test";
import assert from "node:assert/strict";
import {
  TURKISH_CATALOG,
  getPreset,
} from "../../src/lib/sanal-tur/cabinet-catalog";
import {
  computeCabinetPlan,
  createEmptyCabinetStore,
  evaluateFitCheck,
  parseCabinetStore,
  serializeCabinetStore,
  type PlacedCabinet,
} from "../../src/lib/sanal-tur/cabinet-parametric";

test("Turkish market catalog has all 23 real-world models with valid ranges", () => {
  assert.equal(TURKISH_CATALOG.length, 23);
  const categories = new Set(TURKISH_CATALOG.map((p) => p.category));
  assert.deepEqual([...categories].sort(), ["appliance", "cabinet", "fridge"]);

  for (const preset of TURKISH_CATALOG) {
    assert.ok(preset.widthCm >= preset.widthRange.min && preset.widthCm <= preset.widthRange.max, `${preset.id} width in range`);
    assert.ok(preset.depthCm >= preset.depthRange.min && preset.depthCm <= preset.depthRange.max, `${preset.id} depth in range`);
    assert.ok(preset.heightCm >= preset.heightRange.min && preset.heightCm <= preset.heightRange.max, `${preset.id} height in range`);

    const plan = computeCabinetPlan({
      presetId: preset.id,
      widthCm: preset.widthCm,
      depthCm: preset.depthCm,
      heightCm: preset.heightCm,
      doorStyle: preset.defaultDoorStyle,
    });
    assert.ok(plan.parts.length >= 2, `${preset.id} should produce 3D geometry parts`);
    assert.ok(plan.summary.label.length > 0, `${preset.id} should produce a Turkish summary label`);
    for (const part of plan.parts) {
      assert.ok(part.w > 0 && part.d > 0 && part.h > 0, `${preset.id} part dimensions must be positive`);
    }
  }

  // Spot-check real Turkish market fridge sizes (70 / 75 / 83.2 / 86 / 91 cm)
  assert.equal(getPreset("buzdolabi-arcelik-70").widthCm, 70);
  assert.equal(getPreset("buzdolabi-bosch-75").widthCm, 75);
  assert.equal(getPreset("buzdolabi-arcelik-83").widthCm, 83.2);
  assert.equal(getPreset("buzdolabi-bosch-86").widthCm, 86);
  assert.equal(getPreset("buzdolabi-gardirop-91").widthCm, 91);
});

test("Gardırop dynamically scales bays, doors, shelves, drawers, yüklük, and sliding swing", () => {
  const small = computeCabinetPlan({ presetId: "gardirop", widthCm: 90, depthCm: 60, heightCm: 205, doorStyle: "hinged" });
  const medium = computeCabinetPlan({ presetId: "gardirop", widthCm: 180, depthCm: 60, heightCm: 240, doorStyle: "hinged" });
  const large = computeCabinetPlan({ presetId: "gardirop", widthCm: 320, depthCm: 60, heightCm: 260, doorStyle: "hinged" });
  const sliding = computeCabinetPlan({ presetId: "gardirop", widthCm: 240, depthCm: 65, heightCm: 240, doorStyle: "sliding" });

  assert.equal(small.summary.hasYukluk, false);
  assert.equal(medium.summary.hasYukluk, true);
  assert.equal(large.summary.hasYukluk, true);

  assert.ok(medium.summary.bayCount > small.summary.bayCount);
  assert.ok(large.summary.bayCount > medium.summary.bayCount);
  assert.ok(large.summary.doorCount > medium.summary.doorCount);
  assert.ok(large.summary.shelfCount > small.summary.shelfCount);
  assert.ok(medium.effectiveDoorSwingCm > 35);
  assert.equal(sliding.effectiveDoorSwingCm, 0);
});

test("Vestiyer adapts bench, coat rod vs slim wall hooks, and üst yüklük realistically", () => {
  const narrow = computeCabinetPlan({ presetId: "vestiyer", widthCm: 80, depthCm: 56, heightCm: 210 });
  const standard = computeCabinetPlan({ presetId: "vestiyer", widthCm: 180, depthCm: 56, heightCm: 240 });
  const slim = computeCabinetPlan({ presetId: "vestiyer", widthCm: 180, depthCm: 38, heightCm: 240 });
  const wide = computeCabinetPlan({ presetId: "vestiyer", widthCm: 280, depthCm: 58, heightCm: 250 });

  assert.equal(narrow.summary.hasBench, false);
  assert.equal(narrow.summary.hasYukluk, false);
  assert.equal(standard.summary.hasBench, true);
  assert.equal(standard.summary.hasYukluk, true);
  assert.equal(standard.summary.hasCoatRod, true);
  assert.equal(slim.summary.hasCoatRod, false);
  assert.ok(wide.summary.bayCount > standard.summary.bayCount);
  assert.ok(wide.summary.shelfCount > standard.summary.shelfCount);
});

test("Mutfak alt/üst/boy, kiler-çamaşır, and TV ünitesi scale sections realistically", () => {
  const mAlt1 = computeCabinetPlan({ presetId: "mutfak-alt", widthCm: 60, depthCm: 60, heightCm: 90 });
  const mAlt3 = computeCabinetPlan({ presetId: "mutfak-alt", widthCm: 240, depthCm: 60, heightCm: 90 });
  assert.ok(mAlt3.summary.bayCount > mAlt1.summary.bayCount);
  assert.ok(mAlt3.summary.drawerCount > mAlt1.summary.drawerCount);

  const mUst1 = computeCabinetPlan({ presetId: "mutfak-ust", widthCm: 60, depthCm: 34, heightCm: 72 });
  const mUst3 = computeCabinetPlan({ presetId: "mutfak-ust", widthCm: 240, depthCm: 34, heightCm: 90 });
  assert.ok(mUst3.summary.bayCount > mUst1.summary.bayCount);
  assert.ok(mUst3.summary.shelfCount > mUst1.summary.shelfCount);

  const mBoy1 = computeCabinetPlan({ presetId: "mutfak-boy", widthCm: 60, depthCm: 60, heightCm: 225 });
  const mBoy2 = computeCabinetPlan({ presetId: "mutfak-boy", widthCm: 120, depthCm: 60, heightCm: 245 });
  assert.equal(mBoy1.summary.hasApplianceNiche, true);
  assert.ok(mBoy2.summary.bayCount > mBoy1.summary.bayCount);
  assert.ok(mBoy2.summary.shelfCount > mBoy1.summary.shelfCount);

  const kiler1 = computeCabinetPlan({ presetId: "kiler-camasir", widthCm: 70, depthCm: 66, heightCm: 235 });
  const kiler2 = computeCabinetPlan({ presetId: "kiler-camasir", widthCm: 140, depthCm: 66, heightCm: 235 });
  assert.equal(kiler1.summary.hasApplianceNiche, true);
  assert.ok(kiler2.summary.bayCount > kiler1.summary.bayCount);

  const tvSmall = computeCabinetPlan({ presetId: "tv-unitesi", widthCm: 110, depthCm: 42, heightCm: 180 });
  const tvLarge = computeCabinetPlan({ presetId: "tv-unitesi", widthCm: 260, depthCm: 42, heightCm: 215 });
  assert.ok(tvLarge.parts.length > tvSmall.parts.length);
  assert.ok(tvLarge.summary.shelfCount > tvSmall.summary.shelfCount);
});

test("evaluateFitCheck detects ok, tight ventilation/door swing, and beam/wall collisions", () => {
  const fridge = {
    presetId: "buzdolabi-bosch-86",
    widthCm: 86,
    depthCm: 81,
    heightCm: 186,
    doorStyle: "hinged" as const,
  };

  const ok = evaluateFitCheck(fridge, { leftCm: 30, rightCm: 25, topCm: 40, frontCm: 120 });
  assert.equal(ok.status, "ok");

  const tightVent = evaluateFitCheck(fridge, { leftCm: 1, rightCm: 25, topCm: 40, frontCm: 120 });
  assert.equal(tightVent.status, "tight");

  const tightDoor = evaluateFitCheck(fridge, { leftCm: 20, rightCm: 20, topCm: 40, frontCm: 50 });
  assert.equal(tightDoor.status, "tight");

  const beamHit = evaluateFitCheck(
    { presetId: "gardirop", widthCm: 240, depthCm: 60, heightCm: 270, doorStyle: "hinged" },
    { leftCm: 20, rightCm: 20, topCm: -8, frontCm: 110, beamAbove: true },
  );
  assert.equal(beamHit.status, "collision");
  assert.match(beamHit.headline, /Kirişe 8 cm çarpıyor/);

  const wallHit = evaluateFitCheck(fridge, { leftCm: -12, rightCm: 20, topCm: 40, frontCm: 120 });
  assert.equal(wallHit.status, "collision");
  assert.match(wallHit.headline, /Sol tarafa 12 cm sığmıyor/);

  const furnitureHit = evaluateFitCheck(fridge, {
    leftCm: 40,
    rightCm: 40,
    topCm: 40,
    frontCm: 80,
    furnitureOverlap: true,
    blockingFurniture: "Koltuk",
  });
  assert.equal(furnitureHit.status, "collision");
  assert.match(furnitureHit.headline, /Koltuk ile çakışıyor/);

  const frontBlocked = evaluateFitCheck(fridge, { leftCm: 40, rightCm: 40, topCm: 40, frontCm: -10 });
  assert.equal(frontBlocked.status, "collision");
  assert.match(frontBlocked.headline, /Önünde engel var/);

  // Parametric edge cases: narrow sliding vestiyer skips bench, short mutfak-boy skips microwave text
  const narrowSlidingVestiyer = computeCabinetPlan({
    presetId: "vestiyer",
    widthCm: 140,
    depthCm: 56,
    heightCm: 240,
    doorStyle: "sliding",
  });
  assert.equal(narrowSlidingVestiyer.summary.hasBench, false);
  assert.equal(narrowSlidingVestiyer.summary.doorCount, 2);

  const shortMutfakBoy = computeCabinetPlan({
    presetId: "mutfak-boy",
    widthCm: 60,
    depthCm: 60,
    heightCm: 205,
  });
  assert.doesNotMatch(shortMutfakBoy.summary.label, /Mikrodalga/);
  assert.match(shortMutfakBoy.summary.label, /Ankastre fırın boy dolabı/);
});

test("CabinetStore serialization round-trip and malformed input safety", () => {
  const item: PlacedCabinet = {
    id: "cab-test-1",
    presetId: "gardirop",
    label: "Gardırop",
    unit: 10,
    roomId: 1,
    roomLabel: "Salon",
    anchor: [4.2, 3.1, 0],
    normal: [0, -1],
    floorZ: 0,
    widthCm: 240,
    depthCm: 60,
    heightCm: 240,
    elevationCm: 0,
    finish: "natural-oak",
    doorStyle: "hinged",
    createdAt: "2026-12-21T00:00:00.000Z",
  };
  const store = { schema: "selvi-cabinets-v1" as const, items: [item] };
  const parsed = parseCabinetStore(serializeCabinetStore(store));
  assert.deepEqual(parsed, store);
  assert.deepEqual(parseCabinetStore("{bad json"), createEmptyCabinetStore());
  assert.deepEqual(parseCabinetStore(null), createEmptyCabinetStore());
});
