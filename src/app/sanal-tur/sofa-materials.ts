"use client";

import * as T from "three/src/Three.js";

export type SharedSceneUniforms = {
  dusk: { value: number };
  roomMap: { value: T.CubeTexture | null };
  hasRoom: { value: number };
  mirrorPlane: { value: T.Vector4 };
  reflecting: { value: number };
};

export type SofaMaterialSet = {
  upholstery: T.ShaderMaterial;
  piping: T.ShaderMaterial;
  pillowWarm: T.ShaderMaterial;
  pillowIvory: T.ShaderMaterial;
  throwBlanket: T.ShaderMaterial;
  walnut: T.ShaderMaterial;
  brass: T.ShaderMaterial;
  shadow: T.ShaderMaterial;
  dispose: () => void;
};

type TexturePair = {
  color: T.DataTexture;
  normal: T.DataTexture;
};

function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function tileNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function fbmTile(u: number, v: number, basePeriod: number, seed: number): number {
  return (
    0.55 * tileNoise(u, v, basePeriod, seed) +
    0.28 * tileNoise(u, v, basePeriod * 2, seed + 13) +
    0.17 * tileNoise(u, v, basePeriod * 4, seed + 29)
  );
}

function makeDataTexture(data: Uint8Array, size: number): T.DataTexture {
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat);
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = T.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function heightToNormal(height: Float32Array, size: number, strength: number): T.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) =>
    height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, nz);
      const o = (y * size + x) * 4;
      data[o] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round(((nz * inv) * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  return makeDataTexture(data, size);
}

/**
 * High-detail 512x512 fine Italian bouclé / slub-linen upholstery weave.
 * Mean color is calibrated near 0.97 so it never darkens or muddies warm cream upholstery.
 */
function createBoucleTextures(size = 512): TexturePair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);
  const threads = 96; // Fine luxury upholstery yarn pitch (no coarse burlap stripes!)

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * threads;
      const gy = v * threads;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      const fx = gx - cx;
      const fy = gy - cy;

      const overWarp = ((cx + cy) & 1) === 0;
      const slubX = 0.88 + 0.24 * tileNoise(u, v * 0.3, 24, 3.1);
      const slubY = 0.88 + 0.24 * tileNoise(u * 0.3, v, 24, 7.7);

      const warpArch = Math.sin(fx * Math.PI) * slubX;
      const weftArch = Math.sin(fy * Math.PI) * slubY;
      const weaveH = overWarp
        ? Math.max(warpArch, weftArch * 0.45)
        : Math.max(weftArch, warpArch * 0.45);

      const boucleKnot = tileNoise(u, v, 128, 11.4);
      const microFiber = tileNoise(u, v, 256, 19.8);
      const macroMottle = fbmTile(u, v, 5, 4.5);

      const h = Math.min(1, Math.max(0, weaveH * 0.56 + boucleKnot * 0.28 + microFiber * 0.16));
      height[y * size + x] = h;

      // High-key luminous yarn melange centered around ~0.96
      const yarnTone = 0.90 + 0.12 * h + (macroMottle - 0.5) * 0.045;
      const warmFlecks = (boucleKnot - 0.5) * 0.045;
      const cavity = 0.78 + 0.22 * Math.pow(h, 0.7);
      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, Math.max(0, yarnTone + warmFlecks)) * 255);
      color[o + 1] = Math.round(Math.min(1, Math.max(0, yarnTone + warmFlecks * 0.55)) * 255);
      color[o + 2] = Math.round(Math.min(1, Math.max(0, yarnTone - warmFlecks * 0.3)) * 255);
      color[o + 3] = Math.round(Math.min(1, Math.max(0, cavity)) * 255);
    }
  }

  return {
    color: makeDataTexture(color, size),
    normal: heightToNormal(height, size, 2.4),
  };
}

/**
 * Plush brushed velvet / micro-chenille texture pair for cognac accent throw pillows.
 */
function createVelvetTextures(size = 256): TexturePair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const nap = fbmTile(u * 1.0, v * 0.75, 4, 22.3);
      const finePile = tileNoise(u, v, 128, 31.7);
      const fineWeave = 0.5 + 0.25 * Math.sin(u * Math.PI * 160) + 0.25 * Math.sin(v * Math.PI * 160);
      const h = 0.44 * nap + 0.36 * finePile + 0.20 * fineWeave;
      height[y * size + x] = h;

      // Soft brushed-suede tonal clouds centered around ~0.95
      const shade = 0.88 + 0.16 * nap + (finePile - 0.5) * 0.06;
      const cavity = 0.84 + 0.16 * h;
      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, Math.max(0, shade * 1.02)) * 255);
      color[o + 1] = Math.round(Math.min(1, Math.max(0, shade * 0.99)) * 255);
      color[o + 2] = Math.round(Math.min(1, Math.max(0, shade * 0.96)) * 255);
      color[o + 3] = Math.round(Math.min(1, Math.max(0, cavity)) * 255);
    }
  }

  return {
    color: makeDataTexture(color, size),
    normal: heightToNormal(height, size, 1.5),
  };
}

/**
 * Chunky ribbed waffle-knit cashmere texture for the draped throw blanket.
 */
function createKnitTextures(size = 256): TexturePair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);
  const ribs = 36;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * ribs;
      const gy = v * ribs * 1.35;
      const fx = gx - Math.floor(gx);
      const fy = gy - Math.floor(gy);

      const chevron = Math.sin((fy + Math.abs(fx - 0.5) * 1.35) * Math.PI * 2);
      const rib = Math.sin(fx * Math.PI);
      const fuzz = tileNoise(u, v, 112, 51.2);
      const mottle = fbmTile(u, v, 5, 41.8);

      const h = Math.min(1, Math.max(0, 0.44 * rib + 0.28 * (chevron * 0.5 + 0.5) + 0.28 * fuzz));
      height[y * size + x] = h;

      const shade = 0.86 + 0.20 * h + (mottle - 0.5) * 0.06;
      const cavity = 0.72 + 0.28 * h;
      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, Math.max(0, shade)) * 255);
      color[o + 1] = Math.round(Math.min(1, Math.max(0, shade * 0.99)) * 255);
      color[o + 2] = Math.round(Math.min(1, Math.max(0, shade * 0.97)) * 255);
      color[o + 3] = Math.round(Math.min(1, Math.max(0, cavity)) * 255);
    }
  }

  return {
    color: makeDataTexture(color, size),
    normal: heightToNormal(height, size, 3.0),
  };
}

function createWalnutTextures(size = 256): TexturePair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = fbmTile(u, v, 4, 71.1) * 0.14;
      const ring = Math.sin((u * 26 + warp * 18) * Math.PI * 2) * 0.5 + 0.5;
      const pore = tileNoise(u * 2, v * 0.5, 64, 83.4);
      const h = 0.65 * ring + 0.35 * pore;
      height[y * size + x] = h;

      const tone = 0.74 + 0.34 * ring - (1 - pore) * 0.10;
      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, Math.max(0, tone * 1.04)) * 255);
      color[o + 1] = Math.round(Math.min(1, Math.max(0, tone * 0.95)) * 255);
      color[o + 2] = Math.round(Math.min(1, Math.max(0, tone * 0.86)) * 255);
      color[o + 3] = 255;
    }
  }

  return {
    color: makeDataTexture(color, size),
    normal: heightToNormal(height, size, 1.4),
  };
}

let cachedTextures: {
  boucle: TexturePair;
  velvet: TexturePair;
  knit: TexturePair;
  walnut: TexturePair;
} | null = null;

function getSharedTextures() {
  if (!cachedTextures) {
    cachedTextures = {
      boucle: createBoucleTextures(512),
      velvet: createVelvetTextures(256),
      knit: createKnitTextures(256),
      walnut: createWalnutTextures(256),
    };
  }
  return cachedTextures;
}

const commonVertexShader = /* glsl */ `
attribute float ao;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vAo;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vAo = ao;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/**
 * Studio-calibrated PBR fabric shader matching the room's bright airy daylight exposure:
 *  - Screen-space cotangent normal mapping (crisp woven threads up close, creamy smooth at distance)
 *  - Charlie/Velvet grazing fiber sheen BRDF
 *  - Multi-bounce warm crevice AO (preserves rich luminous cream tones, deepens seams warmly)
 *  - Exact surface.ts highlight compression curve
 */
const fabricFragmentShader = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vAo;

uniform sampler2D uColorMap;
uniform sampler2D uNormalMap;
uniform vec3 uBaseColor;
uniform vec3 uSheenColor;
uniform vec3 uRoomLight;
uniform float uTileScale;
uniform float uNormalStrength;
uniform float uSheenStrength;
uniform float uSheenPower;
uniform float uRoughness;
uniform float uDusk;
uniform vec4 uMirrorPlane;
uniform float uReflecting;
uniform float uArchEnabled;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uFillColor;
uniform vec3 uBounceColor;
uniform float uExposure;
uniform float uSpecGain;
uniform float uSheenGain;
uniform float uWarmth;
uniform float uSaturation;
uniform float uLinearOutput;

vec3 toLinearSofa(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSrgbSofa(vec3 lin) {
  return pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
}

vec3 acesFilmSofa(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

mat3 cotangentFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p);
  vec3 dp2 = dFdy(p);
  vec2 duv1 = dFdx(uv);
  vec2 duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
  return mat3(T * invmax, B * invmax, N);
}

void main() {
  float separation = dot(uMirrorPlane, vec4(vWorldPos, 1.0));
  if (uReflecting > 0.5 && separation < 0.014) discard;

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 Ngeom = normalize(vNormal);
  if (dot(Ngeom, V) < 0.0) Ngeom = -Ngeom;

  vec2 uvTiled = vUv * uTileScale;
  vec4 texCol = texture2D(uColorMap, uvTiled);
  vec3 mapN = texture2D(uNormalMap, uvTiled).xyz * 2.0 - 1.0;

  float uvFootprint = max(length(dFdx(uvTiled)), length(dFdy(uvTiled)));
  float microFade = 1.0 - smoothstep(0.05, 0.28, uvFootprint);

  mat3 TBN = cotangentFrame(Ngeom, -V, uvTiled);
  vec3 N = normalize(TBN * vec3(mapN.xy * uNormalStrength * (0.28 + 0.72 * microFade), 1.0));

  vec2 weave = uvTiled * 92.0;
  vec2 weaveVis = 1.0 - smoothstep(vec2(0.16), vec2(0.62), fwidth(weave));
  float microThread = 1.0 + 0.036 * dot(weaveVis, cos(weave * 6.2831853));

  float combinedAo = clamp(vAo * mix(0.88, 1.0, texCol.a), 0.24, 1.0);
  vec3 albedoSrgb = clamp(uBaseColor * texCol.rgb * microThread, 0.0, 1.0);

  vec3 keyDir = normalize(uKeyDir);
  vec3 fillDir = normalize(vec3(-keyDir.x, -keyDir.y, 0.56));
  float hemi = 0.74 + 0.26 * N.z;
  float wrapKey = clamp((dot(N, keyDir) + 0.36) / 1.36, 0.0, 1.0);
  float wrapFill = clamp((dot(N, fillDir) + 0.45) / 1.45, 0.0, 1.0);
  float bounceUp = smoothstep(0.18, -0.75, N.z);
  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float graz = pow(1.0 - NdotV, uSheenPower);
  float sheenPeak = 0.62 + 0.38 * texCol.a;

  vec3 color;

  if (uArchEnabled > 0.5) {
    // TRUE LINEAR-SPACE PBR SHADING (identical color science to architectural shell!)
    vec3 albedoLin = toLinearSofa(albedoSrgb);
    vec3 sheenLin = toLinearSofa(uSheenColor);

    vec3 warmBounce = mix(albedoLin * 1.32, vec3(1.0), smoothstep(0.22, 0.90, combinedAo));
    vec3 richAlbedo = albedoLin * mix(vec3(0.46 + 0.54 * combinedAo), warmBounce * (0.58 + 0.42 * combinedAo), 0.55);

    float roomAo = clamp(uRoomLight.r, 0.46, 0.96);
    float baseShade = 0.38 + 0.62 * pow(roomAo, 1.15);
    vec3 indirect = mix(vec3(0.64, 0.63, 0.61), vec3(0.20, 0.16, 0.145), uDusk) * uFillColor;
    vec3 glow = vec3(0.58, 0.43, 0.28) * uRoomLight.g * (1.0 + uDusk * 0.95);
    vec3 sky = vec3(0.76, 0.74, 0.69) * uRoomLight.b * (1.0 - 0.92 * uDusk) * uKeyColor;
    vec3 roomIrr = (indirect + glow + sky) * baseShade;

    vec3 floorBounce = uBounceColor * bounceUp * (0.62 + 0.38 * (1.0 - uDusk));
    vec3 diffuseLight = roomIrr * (
      hemi * 0.60 +
      wrapKey * mix(0.56, 0.30, uDusk) +
      wrapFill * 0.22
    ) + floorBounce;

    color = richAlbedo * diffuseLight;

    // Charlie / Velvet fibrous grazing sheen in true linear light space
    vec3 sheenLight = mix(roomIrr * 1.12, vec3(0.95, 0.72, 0.48), uDusk * 0.32);
    color += sheenLin * sheenLight * graz * uSheenStrength * uSheenGain * sheenPeak * (0.38 + 0.62 * combinedAo) * 0.68;

    // Soft broad cloth micro-specular
    vec3 H = normalize(keyDir + V);
    float NdotH = clamp(dot(N, H), 0.0, 1.0);
    float specExp = mix(22.0, 4.5, uRoughness);
    float softSpec = pow(NdotH, specExp) * (1.0 - uRoughness) * 0.14 * combinedAo * uSpecGain;
    color += sheenLin * roomIrr * softSpec;

    vec3 exposed = max(color, vec3(0.0)) * (uExposure * 1.04);
    exposed *= vec3(1.0 + uWarmth * 0.58, 1.0 + uWarmth * 0.10, 1.0 - uWarmth * 0.58);
    if (uLinearOutput > 0.5 && uReflecting < 0.5) {
      color = exposed;
    } else {
      vec3 filmed = toSrgbSofa(acesFilmSofa(exposed));
      float lum = dot(filmed, vec3(0.2126, 0.7152, 0.0722));
      color = clamp(mix(vec3(lum), filmed, uSaturation), 0.0, 1.0);
    }
  } else {
    // Legacy Orijinal preset path
    vec3 warmBounce = mix(albedoSrgb * albedoSrgb * 1.12, vec3(1.0), smoothstep(0.24, 0.90, combinedAo));
    vec3 richAlbedo = albedoSrgb * mix(vec3(0.56 + 0.44 * combinedAo), warmBounce * (0.64 + 0.36 * combinedAo), 0.58);
    float roomAo = clamp(uRoomLight.r, 0.48, 0.95);
    float baseShade = 0.54 + 0.46 * pow(roomAo, 1.05);
    vec3 indirect = mix(vec3(0.86, 0.85, 0.835), vec3(0.47, 0.42, 0.405), uDusk);
    vec3 glow = vec3(0.48, 0.41, 0.335) * uRoomLight.g * (1.0 + uDusk * 0.62);
    vec3 sky = vec3(0.62, 0.61, 0.585) * uRoomLight.b * (1.0 - 0.92 * uDusk);
    vec3 roomIrradiance = (indirect + glow + sky) * baseShade;
    vec3 floorBounce = vec3(0.18, 0.135, 0.092) * bounceUp * (0.58 + 0.42 * (1.0 - uDusk));
    color = richAlbedo * (roomIrradiance * (hemi * 0.66 + wrapKey * mix(0.54, 0.34, uDusk) + wrapFill * 0.16) + floorBounce);
    color += uSheenColor * roomIrradiance * graz * uSheenStrength * sheenPeak * (0.42 + 0.58 * combinedAo);
    vec3 excess = max(color - 0.816, vec3(0.0));
    color = min(color, vec3(0.816)) + excess / (1.0 + 4.4 * excess);
    color = pow(max(color, vec3(0.0)), vec3(1.028));
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const solidFinishFragmentShader = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vAo;

uniform sampler2D uColorMap;
uniform sampler2D uNormalMap;
uniform samplerCube uRoomMap;
uniform float uHasRoom;
uniform float uDusk;
uniform vec4 uMirrorPlane;
uniform float uReflecting;
uniform vec3 uBaseColor;
uniform vec3 uRoomLight;
uniform float uMetalness;
uniform float uRoughness;
uniform float uUseTex;
uniform float uArchEnabled;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uFillColor;
uniform vec3 uBounceColor;
uniform float uExposure;
uniform float uSpecGain;
uniform float uEnvGain;
uniform float uWarmth;
uniform float uSaturation;
uniform float uLinearOutput;

vec3 toLinearSolid(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSrgbSolid(vec3 lin) {
  return pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
}

vec3 acesFilmSolid(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 sampleSolidStudioEnv(vec3 R, float rough, float duskAmt) {
  vec3 floorCol = mix(vec3(0.11, 0.072, 0.040), vec3(0.038, 0.024, 0.014), duskAmt);
  vec3 wallCol  = mix(vec3(0.58, 0.54, 0.48),   vec3(0.16, 0.12, 0.088), duskAmt);
  vec3 ceilCol  = mix(vec3(0.95, 0.92, 0.87),   vec3(0.32, 0.23, 0.15), duskAmt);
  vec3 env = mix(floorCol, wallCol, smoothstep(-0.42, 0.14, R.z));
  env = mix(env, ceilCol, smoothstep(0.14, 0.76, R.z));
  float winSpot = pow(clamp(dot(R, normalize(uKeyDir)), 0.0, 1.0), mix(40.0, 4.0, rough));
  env += mix(vec3(2.35, 2.22, 2.02), vec3(0.60, 0.40, 0.22), duskAmt) * winSpot * mix(1.0, 0.22, rough);
  float contrastBand = 1.0 - 0.36 * exp(-16.0 * R.z * R.z) * (1.0 - rough * 0.72);
  return env * contrastBand;
}

void main() {
  float separation = dot(uMirrorPlane, vec4(vWorldPos, 1.0));
  if (uReflecting > 0.5 && separation < 0.014) discard;

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vNormal);
  if (dot(N, V) < 0.0) N = -N;

  vec3 albedo = uBaseColor;
  if (uUseTex > 0.5) {
    albedo *= texture2D(uColorMap, vUv * 2.2).rgb;
  }

  float ao = clamp(vAo, 0.28, 1.0);
  vec3 R = reflect(-V, N);
  float NdotV = clamp(dot(V, N), 0.001, 1.0);
  float rim = pow(1.0 - NdotV, 4.0);
  vec3 env = mix(vec3(0.30, 0.22, 0.17), vec3(0.86, 0.82, 0.74), smoothstep(-0.6, 0.6, R.z));
  if (uHasRoom > 0.5) {
    env = textureLod(uRoomMap, R, clamp(uRoughness * 6.0, 0.0, 5.5)).rgb;
  }

  vec3 color;
  if (uArchEnabled > 0.5) {
    vec3 albedoLin = toLinearSolid(clamp(albedo, 0.0, 1.0));
    vec3 studioEnv = sampleSolidStudioEnv(R, uRoughness, uDusk);
    vec3 envLin = (uHasRoom > 0.5 ? mix(toLinearSolid(env) * 1.15, studioEnv, 0.48) : studioEnv) * uEnvGain;

    vec3 keyDir = normalize(uKeyDir);
    float wrapKey = clamp((dot(N, keyDir) + 0.32) / 1.32, 0.0, 1.0);
    vec3 indirect = mix(vec3(0.62, 0.61, 0.59), vec3(0.19, 0.15, 0.14), uDusk) * uFillColor;
    vec3 glow = vec3(0.56, 0.42, 0.28) * uRoomLight.g * (1.0 + uDusk * 0.92);
    vec3 sky = vec3(0.75, 0.73, 0.68) * uRoomLight.b * (1.0 - 0.92 * uDusk) * uKeyColor;
    vec3 illum = (indirect + glow + sky) * (0.36 + 0.64 * ao) * (0.70 + 0.22 * N.z + 0.36 * wrapKey);
    illum += uBounceColor * smoothstep(0.14, -0.78, N.z) * (0.55 + 0.45 * (1.0 - uDusk));

    vec3 F0 = mix(vec3(0.042), albedoLin, uMetalness);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);
    vec3 H = normalize(keyDir + V);
    float alpha = max(0.05, uRoughness * uRoughness);
    float NdotH = clamp(dot(N, H), 0.0, 1.0);
    float a2 = alpha * alpha;
    float dDen = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159265 * dDen * dDen + 1e-5);
    vec3 specDirect = F * D * 0.20 * clamp(dot(N, keyDir), 0.0, 1.0) * uKeyColor * uSpecGain * (0.4 + 0.6 * ao);

    vec3 diffuse = albedoLin * (1.0 - uMetalness * 0.92) * illum;
    vec3 envSpec = mix(envLin * F * mix(1.0, 0.16, uRoughness * uRoughness), albedoLin * (0.16 * illum + envLin * (0.64 + 0.48 * (1.0 - uRoughness))), uMetalness) * (0.45 + 0.55 * ao);
    color = diffuse + specDirect + envSpec;

    vec3 exposed = max(color, vec3(0.0)) * (uExposure * 1.02);
    exposed *= vec3(1.0 + uWarmth * 0.58, 1.0 + uWarmth * 0.10, 1.0 - uWarmth * 0.58);
    if (uLinearOutput > 0.5 && uReflecting < 0.5) {
      color = exposed;
    } else {
      vec3 filmed = toSrgbSolid(acesFilmSolid(exposed));
      float lum = dot(filmed, vec3(0.2126, 0.7152, 0.0722));
      color = clamp(mix(vec3(lum), filmed, uSaturation), 0.0, 1.0);
    }
  } else {
    vec3 indirect = mix(vec3(0.80, 0.79, 0.78), vec3(0.45, 0.40, 0.39), uDusk);
    vec3 glow = vec3(0.44, 0.38, 0.31) * uRoomLight.g * (1.0 + uDusk * 0.52);
    vec3 sky = vec3(0.56, 0.55, 0.53) * uRoomLight.b * (1.0 - 0.93 * uDusk);
    vec3 illum = (indirect + glow + sky) * (0.50 + 0.50 * ao) * (0.88 + 0.12 * N.z);
    float gloss = 1.0 - uRoughness;
    vec3 dielectric = albedo * illum;
    dielectric = mix(dielectric, env, (0.04 + 0.28 * rim) * gloss * gloss);
    vec3 metallic = albedo * (0.30 + 0.88 * env + 0.24 * rim) * (0.70 + 0.30 * ao);
    color = mix(dielectric, metallic, uMetalness);
    vec3 excess = max(color - 0.816, vec3(0.0));
    color = min(color, vec3(0.816)) + excess / (1.0 + 4.4 * excess);
    color = pow(max(color, vec3(0.0)), vec3(1.028));
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const contactShadowFragmentShader = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
uniform vec4 uMirrorPlane;
uniform float uReflecting;
uniform float uDusk;

void main() {
  float separation = dot(uMirrorPlane, vec4(vWorldPos, 1.0));
  if (uReflecting > 0.5 && separation < 0.014) discard;

  vec2 q = (vUv - 0.5) * 2.0;
  vec2 bodyEdge = max(abs(q) - vec2(0.66, 0.60), 0.0);
  float bodyFade = 1.0 - smoothstep(0.02, 0.38, length(bodyEdge));

  vec2 legPos = abs(q) - vec2(0.76, 0.68);
  float legDot = 1.0 - smoothstep(0.02, 0.15, length(legPos));

  float alpha = clamp(bodyFade * 0.40 + legDot * 0.32, 0.0, 0.64) * mix(1.0, 0.82, uDusk);
  gl_FragColor = vec4(0.045, 0.028, 0.016, alpha);
}
`;

function createFabricMat(
  shared: SharedSceneUniforms,
  tex: TexturePair,
  roomLight: [number, number, number],
  opts: {
    baseColor: [number, number, number];
    sheenColor: [number, number, number];
    tileScale: number;
    normalStrength: number;
    sheenStrength: number;
    sheenPower: number;
    roughness: number;
  },
): T.ShaderMaterial {
  return new T.ShaderMaterial({
    vertexShader: commonVertexShader,
    fragmentShader: fabricFragmentShader,
    uniforms: {
      uColorMap: { value: tex.color },
      uNormalMap: { value: tex.normal },
      uBaseColor: { value: new T.Vector3(...opts.baseColor) },
      uSheenColor: { value: new T.Vector3(...opts.sheenColor) },
      uRoomLight: { value: new T.Vector3(...roomLight) },
      uTileScale: { value: opts.tileScale },
      uNormalStrength: { value: opts.normalStrength },
      uSheenStrength: { value: opts.sheenStrength },
      uSheenPower: { value: opts.sheenPower },
      uRoughness: { value: opts.roughness },
      uDusk: shared.dusk,
      uMirrorPlane: shared.mirrorPlane,
      uReflecting: shared.reflecting,
      uSofaArchSync: { value: 1.0 },
      uArchEnabled: { value: 1.0 },
      uKeyDir: { value: new T.Vector3(0.42, -0.52, 0.74).normalize() },
      uKeyColor: { value: new T.Vector3(1.07, 1.01, 0.92) },
      uFillColor: { value: new T.Vector3(0.93, 0.96, 1.01) },
      uBounceColor: { value: new T.Vector3(0.22, 0.165, 0.11) },
      uExposure: { value: 1.16 },
      uSpecGain: { value: 1.38 },
      uSheenGain: { value: 1.20 },
      uWarmth: { value: 0.038 },
      uSaturation: { value: 1.06 },
      uLinearOutput: { value: 0.0 },
    },
    side: T.FrontSide,
  });
}

function createSolidMat(
  shared: SharedSceneUniforms,
  tex: TexturePair,
  roomLight: [number, number, number],
  opts: {
    baseColor: [number, number, number];
    metalness: number;
    roughness: number;
    useTex: boolean;
  },
): T.ShaderMaterial {
  return new T.ShaderMaterial({
    vertexShader: commonVertexShader,
    fragmentShader: solidFinishFragmentShader,
    uniforms: {
      uColorMap: { value: tex.color },
      uNormalMap: { value: tex.normal },
      uBaseColor: { value: new T.Vector3(...opts.baseColor) },
      uRoomLight: { value: new T.Vector3(...roomLight) },
      uMetalness: { value: opts.metalness },
      uRoughness: { value: opts.roughness },
      uUseTex: { value: opts.useTex ? 1 : 0 },
      uRoomMap: shared.roomMap,
      uHasRoom: shared.hasRoom,
      uDusk: shared.dusk,
      uMirrorPlane: shared.mirrorPlane,
      uReflecting: shared.reflecting,
      uSofaArchSync: { value: 1.0 },
      uArchEnabled: { value: 1.0 },
      uKeyDir: { value: new T.Vector3(0.42, -0.52, 0.74).normalize() },
      uKeyColor: { value: new T.Vector3(1.07, 1.01, 0.92) },
      uFillColor: { value: new T.Vector3(0.93, 0.96, 1.01) },
      uBounceColor: { value: new T.Vector3(0.22, 0.165, 0.11) },
      uExposure: { value: 1.16 },
      uSpecGain: { value: 1.38 },
      uEnvGain: { value: 1.28 },
      uWarmth: { value: 0.038 },
      uSaturation: { value: 1.06 },
      uLinearOutput: { value: 0.0 },
    },
    side: T.FrontSide,
  });
}

export function createSofaMaterials(
  shared: SharedSceneUniforms,
  roomLight: [number, number, number],
): SofaMaterialSet {
  const tex = getSharedTextures();

  // Luminous warm Italian sandstone / ivory-oatmeal bouclé matching the dining chairs & curtains
  const upholstery = createFabricMat(shared, tex.boucle, roomLight, {
    baseColor: [0.955, 0.915, 0.858],
    sheenColor: [1.0, 0.98, 0.945],
    tileScale: 5.4,
    normalStrength: 1.15,
    sheenStrength: 0.28,
    sheenPower: 2.5,
    roughness: 0.86,
  });

  // Self-fabric tailored French-seam piping (nearly identical hue to upholstery, catches delicate highlight)
  const piping = createFabricMat(shared, tex.boucle, roomLight, {
    baseColor: [0.935, 0.892, 0.834],
    sheenColor: [1.0, 0.978, 0.94],
    tileScale: 6.2,
    normalStrength: 0.85,
    sheenStrength: 0.34,
    sheenPower: 2.2,
    roughness: 0.80,
  });

  // Plush brushed-velvet cognac / caramel-sienna pillows with luminous velvety grazing sheen
  const pillowWarm = createFabricMat(shared, tex.velvet, roomLight, {
    baseColor: [0.69, 0.485, 0.35],
    sheenColor: [0.99, 0.83, 0.68],
    tileScale: 2.6,
    normalStrength: 0.85,
    sheenStrength: 0.54,
    sheenPower: 1.95,
    roughness: 0.68,
  });

  // Warm alabaster-ivory chunky bouclé pillow (harmonizes with sandstone, never cold blue-white)
  const pillowIvory = createFabricMat(shared, tex.boucle, roomLight, {
    baseColor: [0.982, 0.958, 0.922],
    sheenColor: [1.0, 0.992, 0.975],
    tileScale: 4.8,
    normalStrength: 1.28,
    sheenStrength: 0.32,
    sheenPower: 2.3,
    roughness: 0.88,
  });

  // Warm taupe-cashmere waffle-knit draped throw blanket with crisp knit relief
  const throwBlanket = createFabricMat(shared, tex.knit, roomLight, {
    baseColor: [0.815, 0.742, 0.665],
    sheenColor: [0.99, 0.945, 0.885],
    tileScale: 3.6,
    normalStrength: 1.48,
    sheenStrength: 0.32,
    sheenPower: 2.3,
    roughness: 0.90,
  });

  // Dark smoked-walnut architectural plinth & tapered legs
  const walnut = createSolidMat(shared, tex.walnut, roomLight, {
    baseColor: [0.27, 0.185, 0.13],
    metalness: 0.02,
    roughness: 0.42,
    useTex: true,
  });

  // Brushed antique-brass leg ferrules
  const brass = createSolidMat(shared, tex.walnut, roomLight, {
    baseColor: [0.82, 0.68, 0.44],
    metalness: 0.86,
    roughness: 0.28,
    useTex: false,
  });

  const shadow = new T.ShaderMaterial({
    vertexShader: commonVertexShader,
    fragmentShader: contactShadowFragmentShader,
    uniforms: {
      uMirrorPlane: shared.mirrorPlane,
      uReflecting: shared.reflecting,
      uDusk: shared.dusk,
    },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const all = [upholstery, piping, pillowWarm, pillowIvory, throwBlanket, walnut, brass, shadow];
  return {
    upholstery,
    piping,
    pillowWarm,
    pillowIvory,
    throwBlanket,
    walnut,
    brass,
    shadow,
    dispose() {
      all.forEach((m) => m.dispose());
    },
  };
}
