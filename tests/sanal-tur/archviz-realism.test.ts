import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ARCHVIZ_PROFILES,
  buildArchvizFragmentShader,
  classifyGlbArchvizMaterial,
  computeFurnitureContactShadowSpecs,
  getArchvizProfile,
} from "../../src/lib/sanal-tur/archviz-realism";
import { items, origin } from "../../src/app/sanal-tur/layout-data";

describe("ArchViz Photorealism Engine (Pure Logic & Calibration)", () => {
  it("defines calibrated GPU shader profiles for all 4 render looks", () => {
    const render = getArchvizProfile("render");
    const daylight = getArchvizProfile("daylight");
    const golden = getArchvizProfile("golden");
    const original = getArchvizProfile("original");

    assert.equal(render.enabled, 1);
    assert.equal(daylight.enabled, 1);
    assert.equal(golden.enabled, 1);
    assert.equal(original.enabled, 0);
    assert.equal(original.contactShadowOpacity, 0);

    // Golden hour must be warmer and lower sun elevation than daylight
    assert.ok(golden.warmth > render.warmth);
    assert.ok(render.warmth > daylight.warmth);
    assert.ok(golden.keyDir[2] < daylight.keyDir[2]);

    for (const p of Object.values(ARCHVIZ_PROFILES)) {
      const len = Math.hypot(...p.keyDir);
      assert.ok(len > 0.9 && len < 1.1, `keyDir should be near unit length for ${p.preset}`);
      assert.ok(p.exposure >= 0.8 && p.exposure <= 1.5);
    }
  });

  it("computes grounded contact shadows for real Mustafa Selvi floor furniture and lifts over rugs", () => {
    const specsD10 = computeFurnitureContactShadowSpecs({
      pieces: items,
      unit: 10,
      getMove: (p) => origin(p as (typeof items)[number]),
    });

    // D10 has beds, tables, chairs, coffee table, TV unit, plants, dressers, pouf, fridge, etc.
    assert.ok(specsD10.length >= 25, `expected >= 25 grounded furniture shadows in D10, got ${specsD10.length}`);

    const labelsInD10 = new Map(
      items.filter((i) => i.unit === 10).map((i) => [i.id, i.label]),
    );

    // Never duplicates Kanepe shadow (sofas.ts handles its own) or creates shadows for Halı/Yolluk
    for (const s of specsD10) {
      const lbl = labelsInD10.get(s.pieceId) ?? "";
      assert.notEqual(lbl, "Kanepe");
      assert.notEqual(lbl, "Halı");
      assert.notEqual(lbl, "Yolluk");
      assert.ok(s.width > 0.2 && s.depth > 0.2);
      assert.ok(s.z >= 0.014 && s.z <= 0.04, `shadow height ${s.z} out of safe floor/rug range for ${lbl}`);
    }

    // Coffee table (Sehpa takımı) stands on the living room rug -> lifted cleanly above floor z=0.0148
    const sehpa = specsD10.find((s) => labelsInD10.get(s.pieceId) === "Sehpa takımı");
    assert.ok(sehpa, "Sehpa takımı should receive a contact shadow");
    assert.equal(sehpa.shape, 1, "Sehpa takımı should use radial oval shadow");
    assert.ok(sehpa.z > 0.015, `Sehpa takımı on rug should lift above 0.015m, got ${sehpa.z}`);

    // Bed (Çift kişilik yatak) should get a rich rectangular grounding shadow
    const bed = specsD10.find((s) => labelsInD10.get(s.pieceId) === "Çift kişilik yatak");
    assert.ok(bed, "Çift kişilik yatak should receive a contact shadow");
    assert.equal(bed.shape, 0);
    assert.ok(bed.strength >= 0.4);

    // Deleting a piece immediately excludes its shadow
    const withoutBed = computeFurnitureContactShadowSpecs({
      pieces: items,
      unit: 10,
      getMove: (p) => origin(p as (typeof items)[number]),
      isDeleted: (p) => p.id === bed.pieceId,
    });
    assert.equal(withoutBed.length, specsD10.length - 1);
  });

  it("classifies universal GLB materials into physically calibrated ArchViz PBR presets", () => {
    const marble = classifyGlbArchvizMaterial({ meshName: "CoffeeTable_Calacatta_Marble" });
    assert.equal(marble.materialClass, "marble");
    assert.ok(marble.clearcoat >= 0.7 && marble.roughness <= 0.2);

    const brass = classifyGlbArchvizMaterial({ meshName: "DiningChair_Brass_Frame" });
    assert.equal(brass.materialClass, "metal-brass");
    assert.ok(brass.metalness >= 0.85 && brass.envMapIntensity >= 1.4);

    const darkHardware = classifyGlbArchvizMaterial({ meshName: "Shower_Siyah_Mat_Metal" });
    assert.equal(darkHardware.materialClass, "metal-dark");
    assert.ok(darkHardware.metalness >= 0.7);

    const velvet = classifyGlbArchvizMaterial({ meshName: "Yatak_Kadife_Baslik" });
    assert.equal(velvet.materialClass, "fabric");
    assert.ok(velvet.sheen >= 0.5 && velvet.roughness >= 0.8);

    const parquet = classifyGlbArchvizMaterial({ meshName: "Salon_Mese_Parke" });
    assert.equal(parquet.materialClass, "wood");
    assert.equal(parquet.bumpKind, "wood");
    assert.ok(parquet.clearcoat > 0.2);

    const glass = classifyGlbArchvizMaterial({ meshName: "Dusakabin_Cam", transparent: true, opacity: 0.35 });
    assert.equal(glass.materialClass, "glass");
    assert.equal(glass.bumpKind, "none");

    const porcelain = classifyGlbArchvizMaterial({ meshName: "Banyo_Lavabo_Seramik" });
    assert.equal(porcelain.materialClass, "ceramic");
    assert.ok(porcelain.clearcoat >= 0.8);
  });

  it("builds a complete, syntax-balanced ArchViz GLSL fragment shader compatible with surface.ts", () => {
    const glsl = buildArchvizFragmentShader();

    const requiredTokens = [
      "varying vec3 p, n, energy;",
      "varying vec4 base, surface;",
      "varying vec2 atlas;",
      "uniform sampler2D plaster, oak, walnut, travertine, marble, linen, radiance;",
      "uniform sampler2D wallN, oakN, walnutN, linenN, stoneN, panels, hillside;",
      "uniform samplerCube roomMap;",
      "uniform vec4 mirrorPlane, openings[6];",
      "uniform mat4 mirrorProjection;",
      "uniform float uArchEnabled;",
      "uniform vec3 uKeyDir;",
      "uniform float uExposure;",
      "D_GGX(",
      "V_SmithGGX(",
      "F_Schlick(",
      "sampleArchStudioEnv(",
      "acesFilm(",
      "gl_FragColor = vec4(color, finalAlpha);",
    ];

    for (const token of requiredTokens) {
      assert.ok(glsl.includes(token), `GLSL shader missing required token: ${token}`);
    }

    // Verify balanced braces and parentheses
    const openBraces = (glsl.match(/\{/g) ?? []).length;
    const closeBraces = (glsl.match(/\}/g) ?? []).length;
    assert.equal(openBraces, closeBraces, "GLSL curly braces must be balanced");

    const openParens = (glsl.match(/\(/g) ?? []).length;
    const closeParens = (glsl.match(/\)/g) ?? []).length;
    assert.equal(openParens, closeParens, "GLSL parentheses must be balanced");
  });
});
