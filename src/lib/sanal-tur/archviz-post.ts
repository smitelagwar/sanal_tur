import type { RenderLookPreset } from "./pano-walk";

export type ArchvizPostConfig = {
  preset: RenderLookPreset;
  /** Whether the multi-pass screen-space post pipeline is active */
  enabled: boolean;
  /** World-space micro-contact GTAO radius in meters (tight seams: plates, books, pillows, faucets) */
  aoNearRadius: number;
  /** World-space architectural corner GTAO radius in meters (wall-floor, ceiling coves, under-bed) */
  aoFarRadius: number;
  /** Combined GTAO occlusion strength (modulated via multi-bounce colored AO) */
  aoStrength: number;
  /** Screen-space directional contact shadow raymarch distance in meters */
  contactShadowDist: number;
  /** Screen-space directional contact shadow opacity */
  contactShadowStrength: number;
  /** Luminance threshold for selective optical HDR bloom on lamps & daylight windows */
  bloomThreshold: number;
  /** Additive optical bloom intensity */
  bloomStrength: number;
  /** Adaptive micro-contrast / clarity unsharp mask strength */
  clarityStrength: number;
  /** Subtle optical camera lens edge vignette */
  vignetteStrength: number;
  /** Key directional sunlight vector in world space (Z-up for Selvi; converted to view space per frame) */
  sunWorldDir: readonly [number, number, number];
};

export function getArchvizPostConfig(
  preset: RenderLookPreset,
  night = false,
): ArchvizPostConfig {
  if (preset === "original") {
    return {
      preset: "original",
      enabled: false,
      aoNearRadius: 0.14,
      aoFarRadius: 0.58,
      aoStrength: 0,
      contactShadowDist: 0,
      contactShadowStrength: 0,
      bloomThreshold: 0.99,
      bloomStrength: 0,
      clarityStrength: 0,
      vignetteStrength: 0,
      sunWorldDir: [0.42, -0.52, 0.74],
    };
  }

  if (preset === "daylight") {
    return {
      preset: "daylight",
      enabled: true,
      aoNearRadius: 0.16,
      aoFarRadius: 0.66,
      aoStrength: night ? 0.94 : 0.90,
      contactShadowDist: 0.20,
      contactShadowStrength: night ? 0.30 : 0.40,
      bloomThreshold: night ? 0.68 : 0.89,
      bloomStrength: night ? 0.40 : 0.24,
      clarityStrength: 0.25,
      vignetteStrength: 0.12,
      sunWorldDir: [0.34, -0.44, 0.83],
    };
  }

  if (preset === "golden") {
    return {
      preset: "golden",
      enabled: true,
      aoNearRadius: 0.17,
      aoFarRadius: 0.72,
      aoStrength: night ? 1.04 : 1.0,
      contactShadowDist: 0.23,
      contactShadowStrength: night ? 0.34 : 0.46,
      bloomThreshold: night ? 0.65 : 0.83,
      bloomStrength: night ? 0.45 : 0.30,
      clarityStrength: 0.27,
      vignetteStrength: 0.17,
      sunWorldDir: [0.64, -0.58, 0.50],
    };
  }

  // Default: "render" (V-Ray / Corona architectural photography look)
  return {
    preset: "render",
    enabled: true,
    aoNearRadius: 0.17,
    aoFarRadius: 0.68,
    aoStrength: night ? 1.02 : 0.98,
    contactShadowDist: 0.22,
    contactShadowStrength: night ? 0.32 : 0.44,
    bloomThreshold: night ? 0.68 : 0.87,
    bloomStrength: night ? 0.42 : 0.26,
    clarityStrength: 0.27,
    vignetteStrength: 0.14,
    sunWorldDir: [0.42, -0.52, 0.74],
  };
}

export type PostTargetDimensions = {
  fullW: number;
  fullH: number;
  aoW: number;
  aoH: number;
  bloomW: number;
  bloomH: number;
};

/**
 * Computes GPU-budget-safe render target dimensions for full-res scene,
 * AO pass, and quarter-res optical bloom across desktop, mobile, and quality tiers.
 */
export function computePostTargetDimensions(
  drawWidth: number,
  drawHeight: number,
  aoScaleOrCoarse: boolean | number = false,
): PostTargetDimensions {
  const fullW = Math.max(64, Math.round(drawWidth));
  const fullH = Math.max(64, Math.round(drawHeight));
  const aoScale =
    typeof aoScaleOrCoarse === "number"
      ? Math.max(0.4, Math.min(1.0, aoScaleOrCoarse))
      : aoScaleOrCoarse
        ? 0.5
        : 0.75;
  const aoW = Math.max(64, Math.round(fullW * aoScale));
  const aoH = Math.max(64, Math.round(fullH * aoScale));
  const bloomW = Math.max(32, Math.round(fullW * 0.25));
  const bloomH = Math.max(32, Math.round(fullH * 0.25));
  return { fullW, fullH, aoW, aoH, bloomW, bloomH };
}

export const FULLSCREEN_QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Pass 2: Dual-Radius Hardware Depth GTAO + Screen-Space Directional Contact Shadows (SSCS).
 * Outputs:
 *   R = Combined ambient occlusion visibility [0..1] (1 = fully lit, 0 = occluded crevice)
 *   G = Directional screen-space contact shadow visibility [0..1] (1 = lit, 0 = tight contact shadow)
 *   B = Normalized linear view depth [0..1] for depth-aware bilateral blur
 */
export function buildDepthGtaoFragmentShader(): string {
  return /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform mat4 uProj;
uniform mat4 uInvProj;
uniform float uNear;
uniform float uFar;
uniform float uAoNearRadius;
uniform float uAoFarRadius;
uniform float uAoStrength;
uniform float uContactDist;
uniform float uContactStrength;
uniform vec3 uSunViewDir;
uniform int uAoDirs;
uniform int uContactSteps;

float readDepth(vec2 uv) {
  return texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).x;
}

vec3 reconstructViewPos(vec2 uv, float rawDepth) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
  vec4 viewPos = uInvProj * ndc;
  return viewPos.xyz / max(viewPos.w, 1e-6);
}

// Reconstruct sharp geometric view-space normal using minimum-slope finite differences
// (prevents false dark outlines across foreground/background silhouettes!)
vec3 reconstructViewNormal(vec2 uv, vec3 P, vec2 texel) {
  vec3 Pr = reconstructViewPos(uv + vec2(texel.x, 0.0), readDepth(uv + vec2(texel.x, 0.0)));
  vec3 Pl = reconstructViewPos(uv - vec2(texel.x, 0.0), readDepth(uv - vec2(texel.x, 0.0)));
  vec3 Pu = reconstructViewPos(uv + vec2(0.0, texel.y), readDepth(uv + vec2(0.0, texel.y)));
  vec3 Pd = reconstructViewPos(uv - vec2(0.0, texel.y), readDepth(uv - vec2(0.0, texel.y)));

  vec3 ddx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? (Pr - P) : (P - Pl);
  vec3 ddy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? (Pu - P) : (P - Pd);
  vec3 N = normalize(cross(ddx, ddy) + vec3(1e-6));
  // Ensure normal faces camera (+Z in Three.js view space)
  if (dot(N, -P) < 0.0) N = -N;
  return N;
}

// Interleaved gradient noise (Jimenez 2014) — decorrelates sample angles cleanly for bilateral blur
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float evalAoRadius(vec2 uv, vec3 P, vec3 N, float radiusWorld, float randAngle, float randStep, float projScaleX, float projScaleY) {
  float dist = max(-P.z, 0.08);
  vec2 maxUvRad = vec2(
    clamp((radiusWorld * projScaleX) / dist, 0.003, 0.095),
    clamp((radiusWorld * projScaleY) / dist, 0.003, 0.095)
  );

  float occ = 0.0;
  float bias = 0.012 + dist * 0.0045;
  int dirs = uAoDirs > 0 ? uAoDirs : 8;
  float fDirs = float(dirs);

  for (int i = 0; i < 12; i++) {
    if (i >= dirs) break;
    float angle = (float(i) + randAngle) * (6.2831853 / fDirs);
    vec2 dir = vec2(cos(angle), sin(angle));

    // 2 taps along each direction (close contact + outer crevice)
    for (int s = 1; s <= 2; s++) {
      float frac = (float(s) - 0.35 + randStep * 0.35) * 0.5;
      vec2 suv = uv + dir * maxUvRad * frac;
      if (suv.x < 0.002 || suv.x > 0.998 || suv.y < 0.002 || suv.y > 0.998) continue;
      float sd = readDepth(suv);
      if (sd >= 0.9998) continue;

      vec3 S = reconstructViewPos(suv, sd);
      vec3 V = S - P;
      float vLen2 = dot(V, V);
      float vLen = sqrt(max(vLen2, 1e-6));
      float NdotV = dot(N, V / vLen);

      // Smooth quadratic range falloff eliminates dark halo artifacts behind furniture edges
      float rangeAtten = clamp(1.0 - vLen / max(radiusWorld * 1.15, 0.02), 0.0, 1.0);
      rangeAtten *= rangeAtten;

      float horizon = clamp((NdotV - bias) / (1.0 - bias), 0.0, 1.0);
      occ += horizon * rangeAtten;
    }
  }

  return clamp(occ / (fDirs * 1.45), 0.0, 1.0);
}

// Screen-space directional contact shadow raymarch (grounds books, plates, lamps, pillows, faucets)
float evalContactShadow(vec3 P, vec3 N) {
  if (uContactStrength <= 0.005 || uContactDist <= 0.005) return 1.0;

  vec3 L = normalize(uSunViewDir);
  float NdotL = dot(N, L);
  if (NdotL <= 0.04) return 1.0;

  float dist = max(-P.z, 0.12);
  // Gently fade micro contact shadows at far room distances where depth precision coarsens
  float distFade = 1.0 - smoothstep(5.5, 11.5, dist);
  if (distFade <= 0.01) return 1.0;

  float thickness = 0.022 + dist * 0.009;
  float jitter = ign(gl_FragCoord.xy + vec2(17.0, 31.0));
  float shadow = 0.0;

  int steps = uContactSteps > 0 ? uContactSteps : 8;
  float fSteps = float(steps);
  for (int i = 1; i <= 10; i++) {
    if (i > steps) break;
    float t = ((float(i) - 0.5 + jitter * 0.55) / fSteps) * uContactDist;
    vec3 rayP = P + L * t + N * 0.006;
    vec4 clip = uProj * vec4(rayP, 1.0);
    if (clip.w <= 0.001) break;
    vec2 ruv = (clip.xy / clip.w) * 0.5 + 0.5;
    if (ruv.x < 0.003 || ruv.x > 0.997 || ruv.y < 0.003 || ruv.y > 0.997) break;

    float sd = readDepth(ruv);
    if (sd >= 0.9998) continue;
    vec3 sceneP = reconstructViewPos(ruv, sd);

    // Positive delta means scene geometry is closer to camera than our ray (occluding the sun!)
    float delta = sceneP.z - rayP.z;
    if (delta > 0.0035 && delta < thickness) {
      float stepFade = 1.0 - float(i) / (fSteps + 1.0);
      shadow = max(shadow, smoothstep(thickness, 0.0035, delta) * (0.45 + 0.55 * stepFade));
    }
  }

  return 1.0 - clamp(shadow * uContactStrength * distFade * smoothstep(0.04, 0.22, NdotL), 0.0, 0.72);
}

void main() {
  float rawDepth = readDepth(vUv);
  if (rawDepth >= 0.9998) {
    gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }

  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  vec3 P = reconstructViewPos(vUv, rawDepth);
  vec3 N = reconstructViewNormal(vUv, P, texel);

  float linDepth = clamp((-P.z - uNear) / max(uFar - uNear, 0.1), 0.0, 1.0);

  // Projection scale factors from projection matrix diagonal
  float projScaleX = abs(uProj[0][0]) * 0.5;
  float projScaleY = abs(uProj[1][1]) * 0.5;

  float rAngle = ign(gl_FragCoord.xy);
  float rStep = ign(gl_FragCoord.xy * 1.37 + vec2(43.0, 19.0));

  float occNear = evalAoRadius(vUv, P, N, uAoNearRadius, rAngle, rStep, projScaleX, projScaleY);
  float occFar  = evalAoRadius(vUv, P, N, uAoFarRadius, fract(rAngle + 0.37), fract(rStep + 0.53), projScaleX, projScaleY);

  // Combine tight crevice AO (strong weight) + broader architectural corner AO
  float combinedOcc = clamp(occNear * 0.78 + occFar * 0.52, 0.0, 0.88);
  float aoVis = clamp(1.0 - combinedOcc * uAoStrength, 0.16, 1.0);

  float contactVis = evalContactShadow(P, N);

  gl_FragColor = vec4(aoVis, contactVis, linDepth, 1.0);
}
`;
}

/**
 * Pass 3: Depth-Aware Cross-Bilateral Separable Blur for GTAO + Contact Shadows.
 * Smooths sample noise into creamy V-Ray shadows while preserving sharp object silhouettes.
 */
export function buildBilateralBlurFragmentShader(): string {
  return /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tAo;
uniform vec2 uTexelStep;

void main() {
  vec4 center = texture2D(tAo, vUv);
  float cDepth = center.b;
  if (cDepth >= 0.998) {
    gl_FragColor = center;
    return;
  }

  vec2 sum = center.rg * 0.227027;
  float wSum = 0.227027;

  float weights[4];
  weights[0] = 0.1945946;
  weights[1] = 0.1216216;
  weights[2] = 0.0540540;
  weights[3] = 0.0162162;

  // Depth discontinuity tolerance scales gently with distance
  float depthTol = 0.0028 + cDepth * 0.018;

  for (int i = 1; i <= 4; i++) {
    vec2 off = uTexelStep * float(i);
    vec4 sPos = texture2D(tAo, clamp(vUv + off, vec2(0.001), vec2(0.999)));
    vec4 sNeg = texture2D(tAo, clamp(vUv - off, vec2(0.001), vec2(0.999)));

    float dPos = abs(sPos.b - cDepth) / depthTol;
    float dNeg = abs(sNeg.b - cDepth) / depthTol;

    float wPos = weights[i - 1] * exp(-dPos * dPos * 1.45);
    float wNeg = weights[i - 1] * exp(-dNeg * dNeg * 1.45);

    sum += sPos.rg * wPos + sNeg.rg * wNeg;
    wSum += wPos + wNeg;
  }

  vec2 res = sum / max(wSum, 1e-4);
  gl_FragColor = vec4(res.x, res.y, cDepth, 1.0);
}
`;
}

/**
 * Pass 4a: Selective Optical HDR Bloom Extractor (lamps, pendant globes, chrome glints, sunlit windows).
 */
export function buildBloomExtractFragmentShader(): string {
  return /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tColor;
uniform float uThreshold;
uniform float uInputLinear;
uniform float uToneExposure;

void main() {
  vec3 raw = texture2D(tColor, vUv).rgb;
  vec3 c = uInputLinear > 0.5 ? (raw * uToneExposure) : raw;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Soft knee so transitions around pendant globes and sunlit window curtains feel photographic
  float knee = 0.14;
  float soft = clamp((luma - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);
  float contrib = max(luma - uThreshold, soft * soft * knee);
  vec3 bloom = c * (contrib / max(luma, 1e-4));
  // Slight warm architectural lens halation tint
  bloom *= vec3(1.04, 1.0, 0.94);
  gl_FragColor = vec4(min(bloom, vec3(4.0)), 1.0);
}
`;
}

/**
 * Pass 4b: Wide 9-tap Separable Gaussian Bloom Blur (smooth creamy camera lens glow).
 */
export function buildBloomBlurFragmentShader(): string {
  return /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tInput;
uniform vec2 uTexelStep;

void main() {
  vec3 acc = texture2D(tInput, vUv).rgb * 0.227027;
  acc += texture2D(tInput, clamp(vUv + uTexelStep * 1.384615, vec2(0.001), vec2(0.999))).rgb * 0.316216;
  acc += texture2D(tInput, clamp(vUv - uTexelStep * 1.384615, vec2(0.001), vec2(0.999))).rgb * 0.316216;
  acc += texture2D(tInput, clamp(vUv + uTexelStep * 3.230769, vec2(0.001), vec2(0.999))).rgb * 0.070270;
  acc += texture2D(tInput, clamp(vUv - uTexelStep * 3.230769, vec2(0.001), vec2(0.999))).rgb * 0.070270;
  gl_FragColor = vec4(acc, 1.0);
}
`;
}

/**
 * Pass 5: Final V-Ray Frame Buffer Composite:
 *   1. FXAA edge anti-aliasing (crisp architectural lines, window frames, brass chair legs)
 *   2. Jimenez SIGGRAPH 2016 Multi-Bounce Colored GTAO (keeps white walls/pillows creamy, never dirty grey!)
 *   3. Screen-Space Directional Contact Shadows (grounds tabletop/floor/bed items physically)
 *   4. Adaptive Micro-Contrast Clarity (tack-sharp oak grain, marble veins, woven fabric)
 *   5. Selective Optical HDR Bloom + Subtle Architectural Vignette + Anti-Banding Micro-Dither
 */
export function buildArchvizCompositeFragmentShader(): string {
  return /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tColor;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform vec2 uTexelSize;
uniform float uBloomStrength;
uniform float uClarityStrength;
uniform float uVignetteStrength;
uniform float uInputLinear;
uniform float uToneExposure;
uniform float uSaturation;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 acesFilmic(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

// Fast high-quality FXAA 3.11 edge smoothing (operates perceptually on tone-compressed luma in HDR mode)
float fxaaLuma(vec3 c) {
  vec3 p = uInputLinear > 0.5 ? (c / (vec3(1.0) + max(c, vec3(0.0)))) : c;
  return dot(p, vec3(0.299, 0.587, 0.114));
}

vec3 sampleFxaa(vec2 uv, vec2 rcpFrame) {
  vec3 rgbNW = texture2D(tColor, uv + vec2(-1.0, -1.0) * rcpFrame).rgb;
  vec3 rgbNE = texture2D(tColor, uv + vec2( 1.0, -1.0) * rcpFrame).rgb;
  vec3 rgbSW = texture2D(tColor, uv + vec2(-1.0,  1.0) * rcpFrame).rgb;
  vec3 rgbSE = texture2D(tColor, uv + vec2( 1.0,  1.0) * rcpFrame).rgb;
  vec3 rgbM  = texture2D(tColor, uv).rgb;

  float lumaNW = fxaaLuma(rgbNW);
  float lumaNE = fxaaLuma(rgbNE);
  float lumaSW = fxaaLuma(rgbSW);
  float lumaSE = fxaaLuma(rgbSE);
  float lumaM  = fxaaLuma(rgbM);

  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));

  if (lumaMax - lumaMin < max(0.0312, lumaMax * 0.125)) {
    return rgbM;
  }

  vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));

  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 1.0 / 128.0);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * rcpFrame;

  vec3 rgbA = 0.5 * (
    texture2D(tColor, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture2D(tColor, uv + dir * (2.0 / 3.0 - 0.5)).rgb
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture2D(tColor, uv + dir * -0.5).rgb +
    texture2D(tColor, uv + dir *  0.5).rgb
  );

  float lumaB = fxaaLuma(rgbB);
  return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
}

// Jimenez SIGGRAPH 2016 Multi-Bounce Colored AO approximation
// Prevents white walls/marble/linens from turning dull grey in occluded crevices!
vec3 multiBounceAo(float vis, vec3 albedo) {
  vec3 a =  2.0404 * albedo - 0.3324;
  vec3 b = -4.7951 * albedo + 0.6417;
  vec3 c =  2.7552 * albedo + 0.6903;
  float x = clamp(vis, 0.0, 1.0);
  return clamp(max(vec3(x), ((x * a + b) * x + c) * x), vec3(0.0), vec3(1.0));
}

void main() {
  vec3 baseCol = sampleFxaa(vUv, uTexelSize);
  vec4 aoSample = texture2D(tAo, vUv);
  float aoVis = aoSample.r;
  float contactVis = aoSample.g;

  // Work in linear space for physically accurate occlusion, clarity & optical bloom
  vec3 lin = uInputLinear > 0.5
    ? max(baseCol * uToneExposure, vec3(0.0))
    : pow(max(baseCol, vec3(0.0)), vec3(2.2));

  vec3 albedoApprox = uInputLinear > 0.5
    ? clamp(pow(clamp(lin / (vec3(1.0) + lin), 0.0, 1.0), vec3(1.0 / 2.2)), vec3(0.06), vec3(0.95))
    : clamp(baseCol, vec3(0.06), vec3(0.95));

  // 1. Multi-bounce colored GTAO + warm architectural contact shadow modulation
  vec3 aoFactor = multiBounceAo(aoVis, albedoApprox);
  vec3 contactTint = mix(vec3(0.90, 0.87, 0.84), vec3(1.0), contactVis);
  lin *= aoFactor * mix(vec3(contactVis), contactTint * contactVis, 0.45);

  // 2. Adaptive photographic clarity (subtle micro-contrast without ringing halos)
  if (uClarityStrength > 0.005) {
    vec3 blurN = (
      texture2D(tColor, vUv + vec2( uTexelSize.x,  0.0)).rgb +
      texture2D(tColor, vUv + vec2(-uTexelSize.x,  0.0)).rgb +
      texture2D(tColor, vUv + vec2( 0.0,  uTexelSize.y)).rgb +
      texture2D(tColor, vUv + vec2( 0.0, -uTexelSize.y)).rgb
    ) * 0.25;
    vec3 detail = (uInputLinear > 0.5 ? (baseCol * uToneExposure - blurN * uToneExposure) : (baseCol - blurN));
    detail = clamp(detail, vec3(-0.08), vec3(0.08));
    lin = max(lin + detail * uClarityStrength * 0.72, vec3(0.0));
  }

  // 3. Selective HDR Optical Bloom (pendant globes, under-cabinet LEDs, sunlit windows)
  if (uBloomStrength > 0.002) {
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    vec3 bloomLin = uInputLinear > 0.5 ? bloom : pow(max(bloom, vec3(0.0)), vec3(1.8));
    lin += bloomLin * uBloomStrength;
  }

  // Single unified ACES Filmic tone mapping in linear HDR mode; pass-through in 8-bit sRGB mode
  // (avoids double tone-mapping!)
  if (uInputLinear > 0.5) {
    lin = acesFilmic(lin);
  }

  // Encode back to display sRGB
  vec3 col = pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));

  // Unified saturation balance in linear HDR single-tonemap mode
  if (uInputLinear > 0.5 && abs(uSaturation - 1.0) > 0.002) {
    float cLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = clamp(mix(vec3(cLum), col, uSaturation), 0.0, 1.0);
  }

  // 4. Subtle photographic camera lens edge vignette
  if (uVignetteStrength > 0.002) {
    vec2 q = vUv * 2.0 - 1.0;
    float vig = 1.0 - dot(q, q) * uVignetteStrength * 0.40;
    col *= clamp(vig, 0.80, 1.0);
  }

  // 5. Ultra-fine anti-banding triangular dither (keeps smooth painted walls silky clean)
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * (1.2 / 255.0);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
}
