/**
 * Pure lighting, HDRI/EXR IBL, and Blender/Cycles/V-Ray baked lightmap helpers
 * for ANY `glb-scene-v1` TourPack.
 *
 * Zero DOM / Three.js imports so this module is 100% unit-testable in Node
 * and portable across the multi-tour platform.
 */

import type { RenderLookPreset } from "./pano-walk";
import type { TourPackGlbLightingMode } from "./tour-pack";

export type EnvMapFormat = "hdr" | "exr" | "equirect-image" | "unknown";

export interface BakedLightingRig {
  /** Multiplier for ambient light intensity (0 when unlit, gentle when lightmapped). */
  ambientIntensity: number;
  /** Multiplier for hemisphere light intensity. */
  hemiIntensity: number;
  /** Multiplier for directional key sun light intensity. */
  sunIntensity: number;
  /** Whether directional real-time shadow mapping should be active. */
  castDynamicShadows: boolean;
  /** Whether procedural contact-shadow discs beneath movable furniture should render. */
  showContactShadows: boolean;
  /** Final PMREM `scene.environmentIntensity` value. */
  environmentIntensity: number;
  /** Applied `material.lightMapIntensity` for UV2 lightmapped surfaces. */
  lightmapIntensity: number;
  /** Whether the full 5-pass GTAO/SSCS/Bloom post pipeline should run (bypassed only on original). */
  usePostPipeline: boolean;
  /** Exposure scale applied on top of dayExposure/nightExposure. */
  exposureScale: number;
}

export function detectEnvMapFormat(url: string | undefined | null): EnvMapFormat {
  if (!url || typeof url !== "string") return "unknown";
  const clean = url.split("?")[0]?.split("#")[0]?.trim().toLowerCase() ?? "";
  if (clean.endsWith(".hdr") || clean.endsWith(".rgbe")) return "hdr";
  if (clean.endsWith(".exr")) return "exr";
  if (
    clean.endsWith(".png") ||
    clean.endsWith(".jpg") ||
    clean.endsWith(".jpeg") ||
    clean.endsWith(".webp")
  ) {
    return "equirect-image";
  }
  return "unknown";
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

export function resolveBakedLightmapUrl(params: {
  meshName?: string;
  materialName?: string;
  parentName?: string;
  lightmaps?: Record<string, string>;
}): string | null {
  const { lightmaps } = params;
  if (!lightmaps) return null;
  const entries = Object.entries(lightmaps).filter(
    ([k, v]) => k.trim().length > 0 && typeof v === "string" && v.trim().length > 0,
  );
  if (entries.length === 0) return null;

  const meshNorm = normalizeKey(params.meshName ?? "");
  const matNorm = normalizeKey(params.materialName ?? "");
  const parentNorm = normalizeKey(params.parentName ?? "");

  for (const candidate of [meshNorm, matNorm, parentNorm]) {
    if (!candidate) continue;
    for (const [k, url] of entries) {
      if (k !== "*" && normalizeKey(k) === candidate) {
        return url;
      }
    }
  }

  const combined = `${meshNorm} ${matNorm} ${parentNorm}`.trim();
  let bestUrl: string | null = null;
  let bestLen = 0;
  if (combined) {
    for (const [k, url] of entries) {
      if (k === "*") continue;
      const kn = normalizeKey(k);
      if (kn.length > bestLen && combined.includes(kn)) {
        bestLen = kn.length;
        bestUrl = url;
      }
    }
  }
  if (bestUrl) return bestUrl;

  for (const [k, url] of entries) {
    if (k.trim() === "*") return url;
  }
  return null;
}

export function computeBakedLightingRig(params: {
  mode: TourPackGlbLightingMode;
  night: boolean;
  preset: RenderLookPreset;
  hasCustomEnvMap: boolean;
  envMapIntensity?: number;
  lightmapIntensity?: number;
}): BakedLightingRig {
  const { mode, night, preset, hasCustomEnvMap } = params;
  const envMult = Math.max(0.05, Math.min(4, params.envMapIntensity ?? 1.0));
  const lmBase = Math.max(0.1, Math.min(4, params.lightmapIntensity ?? 1.15));
  const isOriginal = preset === "original";

  if (mode === "baked-unlit") {
    return {
      ambientIntensity: 0,
      hemiIntensity: 0,
      sunIntensity: 0,
      castDynamicShadows: false,
      showContactShadows: false,
      environmentIntensity: hasCustomEnvMap ? 0.25 * envMult : 0.15,
      lightmapIntensity: lmBase,
      usePostPipeline: !isOriginal,
      exposureScale: isOriginal ? 1.0 : preset === "golden" ? 1.02 : 1.0,
    };
  }

  if (mode === "baked-lightmap") {
    const envBase = night
      ? hasCustomEnvMap
        ? 0.30
        : 0.22
      : hasCustomEnvMap
        ? 0.40
        : 0.30;
    return {
      ambientIntensity: 0,
      hemiIntensity: 0,
      sunIntensity: night ? 0.12 : 0.24,
      castDynamicShadows: false,
      showContactShadows: !isOriginal,
      environmentIntensity: envBase * envMult,
      lightmapIntensity: night ? lmBase * 0.92 : lmBase * 0.85,
      usePostPipeline: !isOriginal,
      exposureScale: isOriginal ? 0.96 : preset === "golden" ? 0.96 : 0.92,
    };
  }

  const envBase = night
    ? hasCustomEnvMap
      ? 0.68
      : 0.48
    : isOriginal
      ? hasCustomEnvMap
        ? 0.85
        : 0.65
      : hasCustomEnvMap
        ? 1.05
        : 0.82;

  return {
    ambientIntensity: night ? 0.35 : hasCustomEnvMap ? 0.48 : 0.72,
    hemiIntensity: night ? 0.45 : hasCustomEnvMap ? 0.62 : 0.9,
    sunIntensity: night ? 0.5 : 1.35,
    castDynamicShadows: !isOriginal,
    showContactShadows: !isOriginal,
    environmentIntensity: envBase * envMult,
    lightmapIntensity: lmBase,
    usePostPipeline: !isOriginal,
    exposureScale: isOriginal ? 1.0 : 0.96,
  };
}
