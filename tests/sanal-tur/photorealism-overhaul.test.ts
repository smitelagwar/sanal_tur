import test from "node:test";
import assert from "node:assert/strict";

import {
  formatRenderQualityBadge,
  isSoftwareWebGLRenderer,
  nextRenderQualitySetting,
  resolveRenderQualityProfile,
  type QualityHardwareProbe,
} from "../../src/lib/sanal-tur/render-quality";
import { DEFAULT_SAHNE_SETTINGS, parseSettings } from "../../src/lib/sanal-tur/settings";
import { buildArchvizFragmentShader } from "../../src/lib/sanal-tur/archviz-realism";
import {
  buildArchvizCompositeFragmentShader,
  buildDepthGtaoFragmentShader,
  computePostTargetDimensions,
} from "../../src/lib/sanal-tur/archviz-post";
import { classifyHeroFurnitureLabel } from "../../src/lib/sanal-tur/hero-furniture-geometry";
import {
  buildBathroomVanityBundle,
  buildDishwasherBundle,
  buildDiningTableBundle,
  buildFridgeBundle,
  buildKitchenCounterOverlayBundle,
  buildNightstandBundle,
  buildOledTvBundle,
  buildSculptedBedBundle,
  buildSculptedCurtainBundle,
  buildStudyDeskBundle,
  buildTallCabinetOverlayBundle,
  buildTvUnitBundle,
  buildVanityTableBundle,
  buildWardrobeBundle,
  classifyMajorFurnitureLabel,
  isOverlayMajorCategory,
  type MajorGeometryBundle,
} from "../../src/lib/sanal-tur/major-furniture-geometry";
import { items } from "../../src/app/sanal-tur/layout-data";

const SWIFTSHADER_HW: QualityHardwareProbe = {
  rendererString: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))",
  isWebGL2: true,
  hasHalfFloatColorBuffer: true,
  coarsePointer: false,
  hardwareConcurrency: 4,
  maxTextureSize: 8192,
};

const MOBILE_HW: QualityHardwareProbe = {
  rendererString: "Apple GPU",
  isWebGL2: true,
  hasHalfFloatColorBuffer: true,
  coarsePointer: true,
  hardwareConcurrency: 4,
  maxTextureSize: 4096,
};

const DESKTOP_HW: QualityHardwareProbe = {
  rendererString: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2)",
  isWebGL2: true,
  hasHalfFloatColorBuffer: true,
  coarsePointer: false,
  hardwareConcurrency: 6,
  maxTextureSize: 8192,
};

const ULTRA_DESKTOP_HW: QualityHardwareProbe = {
  rendererString: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4080)",
  isWebGL2: true,
  hasHalfFloatColorBuffer: true,
  coarsePointer: false,
  hardwareConcurrency: 12,
  maxTextureSize: 16384,
};

function assertValidBundle(
  bundle: MajorGeometryBundle,
  name: string,
  expectedTopZ?: number,
) {
  assert.ok(bundle.parts.length > 0, `${name}: should have at least 1 mesh part`);
  let minZ = Infinity;
  let maxZ = -Infinity;
  let totalTris = 0;

  for (const part of bundle.parts) {
    const m = part.mesh;
    assert.ok(m.positions.length > 0 && m.positions.length % 3 === 0, `${name}/${part.material}: valid positions`);
    assert.equal(m.normals.length, m.positions.length, `${name}/${part.material}: normals match positions`);
    assert.equal(m.uvs.length, (m.positions.length / 3) * 2, `${name}/${part.material}: uvs match vertex count`);
    assert.equal(m.ao.length, m.positions.length / 3, `${name}/${part.material}: ao matches vertex count`);
    assert.ok(m.indices.length > 0 && m.indices.length % 3 === 0, `${name}/${part.material}: valid indices`);

    const vCount = m.positions.length / 3;
    for (let i = 0; i < m.positions.length; i++) {
      assert.ok(Number.isFinite(m.positions[i]), `${name}/${part.material}: finite position`);
      assert.ok(Number.isFinite(m.normals[i]), `${name}/${part.material}: finite normal`);
    }
    for (let i = 0; i < vCount; i++) {
      const z = m.positions[i * 3 + 2];
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      assert.ok(Number.isFinite(m.ao[i]) && m.ao[i] >= 0.2 && m.ao[i] <= 1.01, `${name}/${part.material}: valid ao`);
    }
    for (let i = 0; i < m.indices.length; i++) {
      assert.ok(m.indices[i] < vCount, `${name}/${part.material}: index in bounds`);
    }
    totalTris += m.indices.length / 3;
  }

  assert.ok(totalTris >= 24, `${name}: meaningful geometry (${totalTris} tris)`);
  assert.ok(minZ >= -0.01, `${name}: grounded cleanly (minZ=${minZ.toFixed(4)})`);
  if (expectedTopZ !== undefined) {
    assert.ok(
      Math.abs(maxZ - expectedTopZ) <= 0.005,
      `${name}: top Z (${maxZ.toFixed(4)}) must lock to expected mount top (${expectedTopZ.toFixed(4)})`,
    );
  }
}

test("render-quality: software WebGL detection and hardware tier classification", () => {
  assert.equal(isSoftwareWebGLRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))"), true);
  assert.equal(isSoftwareWebGLRenderer("Mesa/X.org llvmpipe (LLVM 15.0.7, 256 bits)"), true);
  assert.equal(isSoftwareWebGLRenderer("Microsoft Basic Render Driver"), true);
  assert.equal(isSoftwareWebGLRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max)"), false);
  assert.equal(isSoftwareWebGLRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 4080)"), false);

  // Auto on SwiftShader -> fast single-pass balanced (zero stall!)
  const swAuto = resolveRenderQualityProfile("auto", SWIFTSHADER_HW);
  assert.equal(swAuto.tier, "balanced");
  assert.equal(swAuto.enablePostProcessing, false);
  assert.equal(swAuto.useLinearHdr, false);

  // Explicit Ultra on SwiftShader -> honors user request with linear HDR + 12 dirs
  const swUltra = resolveRenderQualityProfile("ultra", SWIFTSHADER_HW);
  assert.equal(swUltra.tier, "ultra");
  assert.equal(swUltra.enablePostProcessing, true);
  assert.equal(swUltra.useLinearHdr, true);
  assert.equal(swUltra.aoScale, 0.75);
  assert.equal(swUltra.aoDirections, 12);

  // Auto on mobile -> lightweight balanced post
  const mobAuto = resolveRenderQualityProfile("auto", MOBILE_HW);
  assert.equal(mobAuto.tier, "balanced");
  assert.equal(mobAuto.enablePostProcessing, true);
  assert.equal(mobAuto.aoScale, 0.5);

  // Auto on standard desktop -> High linear HDR
  const deskAuto = resolveRenderQualityProfile("auto", DESKTOP_HW);
  assert.equal(deskAuto.tier, "high");
  assert.equal(deskAuto.useLinearHdr, true);
  assert.equal(deskAuto.aoScale, 0.75);

  // Auto on high-end desktop -> Ultra linear HDR
  const ultraAuto = resolveRenderQualityProfile("auto", ULTRA_DESKTOP_HW);
  assert.equal(ultraAuto.tier, "ultra");
  assert.equal(ultraAuto.useLinearHdr, true);
  assert.equal(ultraAuto.aoScale, 1.0);
  assert.equal(ultraAuto.pixelRatioCap, 2.0);

  assert.equal(nextRenderQualitySetting("auto"), "ultra");
  assert.equal(nextRenderQualitySetting("ultra"), "high");
  assert.equal(nextRenderQualitySetting("high"), "balanced");
  assert.equal(nextRenderQualitySetting("balanced"), "auto");
  assert.equal(formatRenderQualityBadge("auto", "ultra"), "Oto · Ultra");
  assert.equal(formatRenderQualityBadge("high", "high"), "Yüksek");
});

test("settings: parseSettings preserves renderQuality and remains backward compatible", () => {
  assert.equal(DEFAULT_SAHNE_SETTINGS.renderQuality, "auto");
  assert.equal(parseSettings(JSON.stringify({ initialLighting: "night" })).renderQuality, "auto");
  assert.equal(parseSettings(JSON.stringify({ renderQuality: "ultra" })).renderQuality, "ultra");
  assert.equal(parseSettings(JSON.stringify({ renderQuality: "invalid" })).renderQuality, "auto");
});

test("linear HDR shader & post pipeline: single tonemap, dynamic AO, mirror safety", () => {
  const frag = buildArchvizFragmentShader();
  assert.ok(frag.includes("uniform float uLinearOutput;"));
  assert.ok(frag.includes("uLinearOutput > 0.5 && reflecting < 0.5"), "planar mirror buffer must stay sRGB");

  const gtao = buildDepthGtaoFragmentShader();
  assert.ok(gtao.includes("uniform int uAoDirs;"));
  assert.ok(gtao.includes("uniform int uContactSteps;"));

  const comp = buildArchvizCompositeFragmentShader();
  assert.ok(comp.includes("uniform float uSaturation;"));
  assert.ok(comp.includes("uInputLinear > 0.5"));
  assert.ok(!comp.includes("max(base - 0.86"), "SDR branch must not double-compress highlights");

  const dimsUltra = computePostTargetDimensions(1440, 900, 1.0);
  assert.equal(dimsUltra.aoW, 1440);
  assert.equal(dimsUltra.aoH, 900);
  const dimsHigh = computePostTargetDimensions(1440, 900, 0.75);
  assert.equal(dimsHigh.aoW, 1080);
  assert.equal(dimsHigh.aoH, 675);
  const dimsHalf = computePostTargetDimensions(1440, 900, true);
  assert.equal(dimsHalf.aoW, 720);
  assert.equal(dimsHalf.aoH, 450);
});

test("major-furniture-geometry: all 14 builders generate valid, grounded, mount-locked geometry", () => {
  assertValidBundle(buildSculptedBedBundle({ width: 1.79, depth: 2.07, height: 1.16, isDouble: true }), "doubleBed");
  assertValidBundle(buildSculptedBedBundle({ width: 1.21, depth: 2.06, height: 1.03, isDouble: false }), "singleBed");
  assertValidBundle(buildSculptedCurtainBundle({ width: 1.86, depth: 0.11, height: 2.80 }), "curtain");
  assertValidBundle(buildDiningTableBundle({ width: 1.76, depth: 0.89, topHeight: 0.78 }), "diningTable", 0.78);
  assertValidBundle(buildStudyDeskBundle({ width: 1.25, depth: 0.60, topHeight: 0.75, totalHeight: 0.75 }), "studyDeskFlat", 0.75);
  assertValidBundle(buildStudyDeskBundle({ width: 1.25, depth: 0.60, topHeight: 0.75, totalHeight: 1.13 }), "studyDeskShelf");
  assertValidBundle(buildVanityTableBundle({ width: 1.20, depth: 0.44, totalHeight: 1.63 }), "vanityTable");
  assertValidBundle(buildFridgeBundle({ width: 0.72, depth: 0.74, height: 2.01 }), "fridge");
  assertValidBundle(buildDishwasherBundle({ width: 0.65, depth: 0.59, height: 0.84 }), "dishwasher");
  assertValidBundle(buildTvUnitBundle({ width: 2.45, depth: 0.43, topHeight: 0.525, totalHeight: 0.525 }), "tvUnitLow", 0.525);
  assertValidBundle(buildTvUnitBundle({ width: 2.45, depth: 0.43, topHeight: 0.525, totalHeight: 2.275 }), "tvUnitWall");
  assertValidBundle(buildOledTvBundle({ width: 1.45, depth: 0.08, height: 0.84 }), "oledTv");
  assertValidBundle(buildBathroomVanityBundle({ width: 0.74, depth: 0.45, topHeight: 0.89, isFloorStanding: true }), "vanityFloor", 0.89);
  assertValidBundle(buildBathroomVanityBundle({ width: 0.46, depth: 0.33, topHeight: 0.51, isFloorStanding: false }), "vanityFloat", 0.51);
  assertValidBundle(buildNightstandBundle({ width: 0.70, depth: 0.43, topHeight: 0.471, totalHeight: 0.471 }), "nightstandLow", 0.471);
  assertValidBundle(buildNightstandBundle({ width: 0.70, depth: 0.43, topHeight: 0.471, totalHeight: 0.90 }), "nightstandWing");
  assertValidBundle(buildWardrobeBundle({ width: 1.26, depth: 0.58, height: 2.31 }), "wardrobe");
  assertValidBundle(
    buildKitchenCounterOverlayBundle({
      legs: [
        { minX: -0.9, maxX: -0.28, minY: -1.7, maxY: 1.17 },
        { minX: -0.9, maxX: 1.1, minY: 1.15, maxY: 1.73 },
      ],
      topZ: 0.90,
      upperCabZ: 1.44,
    }),
    "kitchenCounterOverlay",
  );
  assertValidBundle(buildTallCabinetOverlayBundle({ width: 0.60, depth: 0.65, height: 2.01, isBoiler: false }), "ovenCabinetOverlay");
  assertValidBundle(buildTallCabinetOverlayBundle({ width: 0.58, depth: 0.62, height: 2.49, isBoiler: true }), "boilerCabinetOverlay");
});

test("Selvi catalog coverage: major furniture has zero overlap with hero furniture and covers ~160+ large pieces", () => {
  let majorCount = 0;
  let overlayCount = 0;
  for (const it of items) {
    const heroCat = classifyHeroFurnitureLabel(it.label);
    const majorCat = classifyMajorFurnitureLabel(it.label);
    assert.ok(
      !(heroCat && majorCat),
      `Piece ${it.id} (${it.label}) must not belong to both hero (${heroCat}) and major (${majorCat})`,
    );
    if (majorCat) {
      majorCount++;
      if (isOverlayMajorCategory(majorCat)) overlayCount++;
    }
  }
  assert.ok(majorCount >= 140, `Expected >= 140 major pieces across D10-D15, got ${majorCount}`);
  assert.equal(overlayCount, 18, "Exactly 6 kitchen counters + 6 oven cabinets + 6 boiler cabinets use non-destructive overlay");
});
