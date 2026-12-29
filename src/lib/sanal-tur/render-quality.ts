export type RenderQualitySetting = "auto" | "balanced" | "high" | "ultra";
export type ResolvedQualityTier = "balanced" | "high" | "ultra";

export type QualityHardwareProbe = {
  rendererString?: string;
  isWebGL2?: boolean;
  hasHalfFloatColorBuffer?: boolean;
  coarsePointer?: boolean;
  devicePixelRatio?: number;
  hardwareConcurrency?: number;
  maxTextureSize?: number;
};

export type ResolvedQualityProfile = {
  setting: RenderQualitySetting;
  tier: ResolvedQualityTier;
  isSoftwareGl: boolean;
  /** Maximum effective devicePixelRatio for WebGL drawing buffer */
  pixelRatioCap: number;
  /** Whether the 16-bit HalfFloat linear HDR render target & single-tonemap path is active */
  useLinearHdr: boolean;
  /** Whether the multi-pass Depth GTAO + SSCS + Bloom post pipeline runs */
  enablePostProcessing: boolean;
  /** GTAO buffer resolution scale relative to drawing buffer (0.5 .. 1.0) */
  aoScale: number;
  /** Number of azimuthal horizon directions sampled per GTAO pixel (4, 8, or 12) */
  aoDirections: number;
  /** Number of raymarch steps for screen-space directional contact shadows (4, 8, or 10) */
  contactShadowSteps: number;
  /** Whether selective optical bloom pass runs */
  enableBloom: boolean;
  /** Preferred procedural texture anisotropic filtering cap */
  textureAnisotropy: number;
};

const SOFTWARE_GL_RE =
  /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|warp|angle.*swiftshader/i;

export function isSoftwareWebGLRenderer(rendererString?: string | null): boolean {
  if (!rendererString) return false;
  return SOFTWARE_GL_RE.test(rendererString);
}

export function isValidRenderQuality(value: unknown): value is RenderQualitySetting {
  return value === "auto" || value === "balanced" || value === "high" || value === "ultra";
}

export const RENDER_QUALITY_ORDER: readonly RenderQualitySetting[] = [
  "auto",
  "ultra",
  "high",
  "balanced",
];

export const RENDER_QUALITY_META: Record<
  RenderQualitySetting,
  { label: string; shortLabel: string; description: string }
> = {
  auto: {
    label: "Otomatik",
    shortLabel: "Oto",
    description: "Ekran kartına göre en akıcı ve net profili otomatik seçer.",
  },
  balanced: {
    label: "Dengeli",
    shortLabel: "Dengeli",
    description: "Mobil ve düşük güçlü cihazlar için yüksek akıcılık odaklı.",
  },
  high: {
    label: "Yüksek",
    shortLabel: "Yüksek",
    description: "16-bit lineer HDR, mimari GTAO gölgeler ve optik parlama.",
  },
  ultra: {
    label: "Ultra",
    shortLabel: "Ultra",
    description: "Tam çözünürlüklü GTAO, ince temas gölgeleri ve azami netlik.",
  },
};

export function nextRenderQualitySetting(current: RenderQualitySetting): RenderQualitySetting {
  const idx = RENDER_QUALITY_ORDER.indexOf(current);
  return RENDER_QUALITY_ORDER[(idx + 1) % RENDER_QUALITY_ORDER.length];
}

export function formatRenderQualityBadge(
  setting: RenderQualitySetting,
  resolvedTier: ResolvedQualityTier,
): string {
  if (setting === "auto") {
    return `Oto · ${RENDER_QUALITY_META[resolvedTier].shortLabel}`;
  }
  return RENDER_QUALITY_META[setting].shortLabel;
}

/**
 * Pure, deterministic quality tier resolver shared across ALL 3B tour drivers
 * (Selvi, GLB, Gaussian Splat, 360°).
 *
 * - In `auto` mode: detects software WebGL (SwiftShader/llvmpipe/WARP) and switches
 *   to the zero-stall `balanced` single-pass linear PBR path; mobile devices get
 *   lightweight 50% AO; standard desktop GPUs get `high` (16-bit linear HDR);
 *   high-end desktop GPUs get `ultra` (100% AO + 12 directions + 10 SSCS steps).
 * - Explicit user selection (`balanced` / `high` / `ultra`) honors user intent while
 *   still safeguarding pixelRatio on software WebGL.
 */
export function resolveRenderQualityProfile(
  setting: RenderQualitySetting,
  hw: QualityHardwareProbe,
): ResolvedQualityProfile {
  const isSoftwareGl = isSoftwareWebGLRenderer(hw.rendererString);
  const isWebGL2 = Boolean(hw.isWebGL2);
  const canHalfFloat = isWebGL2 && Boolean(hw.hasHalfFloatColorBuffer);
  const coarsePointer = Boolean(hw.coarsePointer);
  const cores = typeof hw.hardwareConcurrency === "number" && hw.hardwareConcurrency > 0
    ? hw.hardwareConcurrency
    : 4;
  const maxTex = typeof hw.maxTextureSize === "number" && hw.maxTextureSize > 0
    ? hw.maxTextureSize
    : 4096;

  let tier: ResolvedQualityTier;
  if (setting === "auto") {
    if (isSoftwareGl || coarsePointer || !isWebGL2) {
      tier = "balanced";
    } else if (canHalfFloat && cores >= 8 && maxTex >= 8192) {
      tier = "ultra";
    } else {
      tier = "high";
    }
  } else {
    tier = setting;
  }

  if (tier === "balanced") {
    const runPost = !isSoftwareGl && isWebGL2;
    return {
      setting,
      tier,
      isSoftwareGl,
      pixelRatioCap: isSoftwareGl ? 1.0 : coarsePointer ? 1.4 : 1.5,
      useLinearHdr: false,
      enablePostProcessing: runPost,
      aoScale: 0.5,
      aoDirections: 4,
      contactShadowSteps: 4,
      enableBloom: runPost,
      textureAnisotropy: isSoftwareGl ? 2 : 4,
    };
  }

  if (tier === "high") {
    return {
      setting,
      tier,
      isSoftwareGl,
      pixelRatioCap: isSoftwareGl ? 1.0 : coarsePointer ? 1.5 : 1.75,
      useLinearHdr: canHalfFloat,
      enablePostProcessing: isWebGL2,
      aoScale: 0.75,
      aoDirections: 8,
      contactShadowSteps: 8,
      enableBloom: isWebGL2,
      textureAnisotropy: isSoftwareGl ? 4 : 8,
    };
  }

  // "ultra"
  return {
    setting,
    tier,
    isSoftwareGl,
    pixelRatioCap: isSoftwareGl ? 1.0 : 2.0,
    useLinearHdr: canHalfFloat,
    enablePostProcessing: isWebGL2,
    aoScale: isSoftwareGl ? 0.75 : 1.0,
    aoDirections: 12,
    contactShadowSteps: 10,
    enableBloom: isWebGL2,
    textureAnisotropy: isSoftwareGl ? 4 : 16,
  };
}

/**
 * Safely probes WebGL capabilities and GPU renderer string without throwing in
 * restricted or headless environments.
 */
export function probeWebGLHardware(renderer: {
  getContext?: () => WebGLRenderingContext | WebGL2RenderingContext | null;
  capabilities?: { isWebGL2?: boolean; maxTextureSize?: number };
  extensions?: { get?: (name: string) => unknown };
}): QualityHardwareProbe {
  const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
  const maxTextureSize = renderer.capabilities?.maxTextureSize ?? 4096;
  const hasHalfFloatColorBuffer =
    isWebGL2 && Boolean(renderer.extensions?.get?.("EXT_color_buffer_float"));

  let rendererString = "";
  try {
    const gl = renderer.getContext?.();
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof unmasked === "string") rendererString = unmasked;
      }
      if (!rendererString) {
        const fallback = gl.getParameter(gl.RENDERER);
        if (typeof fallback === "string") rendererString = fallback;
      }
    }
  } catch {
    // Ignore restricted WebGL debug queries
  }

  const coarsePointer =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  const devicePixelRatio =
    typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const hardwareConcurrency =
    typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
      ? navigator.hardwareConcurrency
      : 4;

  return {
    rendererString,
    isWebGL2,
    hasHalfFloatColorBuffer,
    coarsePointer,
    devicePixelRatio,
    hardwareConcurrency,
    maxTextureSize,
  };
}
