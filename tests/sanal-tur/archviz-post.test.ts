import test from "node:test";
import assert from "node:assert/strict";
import {
  buildArchvizCompositeFragmentShader,
  buildBilateralBlurFragmentShader,
  buildBloomBlurFragmentShader,
  buildBloomExtractFragmentShader,
  buildDepthGtaoFragmentShader,
  computePostTargetDimensions,
  FULLSCREEN_QUAD_VERTEX,
  getArchvizPostConfig,
} from "@/lib/sanal-tur/archviz-post";

test("getArchvizPostConfig enables GTAO/bloom on render/daylight/golden and disables on original", () => {
  const renderDay = getArchvizPostConfig("render", false);
  const renderNight = getArchvizPostConfig("render", true);
  const daylight = getArchvizPostConfig("daylight", false);
  const golden = getArchvizPostConfig("golden", false);
  const original = getArchvizPostConfig("original", false);

  assert.equal(renderDay.enabled, true);
  assert.ok(renderDay.aoStrength > 0.8 && renderDay.aoNearRadius > 0.1);
  assert.ok(renderDay.contactShadowStrength > 0.25 && renderDay.contactShadowDist >= 0.15);
  assert.ok(renderDay.bloomStrength > 0.15 && renderDay.clarityStrength > 0.15);

  // Night mode lowers bloom threshold & boosts warm lamp optical halation
  assert.ok(renderNight.bloomThreshold < renderDay.bloomThreshold);
  assert.ok(renderNight.bloomStrength > renderDay.bloomStrength);

  // Golden hour has stronger warm bloom & directional contact shadows than crisp daylight
  assert.ok(golden.bloomStrength > daylight.bloomStrength);
  assert.ok(golden.contactShadowStrength > daylight.contactShadowStrength);

  // Original bypasses the post-processing pipeline completely
  assert.equal(original.enabled, false);
  assert.equal(original.aoStrength, 0);
  assert.equal(original.bloomStrength, 0);
});

test("computePostTargetDimensions scales desktop and mobile buffers cleanly", () => {
  const desktop = computePostTargetDimensions(1920, 1080, false);
  assert.equal(desktop.fullW, 1920);
  assert.equal(desktop.fullH, 1080);
  assert.equal(desktop.aoW, 1440);
  assert.equal(desktop.aoH, 810);
  assert.equal(desktop.bloomW, 480);
  assert.equal(desktop.bloomH, 270);

  const mobile = computePostTargetDimensions(780, 1688, true);
  assert.equal(mobile.aoW, 390);
  assert.equal(mobile.aoH, 844);
  assert.ok(mobile.bloomW >= 32 && mobile.bloomH >= 32);

  // Tiny degenerate dimensions stay safely clamped
  const tiny = computePostTargetDimensions(0, 0, true);
  assert.ok(tiny.fullW >= 64 && tiny.aoW >= 64 && tiny.bloomW >= 32);
});

test("ArchViz post-processing GLSL shaders contain required uniforms, sky guards, and multi-bounce AO", () => {
  assert.ok(FULLSCREEN_QUAD_VERTEX.includes("varying vec2 vUv"));

  const gtao = buildDepthGtaoFragmentShader();
  for (const sym of [
    "uniform sampler2D tDepth",
    "uniform mat4 uProj",
    "uniform mat4 uInvProj",
    "uniform vec3 uSunViewDir",
    "reconstructViewPos",
    "reconstructViewNormal",
    "evalContactShadow",
    "rawDepth >= 0.9998",
  ]) {
    assert.ok(gtao.includes(sym), `GTAO shader missing ${sym}`);
  }

  const blur = buildBilateralBlurFragmentShader();
  assert.ok(blur.includes("uniform sampler2D tAo"));
  assert.ok(blur.includes("depthTol"));

  const bloomEx = buildBloomExtractFragmentShader();
  assert.ok(bloomEx.includes("uniform float uThreshold"));

  const bloomBlur = buildBloomBlurFragmentShader();
  assert.ok(bloomBlur.includes("uniform vec2 uTexelStep"));

  const comp = buildArchvizCompositeFragmentShader();
  for (const sym of [
    "sampleFxaa",
    "multiBounceAo",
    "uniform sampler2D tColor",
    "uniform sampler2D tAo",
    "uniform sampler2D tBloom",
    "uClarityStrength",
  ]) {
    assert.ok(comp.includes(sym), `Composite shader missing ${sym}`);
  }
});
