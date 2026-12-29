import type { RenderLookPreset } from "./pano-walk";

export type ArchvizShaderProfile = {
  preset: RenderLookPreset;
  /** 1 = full ArchViz PBR shader active, 0 = raw legacy surface.ts shader */
  enabled: number;
  /** Normalized directional window sunlight vector (CAD Z-up) */
  keyDir: [number, number, number];
  /** Warm directional key light RGB */
  keyColor: [number, number, number];
  /** Cool-neutral ambient/sky fill tint RGB */
  fillColor: [number, number, number];
  /** Warm oak floor upward bounce tint RGB */
  bounceColor: [number, number, number];
  /** Global exposure multiplier before ACES Filmic tone mapping */
  exposure: number;
  /** Ambient occlusion exponent (higher = deeper architectural crevices) */
  aoPower: number;
  /** GGX microfacet specular multiplier */
  specGain: number;
  /** Environment reflection & studio softbox intensity multiplier */
  envGain: number;
  /** Charlie / Velvet fabric grazing sheen multiplier */
  sheenGain: number;
  /** Grounded floor contact shadow opacity multiplier */
  contactShadowOpacity: number;
  /** Architectural warmth tint shift (-0.08 cool .. +0.12 golden) */
  warmth: number;
  /** Vibrance / saturation balance (1.0 = natural) */
  saturation: number;
};

export const ARCHVIZ_PROFILES: Record<RenderLookPreset, ArchvizShaderProfile> = {
  render: {
    preset: "render",
    enabled: 1,
    keyDir: [0.42, -0.52, 0.74],
    keyColor: [1.07, 1.01, 0.92],
    fillColor: [0.93, 0.96, 1.01],
    bounceColor: [0.22, 0.165, 0.11],
    exposure: 1.16,
    aoPower: 1.40,
    specGain: 1.38,
    envGain: 1.28,
    sheenGain: 1.20,
    contactShadowOpacity: 1.06,
    warmth: 0.038,
    saturation: 1.06,
  },
  daylight: {
    preset: "daylight",
    enabled: 1,
    keyDir: [0.34, -0.44, 0.83],
    keyColor: [1.02, 1.02, 1.03],
    fillColor: [0.95, 0.98, 1.04],
    bounceColor: [0.17, 0.155, 0.13],
    exposure: 1.21,
    aoPower: 1.30,
    specGain: 1.28,
    envGain: 1.26,
    sheenGain: 1.08,
    contactShadowOpacity: 0.95,
    warmth: -0.018,
    saturation: 1.04,
  },
  golden: {
    preset: "golden",
    enabled: 1,
    keyDir: [0.64, -0.58, 0.50],
    keyColor: [1.26, 0.92, 0.63],
    fillColor: [0.84, 0.89, 0.99],
    bounceColor: [0.32, 0.195, 0.105],
    exposure: 1.12,
    aoPower: 1.48,
    specGain: 1.44,
    envGain: 1.24,
    sheenGain: 1.26,
    contactShadowOpacity: 1.14,
    warmth: 0.115,
    saturation: 1.10,
  },
  original: {
    preset: "original",
    enabled: 0,
    keyDir: [0.38, -0.48, 0.79],
    keyColor: [1.0, 1.0, 1.0],
    fillColor: [1.0, 1.0, 1.0],
    bounceColor: [0.0, 0.0, 0.0],
    exposure: 1.0,
    aoPower: 1.23,
    specGain: 0.0,
    envGain: 1.0,
    sheenGain: 0.0,
    contactShadowOpacity: 0.0,
    warmth: 0.0,
    saturation: 1.0,
  },
};

export function getArchvizProfile(preset: RenderLookPreset): ArchvizShaderProfile {
  return ARCHVIZ_PROFILES[preset] ?? ARCHVIZ_PROFILES.render;
}

export type FloorPieceLike = {
  id: string;
  unit: number;
  label: string;
  mode: string;
  center: readonly [number, number, number] | number[];
  size: readonly [number, number, number] | number[];
};

export type ContactShadowSpec = {
  pieceId: string;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  yawRad: number;
  /** 0 = soft rounded rectangular shadow with subtle leg/corner darkening, 1 = radial oval shadow */
  shape: 0 | 1;
  /** Base shadow density (0.20 .. 0.56) */
  strength: number;
};

const ROUND_SHADOW_RE =
  /sehpa|puf|saksı|bitki|sandalye|koltuk|klozet|tuvalet|balkon masası/i;

const SKIP_SHADOW_RE =
  /kanepe|halı|yolluk|paspas|duş takımı|alaturka|aynalı anahtarlık/i;

const HEAVY_BASE_RE =
  /yatak|gardırop|dolap|vestiyer|tezgâh|buzdolabı|makine|ünitesi|komodin|makyaj|masa/i;

/**
 * Computes grounded contact shadow footprints for all floor-standing furniture pieces
 * in a unit (excluding `Kanepe`, which already has its own sculpted shadow in `sofas.ts`,
 * and thin rugs/mats). Automatically lifts shadows slightly when resting on a rug so
 * coplanar Z-fighting never occurs.
 */
export function computeFurnitureContactShadowSpecs(params: {
  pieces: readonly FloorPieceLike[];
  unit: number;
  getMove: (piece: FloorPieceLike) => readonly [number, number, number, number];
  isDeleted?: (piece: FloorPieceLike) => boolean;
}): ContactShadowSpec[] {
  const { pieces, unit, getMove, isDeleted } = params;

  const rugs: Array<{ x: number; y: number; hw: number; hd: number; topZ: number }> = [];
  for (const p of pieces) {
    if (p.unit !== unit || p.mode !== "rug") continue;
    if (isDeleted?.(p)) continue;
    const m = getMove(p);
    if (m[0] === 0 && m[1] === 0 && m[2] === 0 && m[3] === 0) continue;
    const rad = (m[3] * Math.PI) / 180;
    const swapped = Math.abs(Math.sin(rad)) > 0.707;
    const hw = (swapped ? p.size[1] : p.size[0]) * 0.5;
    const hd = (swapped ? p.size[0] : p.size[1]) * 0.5;
    rugs.push({
      x: m[0],
      y: m[1],
      hw,
      hd,
      topZ: m[2] + p.size[2] * 0.5,
    });
  }

  const specs: ContactShadowSpec[] = [];
  for (const p of pieces) {
    if (p.unit !== unit || p.mode !== "floor") continue;
    if (SKIP_SHADOW_RE.test(p.label)) continue;
    if (isDeleted?.(p)) continue;

    const m = getMove(p);
    if (m[0] === 0 && m[1] === 0 && m[2] === 0 && m[3] === 0) continue;

    const w = Math.max(0.24, p.size[0]);
    const d = Math.max(0.24, p.size[1]);
    const h = p.size[2];
    if (h < 0.14) continue;

    // Only ground pieces whose bottom is actually near the floor (<= 0.16m above finished floor)
    const bottomZ = m[2] - h * 0.5;
    if (bottomZ > 0.18 || bottomZ < -0.15) continue;

    let z = 0.0148;
    for (const r of rugs) {
      if (
        Math.abs(m[0] - r.x) <= r.hw + w * 0.25 &&
        Math.abs(m[1] - r.y) <= r.hd + d * 0.25
      ) {
        z = Math.max(z, Math.min(0.036, r.topZ + 0.0032));
      }
    }

    const isRound = ROUND_SHADOW_RE.test(p.label);
    const isHeavy = HEAVY_BASE_RE.test(p.label);
    const spread = isRound ? 1.24 : 1.16;

    // Dining chairs & small stools get lighter ambient occlusion shadows; beds/tables/cabinets get richer grounding
    const strength = isHeavy ? 0.44 : isRound ? 0.34 : 0.38;

    specs.push({
      pieceId: p.id,
      x: m[0],
      y: m[1],
      z,
      width: w * spread,
      depth: d * spread,
      yawRad: (m[3] * Math.PI) / 180,
      shape: isRound ? 1 : 0,
      strength,
    });
  }

  return specs;
}

export type GlbArchvizMaterialClass =
  | "marble"
  | "wood"
  | "fabric"
  | "metal-brass"
  | "metal-steel"
  | "metal-dark"
  | "ceramic"
  | "glass"
  | "foliage"
  | "plaster"
  | "lacquer";

export type GlbArchvizMaterialTuning = {
  materialClass: GlbArchvizMaterialClass;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
  bumpScale: number;
  bumpKind: "none" | "wood" | "fabric" | "stone" | "plaster" | "brushed";
  clearcoat: number;
  clearcoatRoughness: number;
  sheen: number;
  sheenRoughness: number;
};

/**
 * Universal ArchViz PBR material classifier for ANY `glb-scene-v1` TourPack.
 * Calibrates realistic roughness, metalness, clearcoat, fabric sheen, environment
 * reflection intensity, and procedural micro-bump type from mesh/material names.
 */
export function classifyGlbArchvizMaterial(params: {
  meshName?: string;
  materialName?: string;
  colorHex?: number;
  roughness?: number;
  metalness?: number;
  transparent?: boolean;
  opacity?: number;
}): GlbArchvizMaterialTuning {
  const hay = `${params.meshName ?? ""} ${params.materialName ?? ""}`
    .toLocaleLowerCase("tr-TR")
    .trim();

  if (
    params.transparent ||
    (typeof params.opacity === "number" && params.opacity < 0.92) ||
    /\b(cam|glass|window|pencere|dusakabin|mirror|ayna)\b/.test(hay)
  ) {
    return {
      materialClass: "glass",
      roughness: 0.06,
      metalness: 0.08,
      envMapIntensity: 1.55,
      bumpScale: 0,
      bumpKind: "none",
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  if (/(mermer|marble|granit|traverten|travertine|stone|tas|tezgah|counter|quartz)/.test(hay)) {
    return {
      materialClass: "marble",
      roughness: 0.16,
      metalness: 0.02,
      envMapIntensity: 1.35,
      bumpScale: 0.004,
      bumpKind: "stone",
      clearcoat: 0.78,
      clearcoatRoughness: 0.08,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  if (/(pirinc|brass|gold|altin|bakir|copper|bronze|bronz)/.test(hay)) {
    return {
      materialClass: "metal-brass",
      roughness: 0.24,
      metalness: 0.90,
      envMapIntensity: 1.55,
      bumpScale: 0.0025,
      bumpKind: "brushed",
      clearcoat: 0.2,
      clearcoatRoughness: 0.15,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  if (/(celik|steel|inox|krom|chrome|faucet|batarya|musluk|buzdolabi|fridge|firin|oven|ankastre|ocak|metal|handle|kulp)/.test(hay)) {
    const isDarkMetal = /(siyah|black|antrasit|anthracite|mat)/.test(hay);
    if (isDarkMetal) {
      return {
        materialClass: "metal-dark",
        roughness: 0.34,
        metalness: 0.78,
        envMapIntensity: 1.3,
        bumpScale: 0.002,
        bumpKind: "brushed",
        clearcoat: 0.15,
        clearcoatRoughness: 0.22,
        sheen: 0,
        sheenRoughness: 0.5,
      };
    }
    return {
      materialClass: "metal-steel",
      roughness: 0.22,
      metalness: 0.88,
      envMapIntensity: 1.5,
      bumpScale: 0.0025,
      bumpKind: "brushed",
      clearcoat: 0.22,
      clearcoatRoughness: 0.14,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  if (/(ahsap|wood|parke|parquet|mese|oak|ceviz|walnut|lamine|timber|kapi|door)/.test(hay)) {
    return {
      materialClass: "wood",
      roughness: 0.42,
      metalness: 0.02,
      envMapIntensity: 1.05,
      bumpScale: 0.007,
      bumpKind: "wood",
      clearcoat: 0.28,
      clearcoatRoughness: 0.26,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  if (/(koltuk|kanepe|sofa|sandalye|chair|yatak|bed|yastik|pillow|perde|curtain|hali|rug|carpet|kumas|fabric|velvet|kadife|linen|keten|puf|pouf)/.test(hay)) {
    return {
      materialClass: "fabric",
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.72,
      bumpScale: 0.0085,
      bumpKind: "fabric",
      clearcoat: 0,
      clearcoatRoughness: 0.5,
      sheen: 0.65,
      sheenRoughness: 0.58,
    };
  }

  if (/(seramik|ceramic|porselen|porcelain|lavabo|sink|klozet|toilet|vazo|vase|kase|bowl|fayans|tile)/.test(hay)) {
    return {
      materialClass: "ceramic",
      roughness: 0.14,
      metalness: 0.02,
      envMapIntensity: 1.32,
      bumpScale: 0.002,
      bumpKind: "stone",
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  if (/(bitki|plant|yaprak|leaf|cicek|flower|foliage|tree|agac)/.test(hay)) {
    return {
      materialClass: "foliage",
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.88,
      bumpScale: 0.004,
      bumpKind: "fabric",
      clearcoat: 0.18,
      clearcoatRoughness: 0.35,
      sheen: 0.25,
      sheenRoughness: 0.6,
    };
  }

  if (/(duvar|wall|tavan|ceiling|siva|plaster|alci|beton|concrete|kolon|kiris)/.test(hay)) {
    return {
      materialClass: "plaster",
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.58,
      bumpScale: 0.0045,
      bumpKind: "plaster",
      clearcoat: 0,
      clearcoatRoughness: 0.6,
      sheen: 0,
      sheenRoughness: 0.6,
    };
  }

  // Fallback: inspect existing numeric PBR cues so custom unnamed GLB props still look realistic
  const r = typeof params.roughness === "number" ? params.roughness : 0.45;
  const m = typeof params.metalness === "number" ? params.metalness : 0.04;
  if (m >= 0.55) {
    return {
      materialClass: "metal-steel",
      roughness: Math.min(0.32, Math.max(0.14, r)),
      metalness: Math.max(0.75, m),
      envMapIntensity: 1.45,
      bumpScale: 0.002,
      bumpKind: "brushed",
      clearcoat: 0.2,
      clearcoatRoughness: 0.15,
      sheen: 0,
      sheenRoughness: 0.5,
    };
  }

  return {
    materialClass: "lacquer",
    roughness: Math.min(0.55, Math.max(0.24, r)),
    metalness: Math.min(0.08, m),
    envMapIntensity: 1.05,
    bumpScale: 0.003,
    bumpKind: "plaster",
    clearcoat: 0.34,
    clearcoatRoughness: 0.22,
    sheen: 0,
    sheenRoughness: 0.5,
  };
}

/**
 * Generates the upgraded V-Ray / Corona ArchViz PBR fragment shader that is applied
 * non-invasively at runtime to `surface.ts` zone materials (zero edits to any protected file).
 *
 * Preserves 100% of original `surface.ts` varyings, uniforms, openings cutouts, mirror
 * reflection plane clipping, radiance atlas, and all 22 material kinds, while upgrading:
 *  - Cook-Torrance GGX microfacet specular (sunlit window key + overhead soft ceiling fill)
 *  - Clearcoat polished stone / marble / ceramic / lacquer reflection layer
 *  - Charlie / Velvet grazing fiber sheen + sheer curtain sunlit translucency
 *  - Anisotropic studio softbox reflections for brass, gold, brushed steel & matte-black hardware
 *  - Multi-bounce warm-tinted Global Illumination crevice AO + floor-proximity contact grounding
 *  - Grain-modulated parquet & walnut wood sheen
 *  - True ACES Filmic tone mapping & real-time RenderLookPreset adaptation
 */
export function buildArchvizFragmentShader(): string {
  return /* glsl */ `
varying vec3 p, n, energy;
varying vec4 base, surface;
varying vec2 atlas;

uniform sampler2D plaster, oak, walnut, travertine, marble, linen, radiance;
uniform sampler2D wallN, oakN, walnutN, linenN, stoneN, panels, hillside;
uniform samplerCube roomMap;
uniform float hasRoom, dusk;
uniform vec4 mirrorPlane, openings[6];
uniform mat4 mirrorProjection;
uniform float reflecting;
uniform sampler2D reflection;

// ArchViz PBR realism uniforms (live-synced to RenderLookPreset)
uniform float uArchEnabled;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uFillColor;
uniform vec3 uBounceColor;
uniform float uExposure;
uniform float uAoPower;
uniform float uSpecGain;
uniform float uEnvGain;
uniform float uSheenGain;
uniform float uWarmth;
uniform float uSaturation;
uniform float uLinearOutput;

const float PI = 3.14159265359;

float seams(vec2 q, float thickness) {
  vec2 a = abs(fract(q - 0.5) - 0.5);
  vec2 f = max(fwidth(q), vec2(0.0001));
  vec2 c = smoothstep(vec2(0.0), f + thickness, a);
  return mix(1.0, min(c.x, c.y), clamp(thickness / min(f.x, f.y) * 3.0, 0.0, 1.0));
}

float hash21(vec2 x) {
  x = fract(x * vec2(123.34, 456.21));
  x += dot(x, x + 45.32);
  return fract(x.x * x.y);
}

float valueNoise(vec2 x) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Cook-Torrance GGX Normal Distribution Function
float D_GGX(float NdotH, float alpha) {
  float a2 = alpha * alpha;
  float d = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-5);
}

// Smith-GGX Geometry visibility approximation
float V_SmithGGX(float NdotV, float NdotL, float alpha) {
  float k = alpha * 0.5;
  float gv = NdotV / (NdotV * (1.0 - k) + k + 1e-5);
  float gl = NdotL / (NdotL * (1.0 - k) + k + 1e-5);
  return gv * gl / (4.0 * NdotV * NdotL + 1e-4);
}

// Schlick Fresnel
vec3 F_Schlick(float cosTheta, vec3 F0) {
  float f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  return F0 + (1.0 - F0) * f;
}

// Linear <-> sRGB conversion helpers for physically accurate PBR & ACES Filmic
vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, vec3(0.0)), vec3(2.2));
}

vec3 toSrgb(vec3 lin) {
  return pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
}

// Procedural architectural studio environment softbox (linear HDR space for realistic brass, steel, marble, glass)
vec3 sampleArchStudioEnv(vec3 R, float rough, float duskAmt) {
  vec3 floorCol = mix(vec3(0.11, 0.072, 0.040), vec3(0.038, 0.024, 0.014), duskAmt);
  vec3 wallCol  = mix(vec3(0.58, 0.54, 0.48),   vec3(0.16, 0.12, 0.088), duskAmt);
  vec3 ceilCol  = mix(vec3(0.95, 0.92, 0.87),   vec3(0.32, 0.23, 0.15), duskAmt);

  vec3 env = mix(floorCol, wallCol, smoothstep(-0.42, 0.14, R.z));
  env = mix(env, ceilCol, smoothstep(0.14, 0.76, R.z));

  // Crisp HDR studio window softbox highlight (gleams sharply on marble/brass/chrome, softly on satin)
  float winSpot = pow(clamp(dot(R, normalize(uKeyDir)), 0.0, 1.0), mix(44.0, 3.8, rough));
  vec3 winTint = mix(vec3(2.48, 2.34, 2.12), vec3(0.62, 0.42, 0.24), duskAmt);
  env += winTint * winSpot * mix(1.08, 0.22, rough);

  // Overhead warm recessed architectural ceiling light reflection
  float ceilLamp = pow(clamp(R.z, 0.0, 1.0), mix(30.0, 4.0, rough));
  env += mix(vec3(0.54, 0.48, 0.40), vec3(1.60, 1.12, 0.60), duskAmt) * ceilLamp * mix(0.86, 0.24, rough);

  // Dark architectural mullion / horizon band so polished brass & chrome show crisp mirror contrast
  float contrastBand = 1.0 - 0.38 * exp(-16.0 * R.z * R.z) * (1.0 - rough * 0.72);
  return env * contrastBand;
}

// Narkowicz ACES Filmic Tone Mapping (operating in true linear HDR space)
vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  if (abs(p.z - 0.012) < 0.0003 || abs(p.z) < 0.0003) {
    for (int i = 0; i < 6; i++) {
      vec4 cut = openings[i];
      vec2 offset = p.xy - cut.xy;
      if (abs(dot(offset, cut.zw)) < 0.234 && abs(dot(offset, vec2(-cut.w, cut.z))) < 0.284) discard;
    }
  }
  float separation = dot(mirrorPlane, vec4(p, 1.0));
  if (reflecting > 0.5 && separation < 0.014) discard;

  vec3 eye = normalize(cameraPosition - p);
  vec3 Ngeom = normalize(n);
  if (dot(Ngeom, eye) < 0.0) Ngeom = -Ngeom;
  vec3 axis = abs(Ngeom);
  vec2 st = axis.z > 0.65 ? p.xy : (axis.x > axis.y ? p.yz : p.xz);

  vec3 c = base.rgb;
  float kind = floor(base.a * 255.0 + 0.5);
  vec3 l = energy;
  if (atlas.x > 0.0 && kind != 10.0 && kind < 16.0) {
    l = texture2D(radiance, atlas).rgb;
  }

  vec2 bump = vec2(0.0);
  vec3 tangent = axis.z > 0.65 || axis.y >= axis.x ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 bitangent = axis.z > 0.65 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);

  float rough = clamp(surface.r, 0.04, 0.98);
  float metal = clamp(surface.g, 0.0, 1.0);
  float clearcoat = 0.0;
  float clearcoatRough = 0.10;
  float fabricSheen = 0.0;
  float translucent = 0.0;

  // Material kind textures + calibrated physical micro-relief & roughness
  if (kind == 0.0) {
    if (uArchEnabled > 0.5) {
      vec2 microUv = st * 22.0;
      float microFoot = max(length(dFdx(microUv)), length(dFdy(microUv)));
      float microFade = 1.0 - smoothstep(0.18, 0.72, microFoot);
      float g1 = valueNoise(microUv) - 0.5;
      float g2 = valueNoise(microUv * 2.7 + 7.3) - 0.5;
      float grain = (g1 * 0.65 + g2 * 0.35) * microFade;

      if (metal > 0.25) {
        bump += vec2(grain * 0.06, grain * 0.11);
        rough = clamp(rough * 0.76 + grain * 0.05, 0.12, 0.52);
        float isGoldHue = step(0.12, c.r - c.b) * step(0.35, c.r) * step(0.25, c.g);
        c = mix(c, c * vec3(1.06, 1.03, 0.94), isGoldHue * 0.65);
      } else if (rough > 0.62) {
        vec2 weave = st * 480.0;
        vec2 weaveVis = 1.0 - smoothstep(vec2(0.14), vec2(0.58), fwidth(weave));
        float weaveTex = dot(weaveVis, cos(weave * 6.2831853));
        c *= 1.0 + grain * 0.045 + weaveTex * 0.022;
        bump += vec2(grain * 0.16, -grain * 0.14);
        fabricSheen = smoothstep(0.60, 0.86, rough) * 0.42;
      } else {
        c *= 1.0 + grain * 0.022;
        bump += vec2(grain * 0.045, grain * 0.045);
        clearcoat = mix(0.62, 0.18, smoothstep(0.12, 0.58, rough));
        clearcoatRough = mix(0.07, 0.22, smoothstep(0.10, 0.58, rough));
      }
    }
  }
  if (kind == 1.0) {
    float pTex = texture2D(plaster, st / 1.75).r;
    c *= 0.909 + 0.16 * pTex;
    bump = (texture2D(wallN, st / 1.75).xy - 0.5) * mix(0.19, 0.28, uArchEnabled);
    if (uArchEnabled > 0.5) {
      // Subtle architectural mineral plaster micro-trowel variation (eliminates flat plastic walls)
      float trowel = valueNoise(st * 1.45) - 0.5;
      float finePore = valueNoise(st * 11.0 + 3.1) - 0.5;
      c *= 1.0 + trowel * 0.026 + finePore * 0.012;
      bump += vec2(finePore * 0.055, -trowel * 0.045);
      rough = clamp(0.84 + (0.5 - pTex) * 0.12 + trowel * 0.05, 0.75, 0.95);
    }
  }
  if (kind == 2.0) {
    vec2 q = st / 3.45;
    vec3 oakTex = texture2D(oak, q).rgb;
    c *= oakTex * vec3(1.01, 1.09, 1.19);
    bump = (texture2D(oakN, q).xy - 0.5) * mix(0.81, 1.10, uArchEnabled);
    if (uArchEnabled > 0.5) {
      // Engineered wide-plank warm oak: micro-bevel seam lines + subtle per-plank warmth variation
      float oakLum = dot(oakTex, vec3(0.299, 0.587, 0.114));
      vec2 plankGrid = st / vec2(0.19, 1.28);
      float rowIdx = floor(plankGrid.x);
      vec2 staggered = vec2(plankGrid.x, plankGrid.y + fract(rowIdx * 0.37));
      float plankRand = hash21(floor(staggered));
      float plankSeam = seams(staggered, 0.0045);
      c *= vec3(0.955, 0.905, 0.845);
      c *= 0.955 + plankRand * 0.088;
      c = mix(c * 0.88, c * 1.09, smoothstep(0.26, 0.74, oakLum));
      c *= mix(0.80, 1.0, plankSeam);
      rough = mix(0.72, clamp(0.27 + (1.0 - oakLum) * 0.26 + (plankRand - 0.5) * 0.06, 0.17, 0.54), plankSeam);
      clearcoat = 0.44 * plankSeam;
      clearcoatRough = 0.19;
    }
  }
  if (kind == 3.0) {
    vec2 q = axis.z > 0.6 ? st / 1.65 : st.yx / 1.65;
    vec3 walTex = texture2D(walnut, q).rgb;
    c *= walTex * 1.29;
    bump = (texture2D(walnutN, q).xy - 0.5) * mix(0.69, 0.92, uArchEnabled);
    if (axis.z < 0.6) bump = bump.yx;
    if (uArchEnabled > 0.5) {
      float wLum = dot(walTex, vec3(0.299, 0.587, 0.114));
      c *= mix(0.92, 1.06, smoothstep(0.25, 0.75, wLum));
      rough = clamp(0.27 + (1.0 - wLum) * 0.22, 0.18, 0.50);
      clearcoat = 0.40;
      clearcoatRough = 0.19;
    }
  }
  if (kind == 4.0) {
    vec2 q = st / vec2(1.2, 0.6);
    vec2 tileId = floor(q);
    vec2 uv = st / 2.7 + fract(tileId * vec2(0.357, 0.735));
    vec3 trav = texture2D(travertine, uv).rgb;
    float grout = seams(q, 0.0022);
    c *= 0.58 + 0.51 * trav;
    c *= mix(0.76, 0.66, uArchEnabled) + mix(0.24, 0.34, uArchEnabled) * grout;
    bump = (texture2D(stoneN, uv).xy - 0.5) * mix(0.48, 0.76, uArchEnabled);
    if (uArchEnabled > 0.5) {
      float tileShift = (hash21(tileId) - 0.5) * 0.055;
      c *= 1.0 + tileShift;
      float tLum = dot(trav, vec3(0.3, 0.59, 0.11));
      rough = mix(0.86, clamp(0.25 + (1.0 - tLum) * 0.20, 0.17, 0.50), grout);
      clearcoat = 0.38 * grout;
      clearcoatRough = 0.17;
    }
  }
  if (kind == 5.0) {
    vec3 marb = texture2D(marble, st / 2.3).rgb;
    c *= 0.676 + 0.49 * marb;
    if (uArchEnabled > 0.5) {
      float vein = dot(marb, vec3(0.333));
      c *= mix(0.84, 1.08, smoothstep(0.32, 0.84, vein));
      bump = (texture2D(stoneN, st / 2.3).xy - 0.5) * 0.18;
      rough = clamp(0.09 + (1.0 - vein) * 0.10, 0.06, 0.22);
      clearcoat = 0.94;
      clearcoatRough = 0.055;
    }
  }
  if (kind == 15.0) {
    float brush = texture2D(linen, st * vec2(0.11, 3.0)).r;
    float grain = texture2D(linen, st * vec2(0.29, 4.3)).r;
    c *= 0.878 + 0.086 * brush + 0.049 * grain;
    bump.y = mix(0.011, 0.032, uArchEnabled) * (brush - 0.5);
    if (uArchEnabled > 0.5) {
      rough = clamp(0.22 + (0.5 - brush) * 0.08, 0.14, 0.34);
      metal = max(metal, 0.78);
    }
  }
  if (kind == 11.0) {
    vec2 q = mat2(0.83, 0.55, -0.55, 0.83) * st;
    vec3 stone = texture2D(marble, q * 0.53).rgb;
    float layer = texture2D(travertine, q * 0.31).x;
    float r = q.x * 3.4 + sin(q.y * 3.0) * 0.32 + stone.g * 1.6 + layer * 1.1;
    float vein = abs(sin(r));
    c = vec3(0.102, 0.115, 0.139) + 0.21 * pow(stone, vec3(3.0)) + 0.052 * layer;
    c += vec3(0.43, 0.342, 0.214) * (1.0 - smoothstep(0.0, 0.095, vein));
    c += vec3(0.22, 0.205, 0.19) * (1.0 - smoothstep(0.0, 0.06, abs(sin(r * 2.1 + layer * 3.0))));
    if (uArchEnabled > 0.5) {
      rough = 0.10;
      clearcoat = 0.90;
      clearcoatRough = 0.055;
    }
  }
  if (kind == 12.0) {
    c *= 0.79 + 0.18 * sin(st.x * 5.7) + 0.16 * pow(abs(sin(st.x * 4.0)), 8.0) + 0.06 * texture2D(linen, st * vec2(0.4, 3.0)).g;
    if (uArchEnabled > 0.5) {
      rough = 0.22;
      metal = max(metal, 0.72);
    }
  }
  if (kind == 13.0 && axis.z > 0.9 && atlas.x > 0.0) {
    vec2 q = p.xy - 0.3 * energy.rg;
    vec2 edge = 0.15 - abs(mod(q + 0.15, 0.30) - 0.15);
    float d = min(edge.x, edge.y);
    float aa = max(fwidth(d), 0.0003);
    float seam = smoothstep(0.001, 0.002 + aa, d);
    float border = smoothstep(0.009, 0.010 + aa, d);
    vec2 uv = q / 0.006;
    float footprint = max(fwidth(uv.x), fwidth(uv.y));
    float dots = 1.0 - smoothstep(0.16, 0.27 + min(0.2, footprint * 0.32), length(fract(uv) - 0.5));
    float holes = mix(dots, 0.162, smoothstep(0.28, 0.91, footprint));
    c *= mix(0.38, 1.0, seam) * (1.0 - border * (0.04 + 0.73 * holes));
  }
  if (kind == 14.0) {
    c *= 0.68 + 0.45 * texture2D(linen, st / 0.36).r + 0.07 * sin(st.y * 510.0);
    if (uArchEnabled > 0.5) fabricSheen = 0.35;
  }
  if (kind == 6.0 || kind == 7.0) {
    vec2 q = st / (kind == 7.0 ? 0.38 : 0.21);
    float yarn = texture2D(linen, q).r;
    bump = (texture2D(linenN, q).xy - 0.5) * (kind == 7.0 ? mix(0.44, 0.62, uArchEnabled) : mix(0.23, 0.38, uArchEnabled));
    c *= 0.873 + 0.185 * yarn;
    vec2 weave = st * 655.0;
    vec2 visibility = 1.0 - smoothstep(vec2(0.14), vec2(0.61), fwidth(weave));
    c *= 1.0 + 0.047 * dot(visibility, cos(weave * 6.2831853));
    if (kind == 7.0) c *= 0.935 + 0.032 * cos(st.x * 37.0) * cos(st.y * 37.0) + 0.023 * cos(st.y * 348.0);
    if (uArchEnabled > 0.5) {
      fabricSheen = kind == 6.0 ? 0.58 : 0.34;
      rough = kind == 6.0 ? 0.86 : 0.92;
      if (kind == 6.0 && axis.z < 0.35 && p.z > 0.45) {
        translucent = 0.34;
      }
    }
  }

  vec3 N = normalize(Ngeom + tangent * bump.x + bitangent * bump.y);
  float NdotV = clamp(dot(N, eye), 0.001, 1.0);
  vec3 reflected = reflect(-eye, N);
  float rim = pow(1.0 - NdotV, 4.0);

  vec3 legacyEnv = mix(vec3(0.32, 0.235, 0.18), vec3(0.82, 0.79, 0.73), smoothstep(-0.6, 0.6, reflected.z));
  float gloss = 1.0 - rough;
  vec3 env = legacyEnv;
  if (hasRoom > 0.5 && (gloss > 0.20 || metal > 0.05 || clearcoat > 0.15)) {
    env = textureLod(roomMap, reflected, clamp(rough * 6.2, 0.0, 6.0)).rgb;
  }
  vec3 envLin = toLinear(env);
  if (uArchEnabled > 0.5) {
    vec3 studioEnv = sampleArchStudioEnv(reflected, rough, dusk);
    envLin = hasRoom > 0.5 ? mix(envLin * 1.15, studioEnv, 0.48) : studioEnv;
    envLin *= uEnvGain;
  }

  if (kind == 15.0) {
    float band = smoothstep(0.1, 0.85, abs(sin(3.0 * reflected.x + reflected.y)));
    float strip = sin(4.5 * reflected.x + reflected.y * 1.6);
    float shineBand = exp(-5.0 * strip * strip);
    env = env * (0.59 + 0.27 * band) + (0.24 * shineBand + 0.11 * reflected.z) * (1.0 - 0.55 * dusk);
    envLin = envLin * (0.55 + 0.42 * band) + (0.48 * shineBand + 0.14 * max(reflected.z, 0.0)) * (1.0 - 0.55 * dusk);
  }

  float ao = clamp(l.r, 0.0, 1.0);
  vec3 color;

  if (uArchEnabled < 0.5) {
    float shade = 0.40 + 0.60 * pow(ao, 1.23);
    vec3 indirect = mix(vec3(0.769, 0.762, 0.753), vec3(0.425, 0.385, 0.38), dusk);
    vec3 glow = vec3(0.416, 0.357, 0.293) * l.g * (1.0 + dusk * 0.49);
    vec3 sky = vec3(0.54, 0.532, 0.51) * l.b * (1.0 - 0.935 * dusk);
    vec3 illum = (indirect + glow + sky) * shade * (0.983 + 0.07 * N.z + 0.032 * N.x);
    float shine = gloss * gloss;
    color = c * illum;
    color = mix(color, env, (0.035 + 0.27 * rim) * shine);
    color = mix(color, c * (0.30 + 0.84 * env + 0.18 * rim) * (0.69 + 0.35 * ao), metal);
    if (kind == 6.0) color += 0.038 * rim * illum;
  } else {
    vec3 albedoLin = toLinear(clamp(c, 0.0, 1.0));

    float giAo = pow(ao, uAoPower);
    float shade = 0.24 + 0.76 * giAo;
    vec3 multiBounce = mix(albedoLin * 1.35, vec3(1.0), smoothstep(0.16, 0.86, giAo));
    vec3 richAlbedo = albedoLin * mix(vec3(1.0), multiBounce, 0.34);

    float nearFloor = (1.0 - smoothstep(0.015, 0.26, p.z)) * (1.0 - smoothstep(0.65, 0.92, Ngeom.z));
    float floorGround = 1.0 - nearFloor * 0.26;

    vec3 keyDir = normalize(uKeyDir);
    vec3 overheadDir = normalize(vec3(-0.24, 0.34, 0.91));
    float NdotL1 = clamp(dot(N, keyDir), 0.0, 1.0);
    float NdotL2 = clamp(dot(N, overheadDir), 0.0, 1.0);
    float wrapKey = clamp((dot(N, keyDir) + 0.34) / 1.34, 0.0, 1.0);
    float wrapOver = clamp((dot(N, overheadDir) + 0.44) / 1.44, 0.0, 1.0);

    float isCeil = smoothstep(-0.32, -0.88, Ngeom.z);
    float hemi = mix(0.76 + 0.24 * N.z, 1.06, isCeil);

    vec3 indirect = mix(vec3(0.62, 0.61, 0.595), vec3(0.18, 0.145, 0.135), dusk) * uFillColor;
    vec3 glow = vec3(0.58, 0.43, 0.28) * l.g * (1.0 + dusk * 0.96);
    vec3 sky = vec3(0.78, 0.755, 0.70) * l.b * (1.0 - 0.92 * dusk) * uKeyColor;

    float sculpt = mix(
      hemi * 0.54 + wrapKey * mix(0.52, 0.26, dusk) + wrapOver * 0.26,
      1.05 + 0.08 * l.b,
      isCeil * 0.78
    );

    float underside = smoothstep(0.14, -0.78, N.z) * (1.0 - isCeil * 0.72);
    vec3 floorBounce = uBounceColor * underside * (0.60 + 0.40 * (1.0 - dusk));
    vec3 illum = (indirect + glow + sky) * shade * floorGround * sculpt + floorBounce * shade;

    vec3 diffuseCol = richAlbedo * (1.0 - metal * 0.90) * illum;

    float alpha = max(0.05, rough * rough);
    vec3 F0 = mix(vec3(0.042), richAlbedo, metal);

    vec3 H1 = normalize(keyDir + eye);
    float NdotH1 = clamp(dot(N, H1), 0.0, 1.0);
    float VdotH1 = clamp(dot(eye, H1), 0.0, 1.0);
    vec3 spec1 = D_GGX(NdotH1, alpha) * V_SmithGGX(NdotV, max(NdotL1, 0.001), alpha) * F_Schlick(VdotH1, F0) * NdotL1;

    vec3 H2 = normalize(overheadDir + eye);
    float NdotH2 = clamp(dot(N, H2), 0.0, 1.0);
    float VdotH2 = clamp(dot(eye, H2), 0.0, 1.0);
    vec3 spec2 = D_GGX(NdotH2, alpha) * V_SmithGGX(NdotV, max(NdotL2, 0.001), alpha) * F_Schlick(VdotH2, F0) * NdotL2;

    vec3 keySpecLight = mix(uKeyColor * (0.54 + 0.76 * l.b), vec3(0.76, 0.52, 0.30) * (0.45 + l.g), dusk);
    vec3 overSpecLight = mix(vec3(0.68, 0.65, 0.60), vec3(1.22, 0.90, 0.56), dusk) * (0.35 + 0.74 * l.g);
    vec3 directSpec = (spec1 * keySpecLight * 0.74 + spec2 * overSpecLight * 0.52) * uSpecGain * (0.30 + 0.70 * giAo);

    vec3 F_env = F_Schlick(NdotV, F0);
    float envRoughAtten = mix(1.0, 0.14, rough * rough);
    vec3 envSpec = envLin * F_env * envRoughAtten * (0.40 + 0.60 * giAo);
    vec3 metalRefl = richAlbedo * (0.14 * illum + envLin * (0.62 + 0.52 * (1.0 - rough))) * (0.42 + 0.58 * giAo);
    vec3 iblSpec = mix(envSpec * 0.85, metalRefl, metal);

    vec3 coatTerm = vec3(0.0);
    if (clearcoat > 0.01) {
      float cAlpha = max(0.038, clearcoatRough * clearcoatRough);
      float cSpec1 = D_GGX(NdotH1, cAlpha) * 0.18 * NdotL1;
      float cSpec2 = D_GGX(NdotH2, cAlpha) * 0.12 * NdotL2;
      float cFres = 0.04 + 0.96 * pow(1.0 - NdotV, 5.0);
      vec3 coatEnv = sampleArchStudioEnv(reflected, clearcoatRough, dusk);
      coatTerm = clearcoat * (
        (cSpec1 * keySpecLight + cSpec2 * overSpecLight) * uSpecGain * 0.55 +
        coatEnv * cFres * 0.72 * (0.42 + 0.58 * giAo)
      );
    }

    vec3 sheenTerm = vec3(0.0);
    if (fabricSheen > 0.01) {
      float sheenGraz = pow(1.0 - NdotV, 2.6);
      vec3 sheenTint = mix(richAlbedo, vec3(0.95, 0.91, 0.85), 0.45);
      sheenTerm = sheenTint * illum * sheenGraz * fabricSheen * uSheenGain * (0.36 + 0.64 * giAo) * 0.55;
    }
    if (translucent > 0.01) {
      float backLight = pow(clamp(dot(-eye, keyDir), 0.0, 1.0), 2.0) * 0.5 + 0.5;
      sheenTerm += richAlbedo * uKeyColor * l.b * (1.0 - 0.88 * dusk) * translucent * backLight * 0.66;
    }

    color = diffuseCol + directSpec + iblSpec + coatTerm + sheenTerm;
  }

  if (kind >= 16.0 && kind <= 21.0) {
    vec2 q = vec2(clamp(atlas.x, 0.006, 0.994), (21.0 - kind + clamp(atlas.y, 0.011, 0.989)) / 6.0);
    vec2 pixel = q * vec2(1024.0, 3072.0);
    float span = max(length(dFdx(pixel)), length(dFdy(pixel)));
    vec3 ink = textureLod(panels, q, clamp(log2(max(1.0, span)), 0.0, 3.0)).rgb;
    if (uArchEnabled > 0.5) {
      vec3 inkLin = toLinear(ink);
      float glassFres = 0.025 + 0.20 * pow(1.0 - NdotV, 4.2);
      vec3 litInk = inkLin * mix(vec3(0.96, 0.94, 0.90), vec3(0.55, 0.46, 0.38), dusk) * (0.68 + 0.32 * clamp(l.r, 0.25, 1.0));
      color = litInk + envLin * glassFres * (1.0 - ink.r * 0.65);
    } else {
      color = ink + env * (0.135 + 0.18 * rim) * (1.0 - ink.r);
    }
  }

  if (kind == 10.0) {
    vec3 viewCol = texture2D(hillside, vec2(0.58, 0.49) + atlas * vec2(0.235, 0.264)).rgb;
    if (uArchEnabled > 0.5) {
      vec3 viewLin = toLinear(viewCol);
      viewLin = mix(viewLin * vec3(1.26, 1.21, 1.13), viewLin * vec3(0.22, 0.26, 0.38), dusk);
      color = mix(viewLin, envLin, 0.05 + 0.12 * rim);
    } else {
      color = mix(viewCol, env, 0.12);
    }
  }

  if (kind == 9.0) {
    if (uArchEnabled > 0.5) {
      vec3 studioMirror = sampleArchStudioEnv(reflected, 0.025, dusk) * vec3(0.74, 0.79, 0.80);
      vec3 mirrorCol = hasRoom > 0.5 ? mix(envLin * 0.88, studioMirror, 0.38) : studioMirror;
      if (reflecting < 0.5 && abs(separation) < 0.026) {
        vec4 h = mirrorProjection * vec4(p, 1.0);
        vec3 reflSrgb = texture2D(reflection, h.xy / h.w * 0.5 + 0.5).rgb * vec3(0.93, 0.96, 0.95);
        mirrorCol = toLinear(clamp(reflSrgb, 0.0, 1.0)) * 0.92;
      }
      color = mirrorCol;
    } else {
      color = mix(color, env.bgr, 0.45);
      if (reflecting < 0.5 && abs(separation) < 0.026) {
        vec4 h = mirrorProjection * vec4(p, 1.0);
        color = texture2D(reflection, h.xy / h.w * 0.5 + 0.5).rgb * vec3(0.92, 0.95, 0.94) + 0.036;
      }
    }
  }

  // Warm Architectural Emissive Fixtures (Pendants, Spots, Lamp Globes)
  if (surface.a > 0.001) {
    color = uArchEnabled > 0.5
      ? mix(vec3(2.85, 2.55, 2.12), vec3(3.8, 2.42, 1.26), dusk)
      : vec3(1.6, 1.39, 1.175);
  }

  float finalAlpha = surface.b;
  if (surface.b < 0.99) {
    if (uArchEnabled > 0.5) {
      float glassFres = 0.05 + 0.72 * pow(1.0 - NdotV, 3.8);
      vec3 glassRefl = sampleArchStudioEnv(reflected, 0.035, dusk);
      color = mix(color * vec3(0.88, 0.95, 0.94), glassRefl, clamp(glassFres + 0.24, 0.0, 0.92));
      finalAlpha = clamp(mix(surface.b * 0.76, min(0.90, surface.b + 0.34), glassFres), 0.14, 0.92);
    } else {
      color = mix(color, env, 0.45) + 0.18;
    }
  }

  // ---- FINAL TONE MAPPING & COLOR SCIENCE ----
  if (uArchEnabled < 0.5) {
    vec3 excess = max(color - 0.816, vec3(0.0));
    color = min(color, vec3(0.816)) + excess / (1.0 + 4.4 * excess);
    color = pow(max(color, vec3(0.0)), vec3(1.028));
  } else {
    vec3 exposed = max(color, vec3(0.0)) * uExposure;
    exposed *= vec3(1.0 + uWarmth * 0.58, 1.0 + uWarmth * 0.10, 1.0 - uWarmth * 0.58);
    // In High/Ultra HalfFloat linear HDR mode (main camera pass only, never 8-bit mirror buffer),
    // output unclipped linear HDR radiance so Pass 4 extracts true HDR bloom and Pass 5 runs ONE ACES pass!
    if (uLinearOutput > 0.5 && reflecting < 0.5) {
      color = exposed;
    } else {
      vec3 filmedLin = acesFilm(exposed);
      vec3 displayCol = toSrgb(filmedLin);
      float lum = dot(displayCol, vec3(0.2126, 0.7152, 0.0722));
      displayCol = mix(vec3(lum), displayCol, uSaturation);
      color = clamp(displayCol, 0.0, 1.0);
    }
  }

  gl_FragColor = vec4(color, finalAlpha);
}
`;
}
