"use client";

import type * as ThreeNamespace from "three";
import type { RenderLookPreset } from "./pano-walk";
import type { ResolvedQualityProfile } from "./render-quality";
import {
  buildArchvizCompositeFragmentShader,
  buildBilateralBlurFragmentShader,
  buildBloomBlurFragmentShader,
  buildBloomExtractFragmentShader,
  buildDepthGtaoFragmentShader,
  computePostTargetDimensions,
  FULLSCREEN_QUAD_VERTEX,
  getArchvizPostConfig,
  type PostTargetDimensions,
} from "./archviz-post";

type ThreeLike = typeof ThreeNamespace;

export type ArchvizPostPipelineHandle = {
  /** Whether the WebGL context supports hardware DepthTexture for GTAO + SSCS */
  readonly supported: boolean;
  /** Whether HalfFloat linear HDR color buffer is supported by this GPU */
  readonly supportsHalfFloat: boolean;
  /** Runs the full 5-pass screen-space ArchViz post pipeline (or raw render when disabled) */
  renderFrame: (params: {
    origRender: (scene: ThreeNamespace.Scene, camera: ThreeNamespace.Camera) => void;
    scene: ThreeNamespace.Scene;
    camera: ThreeNamespace.PerspectiveCamera;
    preset: RenderLookPreset;
    night: boolean;
    toneExposure?: number;
    saturation?: number;
    quality?: ResolvedQualityProfile;
    linearSceneOutput?: boolean;
  }) => void;
  dispose: () => void;
};

/**
 * Universal multi-pass WebGL2 ArchViz Post-Processing Pipeline.
 *
 * Accepts the caller's Three.js namespace so BOTH Selvi and GLB engines share one
 * GPU pipeline with dynamic quality tiers (`Dengeli`, `Yüksek`, `Ultra`) and unified
 * 16-bit HalfFloat linear HDR single-tonemap rendering:
 *   Pass 1: Full-res color (HalfFloat linear HDR on High/Ultra, 8-bit on Balanced) + hardware DepthTexture
 *   Pass 2: Dual-radius Depth GTAO (4/8/12 dirs) + Screen-Space Directional Contact Shadows (4/8/10 steps)
 *   Pass 3a/3b: Depth-aware separable cross-bilateral edge-preserving blur
 *   Pass 4a/4b/4c: True HDR optical bloom extract + wide separable Gaussian blur
 *   Pass 5: FXAA 3.11 + Jimenez Multi-Bounce Colored AO + SSCS + Clarity + Bloom + Single ACES Filmic + Dither
 */
export function createArchvizPostPipeline<T extends ThreeLike>(params: {
  THREE: T;
  renderer: ThreeNamespace.WebGLRenderer;
  upAxis: "z" | "y";
  sceneColorSpace: "srgb" | "linear";
}): ArchvizPostPipelineHandle {
  const { THREE: T, renderer, upAxis, sceneColorSpace } = params;

  const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
  const hasDepthExt = isWebGL2 || Boolean(renderer.extensions?.get("WEBGL_depth_texture"));
  if (!hasDepthExt) {
    return {
      supported: false,
      supportsHalfFloat: false,
      renderFrame({ origRender, scene, camera }) {
        origRender(scene, camera);
      },
      dispose() {},
    };
  }

  const coarsePointer =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;

  const supportsHalfFloat =
    isWebGL2 && Boolean(renderer.extensions?.get("EXT_color_buffer_float"));

  let dims: PostTargetDimensions | null = null;
  let activeHalfFloat = false;
  let sceneRT: ThreeNamespace.WebGLRenderTarget | null = null;
  let aoRawRT: ThreeNamespace.WebGLRenderTarget | null = null;
  let aoBlurXRT: ThreeNamespace.WebGLRenderTarget | null = null;
  let aoBlurYRT: ThreeNamespace.WebGLRenderTarget | null = null;
  let bloomART: ThreeNamespace.WebGLRenderTarget | null = null;
  let bloomBRT: ThreeNamespace.WebGLRenderTarget | null = null;

  const quadGeo = new T.PlaneGeometry(2, 2);
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadScene = new T.Scene();

  const invProj = new T.Matrix4();
  const sunViewDir = new T.Vector3(0.4, 0.5, 0.7);
  const drawSize = new T.Vector2();

  const defaultLinearFlag = sceneColorSpace === "linear" ? 1.0 : 0.0;

  const gtaoMat = new T.ShaderMaterial({
    vertexShader: FULLSCREEN_QUAD_VERTEX,
    fragmentShader: buildDepthGtaoFragmentShader(),
    uniforms: {
      tDepth: { value: null },
      uResolution: { value: new T.Vector2(1, 1) },
      uProj: { value: new T.Matrix4() },
      uInvProj: { value: invProj },
      uNear: { value: 0.08 },
      uFar: { value: 120.0 },
      uAoNearRadius: { value: 0.16 },
      uAoFarRadius: { value: 0.64 },
      uAoStrength: { value: 0.94 },
      uContactDist: { value: 0.2 },
      uContactStrength: { value: 0.38 },
      uSunViewDir: { value: sunViewDir },
      uAoDirs: { value: 8 },
      uContactSteps: { value: 8 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const bilateralMat = new T.ShaderMaterial({
    vertexShader: FULLSCREEN_QUAD_VERTEX,
    fragmentShader: buildBilateralBlurFragmentShader(),
    uniforms: {
      tAo: { value: null },
      uTexelStep: { value: new T.Vector2(0, 0) },
    },
    depthTest: false,
    depthWrite: false,
  });

  const bloomExtractMat = new T.ShaderMaterial({
    vertexShader: FULLSCREEN_QUAD_VERTEX,
    fragmentShader: buildBloomExtractFragmentShader(),
    uniforms: {
      tColor: { value: null },
      uThreshold: { value: 0.87 },
      uInputLinear: { value: defaultLinearFlag },
      uToneExposure: { value: 1.0 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const bloomBlurMat = new T.ShaderMaterial({
    vertexShader: FULLSCREEN_QUAD_VERTEX,
    fragmentShader: buildBloomBlurFragmentShader(),
    uniforms: {
      tInput: { value: null },
      uTexelStep: { value: new T.Vector2(0, 0) },
    },
    depthTest: false,
    depthWrite: false,
  });

  const compositeMat = new T.ShaderMaterial({
    vertexShader: FULLSCREEN_QUAD_VERTEX,
    fragmentShader: buildArchvizCompositeFragmentShader(),
    uniforms: {
      tColor: { value: null },
      tAo: { value: null },
      tBloom: { value: null },
      uTexelSize: { value: new T.Vector2(1, 1) },
      uBloomStrength: { value: 0.24 },
      uClarityStrength: { value: 0.25 },
      uVignetteStrength: { value: 0.14 },
      uInputLinear: { value: defaultLinearFlag },
      uToneExposure: { value: 1.0 },
      uSaturation: { value: 1.0 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const quadMesh = new T.Mesh(quadGeo, gtaoMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  let disposed = false;

  function disposeTargets() {
    if (sceneRT) {
      sceneRT.depthTexture?.dispose();
      sceneRT.dispose();
      sceneRT = null;
    }
    aoRawRT?.dispose();
    aoRawRT = null;
    aoBlurXRT?.dispose();
    aoBlurXRT = null;
    aoBlurYRT?.dispose();
    aoBlurYRT = null;
    bloomART?.dispose();
    bloomART = null;
    bloomBRT?.dispose();
    bloomBRT = null;
    dims = null;
  }

  function ensureTargets(
    drawW: number,
    drawH: number,
    aoScale: number,
    wantHalfFloat: boolean,
  ): PostTargetDimensions | null {
    if (drawW < 16 || drawH < 16) return null;
    const next = computePostTargetDimensions(drawW, drawH, aoScale);
    const useHF = wantHalfFloat && supportsHalfFloat;
    if (
      dims &&
      activeHalfFloat === useHF &&
      dims.fullW === next.fullW &&
      dims.fullH === next.fullH &&
      dims.aoW === next.aoW &&
      dims.aoH === next.aoH
    ) {
      return dims;
    }

    disposeTargets();

    const depthTex = new T.DepthTexture(next.fullW, next.fullH, T.UnsignedIntType);
    depthTex.format = T.DepthFormat;
    depthTex.minFilter = T.NearestFilter;
    depthTex.magFilter = T.NearestFilter;

    // samples MUST stay 0 whenever depthTexture is attached (WebGL2 + SwiftShader spec)
    sceneRT = new T.WebGLRenderTarget(next.fullW, next.fullH, {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      format: T.RGBAFormat,
      type: useHF ? T.HalfFloatType : T.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    sceneRT.depthTexture = depthTex;
    sceneRT.texture.generateMipmaps = false;

    const auxOpts = {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      format: T.RGBAFormat,
      type: T.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
      samples: 0,
    };

    const bloomOpts = {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      format: T.RGBAFormat,
      type: useHF ? T.HalfFloatType : T.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
      samples: 0,
    };

    aoRawRT = new T.WebGLRenderTarget(next.aoW, next.aoH, auxOpts);
    aoRawRT.texture.generateMipmaps = false;

    aoBlurXRT = new T.WebGLRenderTarget(next.aoW, next.aoH, auxOpts);
    aoBlurXRT.texture.generateMipmaps = false;

    aoBlurYRT = new T.WebGLRenderTarget(next.aoW, next.aoH, auxOpts);
    aoBlurYRT.texture.generateMipmaps = false;

    bloomART = new T.WebGLRenderTarget(next.bloomW, next.bloomH, bloomOpts);
    bloomART.texture.generateMipmaps = false;

    bloomBRT = new T.WebGLRenderTarget(next.bloomW, next.bloomH, bloomOpts);
    bloomBRT.texture.generateMipmaps = false;

    dims = next;
    activeHalfFloat = useHF;
    return dims;
  }

  return {
    supported: true,
    supportsHalfFloat,

    renderFrame({
      origRender,
      scene,
      camera,
      preset,
      night,
      toneExposure,
      saturation,
      quality,
      linearSceneOutput,
    }) {
      if (disposed) {
        origRender(scene, camera);
        return;
      }

      const cfg = getArchvizPostConfig(preset, night);
      if (!cfg.enabled || (quality && !quality.enablePostProcessing)) {
        origRender(scene, camera);
        return;
      }

      const isLinearInput =
        typeof linearSceneOutput === "boolean"
          ? linearSceneOutput
          : sceneColorSpace === "linear";
      const wantHalfFloat = isLinearInput && (quality ? quality.useLinearHdr : true);
      const aoScale = quality ? quality.aoScale : coarsePointer ? 0.5 : 0.75;
      const aoDirs = quality ? quality.aoDirections : coarsePointer ? 4 : 8;
      const contactSteps = quality ? quality.contactShadowSteps : coarsePointer ? 4 : 8;
      const runBloom = quality ? quality.enableBloom : true;

      renderer.getDrawingBufferSize(drawSize);
      const d = ensureTargets(drawSize.x, drawSize.y, aoScale, wantHalfFloat);
      if (!d || !sceneRT || !aoRawRT || !aoBlurXRT || !aoBlurYRT || !bloomART || !bloomBRT) {
        origRender(scene, camera);
        return;
      }

      const prevAutoClear = renderer.autoClear;
      const prevScissor = renderer.getScissorTest();
      const exposureVal = toneExposure ?? renderer.toneMappingExposure ?? 1.0;
      const linearFlag = isLinearInput ? 1.0 : 0.0;

      try {
        renderer.setScissorTest(false);

        // Pass 1: Render scene into sceneRT (HalfFloat Linear HDR or 8-bit sRGB + DepthTexture)
        renderer.setRenderTarget(sceneRT);
        renderer.autoClear = true;
        origRender(scene, camera);

        // Fresh camera matrices & sun direction in view space
        camera.updateMatrixWorld();
        invProj.copy(camera.projectionMatrix).invert();
        const [sx, sy, sz] = cfg.sunWorldDir;
        if (upAxis === "y") {
          sunViewDir.set(sx, sz, sy);
        } else {
          sunViewDir.set(sx, sy, sz);
        }
        sunViewDir.normalize().transformDirection(camera.matrixWorldInverse).normalize();

        // Pass 2: Dual-Radius Depth GTAO + Screen-Space Directional Contact Shadows
        gtaoMat.uniforms.tDepth.value = sceneRT.depthTexture;
        gtaoMat.uniforms.uResolution.value.set(d.fullW, d.fullH);
        gtaoMat.uniforms.uProj.value.copy(camera.projectionMatrix);
        gtaoMat.uniforms.uInvProj.value.copy(invProj);
        gtaoMat.uniforms.uNear.value = camera.near;
        gtaoMat.uniforms.uFar.value = camera.far;
        gtaoMat.uniforms.uAoNearRadius.value = cfg.aoNearRadius;
        gtaoMat.uniforms.uAoFarRadius.value = cfg.aoFarRadius;
        gtaoMat.uniforms.uAoStrength.value = cfg.aoStrength;
        gtaoMat.uniforms.uContactDist.value = cfg.contactShadowDist;
        gtaoMat.uniforms.uContactStrength.value = cfg.contactShadowStrength;
        gtaoMat.uniforms.uSunViewDir.value.copy(sunViewDir);
        gtaoMat.uniforms.uAoDirs.value = aoDirs;
        gtaoMat.uniforms.uContactSteps.value = contactSteps;

        renderer.autoClear = false;
        quadMesh.material = gtaoMat;
        renderer.setRenderTarget(aoRawRT);
        origRender(quadScene, quadCam);

        // Pass 3a: Horizontal Depth-Aware Bilateral Blur
        bilateralMat.uniforms.tAo.value = aoRawRT.texture;
        bilateralMat.uniforms.uTexelStep.value.set(1 / d.aoW, 0);
        quadMesh.material = bilateralMat;
        renderer.setRenderTarget(aoBlurXRT);
        origRender(quadScene, quadCam);

        // Pass 3b: Vertical Depth-Aware Bilateral Blur
        bilateralMat.uniforms.tAo.value = aoBlurXRT.texture;
        bilateralMat.uniforms.uTexelStep.value.set(0, 1 / d.aoH);
        renderer.setRenderTarget(aoBlurYRT);
        origRender(quadScene, quadCam);

        // Pass 4: Selective HDR Optical Bloom (true HDR threshold > 1.0 in linear HalfFloat mode!)
        if (runBloom) {
          bloomExtractMat.uniforms.tColor.value = sceneRT.texture;
          bloomExtractMat.uniforms.uThreshold.value = isLinearInput
            ? night
              ? 0.92
              : 1.18
            : cfg.bloomThreshold;
          bloomExtractMat.uniforms.uInputLinear.value = linearFlag;
          bloomExtractMat.uniforms.uToneExposure.value = exposureVal;
          quadMesh.material = bloomExtractMat;
          renderer.setRenderTarget(bloomART);
          origRender(quadScene, quadCam);

          bloomBlurMat.uniforms.tInput.value = bloomART.texture;
          bloomBlurMat.uniforms.uTexelStep.value.set(1.65 / d.bloomW, 0);
          quadMesh.material = bloomBlurMat;
          renderer.setRenderTarget(bloomBRT);
          origRender(quadScene, quadCam);

          bloomBlurMat.uniforms.tInput.value = bloomBRT.texture;
          bloomBlurMat.uniforms.uTexelStep.value.set(0, 1.65 / d.bloomH);
          renderer.setRenderTarget(bloomART);
          origRender(quadScene, quadCam);
        }

        // Pass 5: Final Composite -> Screen (FXAA + Multi-Bounce AO + SSCS + Clarity + Bloom + Single ACES + Dither)
        compositeMat.uniforms.tColor.value = sceneRT.texture;
        compositeMat.uniforms.tAo.value = aoBlurYRT.texture;
        compositeMat.uniforms.tBloom.value = bloomART.texture;
        compositeMat.uniforms.uTexelSize.value.set(1 / d.fullW, 1 / d.fullH);
        compositeMat.uniforms.uBloomStrength.value = runBloom
          ? isLinearInput
            ? cfg.bloomStrength * 0.72
            : cfg.bloomStrength
          : 0.0;
        compositeMat.uniforms.uClarityStrength.value = cfg.clarityStrength;
        compositeMat.uniforms.uVignetteStrength.value = cfg.vignetteStrength;
        compositeMat.uniforms.uInputLinear.value = linearFlag;
        compositeMat.uniforms.uToneExposure.value = exposureVal;
        compositeMat.uniforms.uSaturation.value = saturation ?? 1.0;
        quadMesh.material = compositeMat;
        renderer.setRenderTarget(null);
        origRender(quadScene, quadCam);
      } finally {
        renderer.setRenderTarget(null);
        renderer.autoClear = prevAutoClear;
        renderer.setScissorTest(prevScissor);
      }
    },

    dispose() {
      disposed = true;
      disposeTargets();
      quadGeo.dispose();
      gtaoMat.dispose();
      bilateralMat.dispose();
      bloomExtractMat.dispose();
      bloomBlurMat.dispose();
      compositeMat.dispose();
    },
  };
}
