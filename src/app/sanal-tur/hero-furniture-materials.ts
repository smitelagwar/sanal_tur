"use client";

import * as T from "three/src/Three.js";
import type { HeroMaterialSlot } from "@/lib/sanal-tur/hero-furniture-geometry";
import type { SharedSceneUniforms } from "./sofa-materials";

type TexPair = { color: T.DataTexture; normal: T.DataTexture };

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

function fbmTile(u: number, v: number, period: number, seed: number): number {
  return (
    0.54 * tileNoise(u, v, period, seed) +
    0.28 * tileNoise(u, v, period * 2, seed + 17) +
    0.18 * tileNoise(u, v, period * 4, seed + 31)
  );
}

function makeTex(data: Uint8Array, size: number): T.DataTexture {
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
      const inv = 1 / Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      data[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  return makeTex(data, size);
}

/**
 * 512x512 Calacatta Gold Italian Marble texture: luminous warm alabaster field
 * crossed by organic cool-taupe mineral veins and delicate warm-gold secondary hairlines.
 */
function createCalacattaMarble(size = 512): TexPair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp1 = fbmTile(u, v, 3, 5.2);
      const warp2 = fbmTile(u + warp1 * 0.28, v + warp1 * 0.22, 6, 19.7);

      // Diagonal flowing Calacatta mineral veins
      const bandA = Math.abs(Math.sin((u * 2.0 + v * 1.4 + warp1 * 1.65 + warp2 * 0.55) * Math.PI));
      const veinPrimary = Math.pow(1 - bandA, 9.5);
      const bandB = Math.abs(Math.sin((u * 3.0 - v * 2.0 + warp2 * 2.1) * Math.PI));
      const veinGold = Math.pow(1 - bandB, 14.0);
      const cloud = fbmTile(u, v, 4, 41.3);

      // Base warm ivory-white Calacatta stone
      let r = 0.945 - cloud * 0.045;
      let g = 0.935 - cloud * 0.048;
      let b = 0.918 - cloud * 0.052;

      // Soft warm-grey stone mineral veins
      r = r * (1 - veinPrimary * 0.34) + 0.56 * (veinPrimary * 0.34);
      g = g * (1 - veinPrimary * 0.35) + 0.54 * (veinPrimary * 0.35);
      b = b * (1 - veinPrimary * 0.34) + 0.52 * (veinPrimary * 0.34);

      // Subtle warm champagne-gold Calacatta Gold hairline veins
      r = r * (1 - veinGold * 0.28) + 0.78 * (veinGold * 0.28);
      g = g * (1 - veinGold * 0.28) + 0.66 * (veinGold * 0.28);
      b = b * (1 - veinGold * 0.28) + 0.46 * (veinGold * 0.28);

      const h = 0.85 - veinPrimary * 0.14 - veinGold * 0.08 + (cloud - 0.5) * 0.06;
      height[y * size + x] = h;

      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      color[o + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      color[o + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      color[o + 3] = 255;
    }
  }

  return {
    color: makeTex(color, size),
    normal: heightToNormal(height, size, 0.8),
  };
}

function createWoodGrain(size = 256, warmOak = false): TexPair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Fine straight quarter-sawn architectural veneer grain (subtle cathedral drift, zero zebra stripes)
      const drift = fbmTile(u, v, 3, warmOak ? 61.3 : 73.9) * 0.045;
      const band = Math.sin((v * 14 + drift * 8) * Math.PI * 2) * 0.5 + 0.5;
      const streak = tileNoise(u, v, 32, warmOak ? 47.2 : 91.5);
      const pore = tileNoise(u * 0.5, v * 2.0, 96, warmOak ? 12.1 : 84.2);
      const h = 0.45 * band + 0.30 * streak + 0.25 * pore;
      height[y * size + x] = h;

      const contrast = warmOak ? 0.11 : 0.14;
      const tone = 0.89 + contrast * (band - 0.45) + (streak - 0.5) * 0.06 - (1 - pore) * 0.045;
      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, Math.max(0, tone * (warmOak ? 1.03 : 1.04))) * 255);
      color[o + 1] = Math.round(Math.min(1, Math.max(0, tone * (warmOak ? 0.98 : 0.95))) * 255);
      color[o + 2] = Math.round(Math.min(1, Math.max(0, tone * (warmOak ? 0.90 : 0.86))) * 255);
      color[o + 3] = 255;
    }
  }

  return {
    color: makeTex(color, size),
    normal: heightToNormal(height, size, 0.72),
  };
}

function createFineFabric(size = 256, velvet = false): TexPair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);
  const threads = velvet ? 128 : 72;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let h: number;
      if (velvet) {
        const nap = fbmTile(u, v * 0.8, 4, 29.1);
        const pile = tileNoise(u, v, threads, 33.4);
        h = 0.52 * nap + 0.48 * pile;
      } else {
        const gx = u * threads;
        const gy = v * threads;
        const fx = gx - Math.floor(gx);
        const fy = gy - Math.floor(gy);
        const over = ((Math.floor(gx) + Math.floor(gy)) & 1) === 0;
        const wx = Math.sin(fx * Math.PI);
        const wy = Math.sin(fy * Math.PI);
        const weave = over ? Math.max(wx, wy * 0.45) : Math.max(wy, wx * 0.45);
        const knot = tileNoise(u, v, 96, 14.2);
        h = 0.62 * weave + 0.38 * knot;
      }
      height[y * size + x] = h;
      const shade = velvet ? 0.90 + 0.14 * h : 0.91 + 0.12 * h;
      const cav = 0.82 + 0.18 * h;
      const o = (y * size + x) * 4;
      color[o] = Math.round(Math.min(1, shade * 1.01) * 255);
      color[o + 1] = Math.round(Math.min(1, shade) * 255);
      color[o + 2] = Math.round(Math.min(1, shade * 0.98) * 255);
      color[o + 3] = Math.round(Math.min(1, cav) * 255);
    }
  }

  return {
    color: makeTex(color, size),
    normal: heightToNormal(height, size, velvet ? 1.4 : 2.1),
  };
}

function createPagesTexture(size = 128): TexPair {
  const height = new Float32Array(size * size);
  const color = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const sheetLine = 0.5 + 0.5 * Math.sin(v * Math.PI * 64);
    for (let x = 0; x < size; x++) {
      const n = tileNoise(x / size, v, 32, 91.2);
      const h = 0.7 * sheetLine + 0.3 * n;
      height[y * size + x] = h;
      const tone = 0.86 + 0.14 * h;
      const o = (y * size + x) * 4;
      color[o] = Math.round(tone * 250);
      color[o + 1] = Math.round(tone * 244);
      color[o + 2] = Math.round(tone * 232);
      color[o + 3] = 255;
    }
  }
  return {
    color: makeTex(color, size),
    normal: heightToNormal(height, size, 1.8),
  };
}

let cachedTex: {
  marble: TexPair;
  walnut: TexPair;
  oak: TexPair;
  boucle: TexPair;
  velvet: TexPair;
  pages: TexPair;
} | null = null;

function getHeroTextures() {
  if (!cachedTex) {
    cachedTex = {
      marble: createCalacattaMarble(512),
      walnut: createWoodGrain(256, false),
      oak: createWoodGrain(256, true),
      boucle: createFineFabric(256, false),
      velvet: createFineFabric(256, true),
      pages: createPagesTexture(128),
    };
  }
  return cachedTex;
}

const HERO_VERT = /* glsl */ `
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
 * Unified Studio PBR Fragment Shader for all Sculpted Hero Furniture:
 *  - Linear-space Cook-Torrance GGX specular + Clearcoat (marble/lacquer/ceramic)
 *  - Charlie / Velvet grazing sheen (bouclé chairs, pleated velvet poufs, linen books)
 *  - Warm subsurface / emissive self-illumination (glowing pleated linen lampshades & opal bulbs)
 *  - Synced automatically with `archviz-realism.ts` (`uSofaArchSync`), `dusk`, `uRoomMap`, and planar mirrors!
 */
const HERO_FRAG = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vAo;

uniform sampler2D uColorMap;
uniform sampler2D uNormalMap;
uniform samplerCube uRoomMap;
uniform float uHasRoom;
uniform float uUseTex;
uniform float uTileScale;
uniform float uNormalStrength;

uniform vec3 uBaseColor;
uniform vec3 uSheenColor;
uniform vec3 uEmissiveColor;
uniform vec3 uRoomLight;

uniform float uMetalness;
uniform float uRoughness;
uniform float uClearcoat;
uniform float uSheenStrength;
uniform float uEmissiveDay;
uniform float uEmissiveNight;
uniform float uTranslucency;
uniform float uOpacity;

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
uniform float uEnvGain;
uniform float uSheenGain;
uniform float uWarmth;
uniform float uSaturation;
uniform float uLinearOutput;

vec3 toLinearHero(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSrgbHero(vec3 lin) {
  return pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
}

vec3 acesFilmHero(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 sampleHeroStudioEnv(vec3 R, float rough, float duskAmt) {
  vec3 floorCol = mix(vec3(0.11, 0.072, 0.040), vec3(0.038, 0.024, 0.014), duskAmt);
  vec3 wallCol  = mix(vec3(0.58, 0.54, 0.48),   vec3(0.16, 0.12, 0.088), duskAmt);
  vec3 ceilCol  = mix(vec3(0.95, 0.92, 0.87),   vec3(0.32, 0.23, 0.15), duskAmt);
  vec3 env = mix(floorCol, wallCol, smoothstep(-0.42, 0.14, R.z));
  env = mix(env, ceilCol, smoothstep(0.14, 0.76, R.z));
  float winSpot = pow(clamp(dot(R, normalize(uKeyDir)), 0.0, 1.0), mix(44.0, 3.8, rough));
  env += mix(vec3(2.45, 2.30, 2.08), vec3(0.62, 0.42, 0.24), duskAmt) * winSpot * mix(1.06, 0.22, rough);
  float ceilLamp = pow(clamp(R.z, 0.0, 1.0), mix(30.0, 4.0, rough));
  env += mix(vec3(0.54, 0.48, 0.40), vec3(1.58, 1.10, 0.58), duskAmt) * ceilLamp * mix(0.84, 0.24, rough);
  float contrastBand = 1.0 - 0.36 * exp(-16.0 * R.z * R.z) * (1.0 - rough * 0.72);
  return env * contrastBand;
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

float ggxD(float NdotH, float alpha) {
  float a2 = alpha * alpha;
  float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / (3.14159265 * d * d + 1e-5);
}

void main() {
  float separation = dot(uMirrorPlane, vec4(vWorldPos, 1.0));
  if (uReflecting > 0.5 && separation < 0.014) discard;

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 Ngeom = normalize(vNormal);
  if (dot(Ngeom, V) < 0.0) Ngeom = -Ngeom;

  vec2 uvTiled = vUv * uTileScale;
  vec3 albedoSrgb = uBaseColor;
  float texCav = 1.0;
  vec3 N = Ngeom;

  if (uUseTex > 0.5) {
    vec4 tex = texture2D(uColorMap, uvTiled);
    albedoSrgb *= tex.rgb;
    texCav = tex.a;
    if (uNormalStrength > 0.01) {
      vec3 mapN = texture2D(uNormalMap, uvTiled).xyz * 2.0 - 1.0;
      float fp = max(length(dFdx(uvTiled)), length(dFdy(uvTiled)));
      float fade = 1.0 - smoothstep(0.05, 0.30, fp);
      mat3 TBN = cotangentFrame(Ngeom, -V, uvTiled);
      N = normalize(TBN * vec3(mapN.xy * uNormalStrength * (0.25 + 0.75 * fade), 1.0));
    }
  }

  float ao = clamp(vAo * mix(0.90, 1.0, texCav), 0.26, 1.0);
  vec3 L = normalize(uKeyDir);
  vec3 Lfill = normalize(vec3(-L.x, -L.y, 0.58));
  float hemi = 0.74 + 0.26 * N.z;
  float wrapKey = clamp((dot(N, L) + 0.32) / 1.32, 0.0, 1.0);
  float wrapFill = clamp((dot(N, Lfill) + 0.42) / 1.42, 0.0, 1.0);
  float floorBounceMask = smoothstep(0.16, -0.75, N.z);
  vec3 R = reflect(-V, N);
  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float fresnel = pow(1.0 - NdotV, 4.2);

  vec3 env = mix(vec3(0.32, 0.24, 0.18), vec3(0.92, 0.90, 0.85), smoothstep(-0.5, 0.65, R.z));
  if (uHasRoom > 0.5) {
    env = textureLod(uRoomMap, R, clamp(uRoughness * 6.0, 0.0, 5.5)).rgb;
  }

  float emStrength = mix(uEmissiveDay, uEmissiveNight, uDusk);
  vec3 color;

  if (uArchEnabled > 0.5) {
    // TRUE LINEAR-SPACE PBR SHADING (unified with room shell & sofas!)
    vec3 albedoLin = toLinearHero(clamp(albedoSrgb, 0.0, 1.0));
    vec3 sheenLin = toLinearHero(uSheenColor);
    vec3 emissiveLin = toLinearHero(uEmissiveColor);

    vec3 bounceAo = mix(albedoLin * 1.32, vec3(1.0), smoothstep(0.24, 0.90, ao));
    vec3 richAlbedo = albedoLin * mix(vec3(0.46 + 0.54 * ao), bounceAo * (0.58 + 0.42 * ao), 0.52);

    float roomAo = clamp(uRoomLight.r, 0.46, 0.96);
    float baseShade = 0.38 + 0.62 * pow(roomAo, 1.15);
    vec3 indirect = mix(vec3(0.64, 0.63, 0.61), vec3(0.19, 0.155, 0.145), uDusk) * uFillColor;
    vec3 glow = vec3(0.58, 0.43, 0.28) * uRoomLight.g * (1.0 + uDusk * 0.95);
    vec3 sky = vec3(0.78, 0.755, 0.70) * uRoomLight.b * (1.0 - 0.92 * uDusk) * uKeyColor;
    vec3 roomIrr = (indirect + glow + sky) * baseShade;

    vec3 floorBounce = uBounceColor * floorBounceMask * (0.60 + 0.40 * (1.0 - uDusk));
    vec3 diffuse = richAlbedo * (1.0 - uMetalness * 0.92) * (
      roomIrr * (hemi * 0.60 + wrapKey * mix(0.56, 0.30, uDusk) + wrapFill * 0.20) + floorBounce
    );

    vec3 studioEnv = sampleHeroStudioEnv(R, uRoughness, uDusk);
    vec3 envLin = (uHasRoom > 0.5 ? mix(toLinearHero(env) * 1.15, studioEnv, 0.48) : studioEnv) * uEnvGain;

    vec3 H = normalize(L + V);
    float NdotH = clamp(dot(N, H), 0.0, 1.0);
    float alpha = max(0.05, uRoughness * uRoughness);
    float D = ggxD(NdotH, alpha);
    vec3 F0 = mix(vec3(0.042), richAlbedo, uMetalness);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);
    vec3 specDirect = F * D * 0.22 * clamp(dot(N, L), 0.0, 1.0) * uKeyColor * uSpecGain * (0.40 + 0.60 * ao);
    vec3 specEnv = mix(
      envLin * F * mix(1.0, 0.14, uRoughness * uRoughness),
      richAlbedo * (0.14 * roomIrr + envLin * (0.64 + 0.50 * (1.0 - uRoughness))),
      uMetalness
    ) * (0.42 + 0.58 * ao);

    vec3 coat = vec3(0.0);
    if (uClearcoat > 0.01) {
      float Dcoat = ggxD(NdotH, 0.065);
      float Fcoat = 0.04 + 0.96 * pow(1.0 - NdotV, 5.0);
      vec3 coatEnv = sampleHeroStudioEnv(R, 0.06, uDusk) * uEnvGain;
      coat = (coatEnv * Fcoat * 0.72 + uKeyColor * Dcoat * 0.085 * clamp(dot(N, L), 0.0, 1.0) * uSpecGain) * uClearcoat * (0.48 + 0.52 * ao);
    }

    vec3 sheen = vec3(0.0);
    if (uSheenStrength > 0.01) {
      float graz = pow(1.0 - NdotV, 2.35);
      sheen = sheenLin * roomIrr * graz * uSheenStrength * uSheenGain * (0.40 + 0.60 * ao) * 0.65;
    }

    // Backlit window daylight translucency (sheer curtains, voile drapes, pleated lampshades)
    vec3 transTerm = vec3(0.0);
    if (uTranslucency > 0.01) {
      float backLight = pow(clamp(dot(-V, L), 0.0, 1.0), 1.8) * 0.55 + 0.45;
      vec3 dayPass = mix(vec3(1.18, 1.12, 1.02), vec3(0.32, 0.24, 0.18), uDusk) * uKeyColor;
      transTerm = richAlbedo * dayPass * uTranslucency * backLight * (0.55 + 0.45 * uRoomLight.b);
    }

    // True linear HDR emissive (glows past 1.0 in HalfFloat HDR for selective optical bloom!)
    vec3 emissive = emissiveLin * emStrength * (0.82 + 0.24 * (1.0 - NdotV * 0.45));

    color = diffuse + specDirect + specEnv + coat + sheen + transTerm + emissive;

    vec3 exposed = max(color, vec3(0.0)) * (uExposure * 1.02);
    exposed *= vec3(1.0 + uWarmth * 0.58, 1.0 + uWarmth * 0.10, 1.0 - uWarmth * 0.58);
    if (uLinearOutput > 0.5 && uReflecting < 0.5) {
      color = exposed;
    } else {
      vec3 filmed = toSrgbHero(acesFilmHero(exposed));
      if (emStrength > 0.55) {
        filmed = max(filmed, clamp(uEmissiveColor * min(1.0, 0.90 + emStrength * 0.08), 0.0, 1.0));
      }
      float lum = dot(filmed, vec3(0.2126, 0.7152, 0.0722));
      color = clamp(mix(vec3(lum), filmed, uSaturation), 0.0, 1.0);
    }
  } else {
    // Legacy Orijinal preset
    vec3 bounceAo = mix(albedoSrgb * albedoSrgb * 1.10, vec3(1.0), smoothstep(0.28, 0.92, ao));
    vec3 richAlbedo = albedoSrgb * mix(vec3(0.58 + 0.42 * ao), bounceAo * (0.68 + 0.32 * ao), 0.55);
    float roomAo = clamp(uRoomLight.r, 0.48, 0.96);
    float baseShade = 0.55 + 0.45 * pow(roomAo, 1.05);
    vec3 indirect = mix(vec3(0.86, 0.85, 0.835), vec3(0.46, 0.41, 0.395), uDusk);
    vec3 glow = vec3(0.48, 0.41, 0.335) * uRoomLight.g * (1.0 + uDusk * 0.65);
    vec3 sky = vec3(0.62, 0.61, 0.585) * uRoomLight.b * (1.0 - 0.92 * uDusk);
    vec3 roomIrr = (indirect + glow + sky) * baseShade;
    vec3 diffuse = richAlbedo * (1.0 - uMetalness) * (roomIrr * (hemi * 0.64 + wrapKey * mix(0.54, 0.34, uDusk) + wrapFill * 0.16));
    vec3 emissive = uEmissiveColor * emStrength * 0.65;
    color = diffuse + env * fresnel * (1.0 - uRoughness * 0.65) * 0.35 + emissive;
    vec3 excess = max(color - 0.82, vec3(0.0));
    color = min(color, vec3(0.82)) + excess / (1.0 + 4.2 * excess);
    color = pow(max(color, vec3(0.0)), vec3(1.028));
  }

  gl_FragColor = vec4(color, uOpacity);
}
`;

export type MajorMaterialSlot =
  | HeroMaterialSlot
  | "bedHeadboard"
  | "bedSheet"
  | "duvetLinen"
  | "bedThrow"
  | "curtainSheer"
  | "curtainDrape"
  | "curtainTrack"
  | "inoxDark"
  | "inoxBrushed"
  | "matteLacquer"
  | "warmLacquer"
  | "darkOak"
  | "oledGlass"
  | "ledStrip"
  | "mirrorGlass"
  | "travertineStone";

function makeHeroMat(
  shared: SharedSceneUniforms,
  roomLight: [number, number, number],
  opts: {
    tex?: TexPair;
    tileScale?: number;
    normalStrength?: number;
    baseColor: [number, number, number];
    sheenColor?: [number, number, number];
    emissiveColor?: [number, number, number];
    metalness?: number;
    roughness: number;
    clearcoat?: number;
    sheenStrength?: number;
    emissiveDay?: number;
    emissiveNight?: number;
    translucency?: number;
    opacity?: number;
    doubleSided?: boolean;
  },
): T.ShaderMaterial {
  const tex = opts.tex ?? getHeroTextures().boucle;
  const opacity = opts.opacity ?? 1.0;
  const isTransparent = opacity < 0.995;
  return new T.ShaderMaterial({
    vertexShader: HERO_VERT,
    fragmentShader: HERO_FRAG,
    uniforms: {
      uColorMap: { value: tex.color },
      uNormalMap: { value: tex.normal },
      uRoomMap: shared.roomMap,
      uHasRoom: shared.hasRoom,
      uUseTex: { value: opts.tex ? 1.0 : 0.0 },
      uTileScale: { value: opts.tileScale ?? 1.0 },
      uNormalStrength: { value: opts.normalStrength ?? 0.0 },
      uBaseColor: { value: new T.Vector3(...opts.baseColor) },
      uSheenColor: { value: new T.Vector3(...(opts.sheenColor ?? [1, 0.98, 0.95])) },
      uEmissiveColor: { value: new T.Vector3(...(opts.emissiveColor ?? [1, 0.88, 0.70])) },
      uRoomLight: { value: new T.Vector3(...roomLight) },
      uMetalness: { value: opts.metalness ?? 0.0 },
      uRoughness: { value: opts.roughness },
      uClearcoat: { value: opts.clearcoat ?? 0.0 },
      uSheenStrength: { value: opts.sheenStrength ?? 0.0 },
      uEmissiveDay: { value: opts.emissiveDay ?? 0.0 },
      uEmissiveNight: { value: opts.emissiveNight ?? 0.0 },
      uTranslucency: { value: opts.translucency ?? 0.0 },
      uOpacity: { value: opacity },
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
      uSheenGain: { value: 1.20 },
      uWarmth: { value: 0.038 },
      uSaturation: { value: 1.06 },
      uLinearOutput: { value: 0.0 },
    },
    side: opts.doubleSided ? T.DoubleSide : T.FrontSide,
    transparent: isTransparent,
    depthWrite: !isTransparent,
  });
}

export type HeroMaterialSet = {
  get: (slot: MajorMaterialSlot) => T.ShaderMaterial;
  dispose: () => void;
};

export function createHeroMaterialSet(
  shared: SharedSceneUniforms,
  roomLight: [number, number, number],
): HeroMaterialSet {
  const created = new Map<MajorMaterialSlot, T.ShaderMaterial>();

  function buildSlot(slot: MajorMaterialSlot): T.ShaderMaterial {
    const tex = getHeroTextures();
    switch (slot) {
      case "boucle":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 4.5,
          normalStrength: 1.05,
          baseColor: [0.95, 0.915, 0.86],
          sheenColor: [1.0, 0.98, 0.945],
          roughness: 0.86,
          sheenStrength: 0.30,
        });
      case "piping":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 5.5,
          normalStrength: 0.75,
          baseColor: [0.91, 0.865, 0.805],
          sheenColor: [1.0, 0.975, 0.935],
          roughness: 0.80,
          sheenStrength: 0.34,
        });
      case "velvet":
        return makeHeroMat(shared, roomLight, {
          tex: tex.velvet,
          tileScale: 2.6,
          normalStrength: 0.90,
          baseColor: [0.64, 0.34, 0.20],
          sheenColor: [0.95, 0.72, 0.54],
          roughness: 0.68,
          sheenStrength: 0.56,
        });
      case "marble":
        return makeHeroMat(shared, roomLight, {
          tex: tex.marble,
          tileScale: 1.15,
          normalStrength: 0.30,
          baseColor: [0.98, 0.975, 0.965],
          roughness: 0.18,
          clearcoat: 0.94,
        });
      case "walnut":
        return makeHeroMat(shared, roomLight, {
          tex: tex.walnut,
          tileScale: 2.2,
          normalStrength: 0.72,
          baseColor: [0.32, 0.22, 0.155],
          roughness: 0.38,
          clearcoat: 0.42,
        });
      case "oak":
        return makeHeroMat(shared, roomLight, {
          tex: tex.oak,
          tileScale: 2.0,
          normalStrength: 0.68,
          baseColor: [0.71, 0.57, 0.42],
          roughness: 0.42,
          clearcoat: 0.34,
        });
      case "darkOak":
        return makeHeroMat(shared, roomLight, {
          tex: tex.walnut,
          tileScale: 2.4,
          normalStrength: 0.78,
          baseColor: [0.46, 0.34, 0.24],
          roughness: 0.40,
          clearcoat: 0.36,
        });
      case "brass":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.85, 0.74, 0.52],
          metalness: 0.88,
          roughness: 0.24,
          clearcoat: 0.26,
        });
      case "ceramic":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.95, 0.94, 0.915],
          roughness: 0.18,
          clearcoat: 0.82,
        });
      case "lampShade":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 3.8,
          normalStrength: 0.55,
          baseColor: [0.96, 0.935, 0.885],
          sheenColor: [1.0, 0.96, 0.88],
          emissiveColor: [1.0, 0.86, 0.64],
          roughness: 0.84,
          sheenStrength: 0.26,
          emissiveDay: 0.26,
          emissiveNight: 1.35,
          translucency: 0.35,
          doubleSided: true,
        });
      case "lampCore":
        return makeHeroMat(shared, roomLight, {
          baseColor: [1.0, 0.96, 0.88],
          emissiveColor: [1.0, 0.89, 0.68],
          roughness: 0.15,
          emissiveDay: 1.45,
          emissiveNight: 2.85,
        });
      case "bookCoverA":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 6.0,
          normalStrength: 0.60,
          baseColor: [0.84, 0.80, 0.74],
          sheenColor: [0.96, 0.94, 0.90],
          roughness: 0.78,
          sheenStrength: 0.18,
        });
      case "bookCoverB":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 6.0,
          normalStrength: 0.60,
          baseColor: [0.76, 0.44, 0.30],
          sheenColor: [0.96, 0.78, 0.66],
          roughness: 0.72,
          sheenStrength: 0.22,
        });
      case "bookPages":
        return makeHeroMat(shared, roomLight, {
          tex: tex.pages,
          tileScale: 1.5,
          normalStrength: 0.75,
          baseColor: [0.96, 0.94, 0.89],
          roughness: 0.92,
        });
      // ---- New Architectural Major Furniture Slots ----
      case "bedHeadboard":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 4.8,
          normalStrength: 1.12,
          baseColor: [0.86, 0.815, 0.755],
          sheenColor: [0.99, 0.965, 0.92],
          roughness: 0.85,
          sheenStrength: 0.34,
        });
      case "bedSheet":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 7.5,
          normalStrength: 0.48,
          baseColor: [0.975, 0.962, 0.938],
          sheenColor: [1.0, 0.995, 0.98],
          roughness: 0.84,
          sheenStrength: 0.24,
        });
      case "duvetLinen":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 5.8,
          normalStrength: 0.82,
          baseColor: [0.935, 0.905, 0.855],
          sheenColor: [1.0, 0.98, 0.945],
          roughness: 0.87,
          sheenStrength: 0.32,
        });
      case "bedThrow":
        return makeHeroMat(shared, roomLight, {
          tex: tex.velvet,
          tileScale: 3.4,
          normalStrength: 1.25,
          baseColor: [0.68, 0.56, 0.455],
          sheenColor: [0.96, 0.87, 0.77],
          roughness: 0.82,
          sheenStrength: 0.46,
        });
      case "curtainSheer":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 8.5,
          normalStrength: 0.35,
          baseColor: [0.985, 0.975, 0.955],
          sheenColor: [1.0, 0.99, 0.96],
          roughness: 0.88,
          sheenStrength: 0.28,
          translucency: 0.72,
          opacity: 0.76,
          doubleSided: true,
        });
      case "curtainDrape":
        return makeHeroMat(shared, roomLight, {
          tex: tex.boucle,
          tileScale: 5.2,
          normalStrength: 0.92,
          baseColor: [0.855, 0.82, 0.765],
          sheenColor: [0.99, 0.96, 0.91],
          roughness: 0.88,
          sheenStrength: 0.38,
          translucency: 0.22,
          doubleSided: true,
        });
      case "curtainTrack":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.22, 0.22, 0.23],
          metalness: 0.78,
          roughness: 0.34,
        });
      case "inoxDark":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.26, 0.27, 0.29],
          metalness: 0.84,
          roughness: 0.28,
          clearcoat: 0.24,
        });
      case "inoxBrushed":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.76, 0.77, 0.79],
          metalness: 0.88,
          roughness: 0.24,
          clearcoat: 0.22,
        });
      case "matteLacquer":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.935, 0.922, 0.895],
          roughness: 0.34,
          clearcoat: 0.36,
        });
      case "warmLacquer":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.83, 0.795, 0.745],
          roughness: 0.38,
          clearcoat: 0.30,
        });
      case "oledGlass":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.045, 0.048, 0.055],
          metalness: 0.14,
          roughness: 0.06,
          clearcoat: 1.0,
        });
      case "ledStrip":
        return makeHeroMat(shared, roomLight, {
          baseColor: [1.0, 0.92, 0.76],
          emissiveColor: [1.0, 0.82, 0.54],
          roughness: 0.2,
          emissiveDay: 1.15,
          emissiveNight: 2.75,
        });
      case "mirrorGlass":
        return makeHeroMat(shared, roomLight, {
          baseColor: [0.86, 0.89, 0.90],
          metalness: 0.92,
          roughness: 0.05,
          clearcoat: 1.0,
        });
      case "travertineStone":
        return makeHeroMat(shared, roomLight, {
          tex: tex.marble,
          tileScale: 1.4,
          normalStrength: 0.42,
          baseColor: [0.89, 0.855, 0.795],
          roughness: 0.32,
          clearcoat: 0.46,
        });
    }
  }

  return {
    get(slot: MajorMaterialSlot) {
      let mat = created.get(slot);
      if (!mat) {
        mat = buildSlot(slot);
        created.set(slot, mat);
      }
      return mat;
    },
    dispose() {
      for (const m of created.values()) m.dispose();
      created.clear();
    },
  };
}
