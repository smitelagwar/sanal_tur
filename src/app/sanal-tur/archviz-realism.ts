"use client";

import * as T from "three/src/Three.js";
import { items, type Piece } from "./layout-data";
import type { Tour } from "./tour";
import type { RenderLookPreset } from "@/lib/sanal-tur/pano-walk";
import {
  buildArchvizFragmentShader,
  computeFurnitureContactShadowSpecs,
  getArchvizProfile,
  type ArchvizShaderProfile,
  type ContactShadowSpec,
} from "@/lib/sanal-tur/archviz-realism";
import {
  createArchvizPostPipeline,
  type ArchvizPostPipelineHandle,
} from "@/lib/sanal-tur/archviz-post-runtime";

import {
  probeWebGLHardware,
  resolveRenderQualityProfile,
  type QualityHardwareProbe,
  type RenderQualitySetting,
  type ResolvedQualityProfile,
} from "@/lib/sanal-tur/render-quality";

export type ArchvizRealismHandle = {
  setPreset: (preset: RenderLookPreset) => void;
  setQuality: (quality: RenderQualitySetting) => void;
  getResolvedQuality: () => ResolvedQualityProfile;
  scan: () => void;
  dispose: () => void;
};

type ArchvizUniformBag = {
  uArchEnabled: { value: number };
  uKeyDir: { value: T.Vector3 };
  uKeyColor: { value: T.Vector3 };
  uFillColor: { value: T.Vector3 };
  uBounceColor: { value: T.Vector3 };
  uExposure: { value: number };
  uAoPower: { value: number };
  uSpecGain: { value: number };
  uEnvGain: { value: number };
  uSheenGain: { value: number };
  uWarmth: { value: number };
  uSaturation: { value: number };
  uLinearOutput: { value: number };
};

const FLOOR_PIECES_BY_UNIT = new Map<number, Piece[]>();
for (const it of items) {
  if (it.mode !== "floor" && it.mode !== "rug") continue;
  const list = FLOOR_PIECES_BY_UNIT.get(it.unit) ?? [];
  list.push(it);
  FLOOR_PIECES_BY_UNIT.set(it.unit, list);
}

const CONTACT_SHADOW_VERT = /* glsl */ `
attribute vec2 aShadowParams;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec2 vParams;

void main() {
  vUv = uv;
  vParams = aShadowParams;
  #ifdef USE_INSTANCING
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    vec4 wp = modelMatrix * vec4(position, 1.0);
  #endif
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CONTACT_SHADOW_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec2 vParams;

uniform vec4 uMirrorPlane;
uniform float uReflecting;
uniform float uDusk;
uniform float uShadowOpacity;

void main() {
  if (uShadowOpacity <= 0.005) discard;
  float separation = dot(uMirrorPlane, vec4(vWorldPos, 1.0));
  if (uReflecting > 0.5 && separation < 0.014) discard;

  vec2 q = (vUv - 0.5) * 2.0;
  float isRound = vParams.x;
  float strength = vParams.y;

  vec2 rectEdge = max(abs(q) - vec2(0.58, 0.58), 0.0);
  float rectCore = 1.0 - smoothstep(0.02, 0.42, length(rectEdge));
  vec2 legOffset = abs(q) - vec2(0.68, 0.68);
  float legPocket = 1.0 - smoothstep(0.02, 0.20, length(legOffset));
  float rectShadow = clamp(rectCore * 0.78 + legPocket * 0.34, 0.0, 1.0);

  float radialDist = length(q);
  float roundShadow = 1.0 - smoothstep(0.10, 0.96, radialDist);
  roundShadow = roundShadow * roundShadow * (3.0 - 2.0 * roundShadow);

  float mask = mix(rectShadow, roundShadow, isRound);
  float alpha = clamp(mask * strength * uShadowOpacity * mix(1.0, 0.80, uDusk), 0.0, 0.62);
  if (alpha < 0.004) discard;

  gl_FragColor = vec4(0.048, 0.032, 0.020, alpha);
}
`;

function applyProfileToUniforms(u: ArchvizUniformBag, p: ArchvizShaderProfile): void {
  u.uArchEnabled.value = p.enabled;
  u.uKeyDir.value.set(p.keyDir[0], p.keyDir[1], p.keyDir[2]).normalize();
  u.uKeyColor.value.set(p.keyColor[0], p.keyColor[1], p.keyColor[2]);
  u.uFillColor.value.set(p.fillColor[0], p.fillColor[1], p.fillColor[2]);
  u.uBounceColor.value.set(p.bounceColor[0], p.bounceColor[1], p.bounceColor[2]);
  u.uExposure.value = p.exposure;
  u.uAoPower.value = p.aoPower;
  u.uSpecGain.value = p.specGain;
  u.uEnvGain.value = p.envGain;
  u.uSheenGain.value = p.sheenGain;
  u.uWarmth.value = p.warmth;
  u.uSaturation.value = p.saturation;
}

function isSelviSurfaceMaterial(mat: T.Material): mat is T.ShaderMaterial {
  const sm = mat as T.ShaderMaterial;
  const u = sm?.uniforms;
  return Boolean(
    sm?.isShaderMaterial &&
      u &&
      u.plaster &&
      u.oak &&
      u.walnut &&
      u.radiance &&
      u.roomMap &&
      u.openings &&
      u.mirrorPlane,
  );
}

/**
 * Generates a subtle procedural walnut grain texture for upgrading the 6 plain flat
 * entrance doors built in protected `tour.ts` without modifying `tour.ts`.
 */
function createEntranceDoorWoodTexture(size = 256): T.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wave =
        Math.sin((u * 18 + Math.sin(v * 6.28318 * 2) * 0.45) * Math.PI * 2) * 0.5 + 0.5;
      const grain = Math.sin(u * 96 + Math.sin(v * 14) * 1.4) * 0.5 + 0.5;
      // Subtle recessed architectural shadow-groove frame near door perimeter
      const borderX = Math.min(u, 1 - u);
      const borderY = Math.min(v, 1 - v);
      const groove =
        (Math.abs(borderX - 0.13) < 0.012 && borderY > 0.08 && borderY < 0.92) ||
        (Math.abs(borderY - 0.08) < 0.008 && borderX > 0.13 && borderX < 0.87) ||
        (Math.abs(borderY - 0.92) < 0.008 && borderX > 0.13 && borderX < 0.87)
          ? 0.72
          : 1.0;
      const tone = (0.76 + 0.24 * wave + 0.07 * grain) * groove;
      const o = (y * size + x) * 4;
      data[o] = Math.round(Math.min(1, tone * 0.44) * 255);
      data[o + 1] = Math.round(Math.min(1, tone * 0.295) * 255);
      data[o + 2] = Math.round(Math.min(1, tone * 0.205) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat);
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.colorSpace = T.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function detectZoneUnit(group: T.Group, knownUnits: Set<number>, app: Tour): number | null {
  const mesh = group.children[0] as T.Mesh | undefined;
  if (!mesh?.isMesh || !mesh.geometry?.index) return null;
  const pos = mesh.geometry.attributes.position as T.BufferAttribute | undefined;
  if (!pos) return null;
  const idx = mesh.geometry.index.array;

  for (const [unit, unitPieces] of FLOOR_PIECES_BY_UNIT) {
    if (knownUnits.has(unit)) continue;
    for (let i = 0; i < Math.min(unitPieces.length, 16); i++) {
      const probe = unitPieces[i];
      const range = probe.ranges[0];
      if (!range) continue;
      const end = (range[1] + range[2]) * 3;
      if (idx.length < end) break;
      const v = idx[range[1] * 3];
      if (v >= pos.count) break;
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const vz = pos.getZ(v);
      if (vz < -10) continue;
      const m = app.editor.position(probe);
      if (
        Math.hypot(vx - probe.center[0], vy - probe.center[1]) < 2.2 ||
        Math.hypot(vx - m[0], vy - m[1]) < 2.2
      ) {
        return unit;
      }
    }
  }
  return null;
}

const _mat4 = new T.Matrix4();
const _pos = new T.Vector3();
const _quat = new T.Quaternion();
const _scale = new T.Vector3();
const _zAxis = new T.Vector3(0, 0, 1);

export type ArchvizRealismOptions = {
  initialQuality?: RenderQualitySetting;
  onQualityResolved?: (profile: ResolvedQualityProfile) => void;
};

/**
 * Non-invasive Photorealistic ArchViz PBR Enhancer for Mustafa Selvi (`selvi-kat-bin-v1`).
 *
 * 1. Upgrades the live `surface.ts` zone `ShaderMaterial`s on the GPU (zero edits to any
 *    SHA-256 protected file!) and syncs ALL 12 lighting, color & linear HDR uniforms to
 *    sofas, hero furniture, and new major architectural furniture.
 * 2. Drives the unified single-tonemap 16-bit HalfFloat linear HDR WebGL2 post pipeline
 *    with automatic hardware/software-WebGL quality tiers (`Otomatik / Dengeli / Yüksek / Ultra`).
 * 3. Non-invasively upgrades the 6 plain entrance doors with warm walnut grain & brass lever hardware.
 * 4. Mounts batched `InstancedMesh` floor furniture contact shadows synced live with `editor.ts`.
 */
export function createArchvizRealismEnhancer(
  app: Tour,
  initialPreset: RenderLookPreset = "render",
  options?: ArchvizRealismOptions,
): ArchvizRealismHandle {
  const { scene, camera: mainCamera } = app.projection();
  const upgradedShader = buildArchvizFragmentShader();

  let currentPreset: RenderLookPreset = initialPreset;
  let qualitySetting: RenderQualitySetting = options?.initialQuality ?? "auto";
  let lastHwProbe: QualityHardwareProbe = {
    isWebGL2: true,
    hasHalfFloatColorBuffer: false,
    coarsePointer:
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches,
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    hardwareConcurrency:
      typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4,
    maxTextureSize: 4096,
  };
  let resolvedQuality: ResolvedQualityProfile = resolveRenderQualityProfile(
    qualitySetting,
    lastHwProbe,
  );

  const initialProfile = getArchvizProfile(initialPreset);
  const archUniforms: ArchvizUniformBag = {
    uArchEnabled: { value: initialProfile.enabled },
    uKeyDir: { value: new T.Vector3(...initialProfile.keyDir).normalize() },
    uKeyColor: { value: new T.Vector3(...initialProfile.keyColor) },
    uFillColor: { value: new T.Vector3(...initialProfile.fillColor) },
    uBounceColor: { value: new T.Vector3(...initialProfile.bounceColor) },
    uExposure: { value: initialProfile.exposure },
    uAoPower: { value: initialProfile.aoPower },
    uSpecGain: { value: initialProfile.specGain },
    uEnvGain: { value: initialProfile.envGain },
    uSheenGain: { value: initialProfile.sheenGain },
    uWarmth: { value: initialProfile.warmth },
    uSaturation: { value: initialProfile.saturation },
    uLinearOutput: { value: 0.0 },
  };
  const shadowOpacityUniform = { value: initialProfile.contactShadowOpacity };

  const patchedMaterials = new Map<T.ShaderMaterial, string>();
  const upgradedDoors = new Map<
    T.Mesh,
    { origMat: T.Material; handles: T.Object3D[] }
  >();
  let doorWoodTex: T.DataTexture | null = null;
  let doorMat: T.MeshStandardMaterial | null = null;
  let brassHandleMat: T.MeshStandardMaterial | null = null;
  let doorHandleGeo: T.BoxGeometry | null = null;
  let doorRosetteGeo: T.CylinderGeometry | null = null;

  const shadowUnitMeshes = new Map<
    number,
    {
      mesh: T.InstancedMesh;
      geo: T.PlaneGeometry;
      mat: T.ShaderMaterial;
      paramAttr: T.InstancedBufferAttribute;
      capacity: number;
      lastHash: string;
    }
  >();
  const knownZoneUnits = new Map<T.Group, number>();
  const mountedUnits = new Set<number>();
  let sharedSurfaceUniforms: {
    dusk: { value: number };
    mirrorPlane: { value: T.Vector4 };
    reflecting: { value: number };
  } | null = null;
  let lastSceneChildCount = -1;
  let disposed = false;

  let attachedRenderer: T.WebGLRenderer | null = null;
  let originalRenderFn: T.WebGLRenderer["render"] | null = null;
  let postPipeline: ArchvizPostPipelineHandle | null = null;
  let inPostPass = false;

  function applyRendererQuality(renderer: T.WebGLRenderer) {
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const targetPr = Math.min(dpr, resolvedQuality.pixelRatioCap);
    if (Math.abs(renderer.getPixelRatio() - targetPr) > 0.01) {
      renderer.setPixelRatio(targetPr);
    }
    if (renderer.domElement) {
      renderer.domElement.dataset.archvizQuality = resolvedQuality.tier;
      renderer.domElement.dataset.archvizHdr = resolvedQuality.useLinearHdr ? "hdr" : "sdr";
    }
  }

  function refreshResolvedQuality(notify = true) {
    resolvedQuality = resolveRenderQualityProfile(qualitySetting, lastHwProbe);
    if (attachedRenderer) {
      applyRendererQuality(attachedRenderer);
    }
    if (notify) {
      options?.onQualityResolved?.(resolvedQuality);
    }
  }

  function attachPostPipelineIfNeeded(renderer: T.WebGLRenderer) {
    if (attachedRenderer || disposed) return;
    attachedRenderer = renderer;
    originalRenderFn = renderer.render;
    const origBound = originalRenderFn.bind(renderer);

    lastHwProbe = probeWebGLHardware(renderer);
    refreshResolvedQuality(true);

    const pipeline = createArchvizPostPipeline({
      THREE: T as unknown as typeof import("three"),
      renderer: renderer as unknown as import("three").WebGLRenderer,
      upAxis: "z",
      sceneColorSpace: "srgb",
    });
    postPipeline = pipeline;

    if (!pipeline.supported) return;
    if (renderer.domElement) {
      renderer.domElement.dataset.archvizPost = "attached";
    }

    renderer.render = function archvizWrappedRender(
      sc: T.Object3D,
      cam: T.Camera,
    ) {
      const shouldRunPost =
        !disposed &&
        !inPostPass &&
        sc === scene &&
        cam === mainCamera &&
        currentPreset !== "original" &&
        resolvedQuality.enablePostProcessing &&
        renderer.getRenderTarget() === null;

      if (!shouldRunPost) {
        if (sc === scene && cam === mainCamera && !inPostPass) {
          archUniforms.uLinearOutput.value = 0.0;
          if (renderer.domElement) {
            renderer.domElement.dataset.archvizPost =
              currentPreset === "original" ? "bypass" : "fast-single-pass";
          }
        }
        origBound(sc, cam);
        return;
      }

      inPostPass = true;
      const useLinearHdr = resolvedQuality.useLinearHdr && pipeline.supportsHalfFloat;
      archUniforms.uLinearOutput.value = useLinearHdr ? 1.0 : 0.0;
      try {
        const isNight = (sharedSurfaceUniforms?.dusk.value ?? 0) > 0.5;
        pipeline.renderFrame({
          origRender: (s, c) =>
            origBound(s as unknown as T.Object3D, c as unknown as T.Camera),
          scene: sc as unknown as import("three").Scene,
          camera: cam as unknown as import("three").PerspectiveCamera,
          preset: currentPreset,
          night: isNight,
          // Exposure is already baked into scene shaders in linear HDR mode -> pass 1.0 to avoid double exposure!
          toneExposure: 1.0,
          saturation: archUniforms.uSaturation.value,
          quality: resolvedQuality,
          linearSceneOutput: useLinearHdr,
        });
        if (renderer.domElement) {
          renderer.domElement.dataset.archvizPost = useLinearHdr
            ? "active-hdr"
            : "active-sdr";
        }
      } finally {
        archUniforms.uLinearOutput.value = 0.0;
        inPostPass = false;
      }
    };

    queueMicrotask(() => {
      if (!disposed) app.redraw();
    });
  }

  function enhanceEntranceDoorMesh(mesh: T.Mesh) {
    if (upgradedDoors.has(mesh)) return;
    const mat = mesh.material as T.MeshLambertMaterial | undefined;
    if (!mat || mat.type !== "MeshLambertMaterial") return;
    if (mat.color?.getHex() !== 0x604231) return;

    if (!doorWoodTex) {
      doorWoodTex = createEntranceDoorWoodTexture(256);
    }
    if (!doorMat) {
      doorMat = new T.MeshStandardMaterial({
        map: doorWoodTex,
        color: 0xffffff,
        roughness: 0.44,
        metalness: 0.04,
      });
    }
    if (!brassHandleMat) {
      brassHandleMat = new T.MeshStandardMaterial({
        color: 0xd4b47c,
        roughness: 0.26,
        metalness: 0.85,
      });
    }
    if (!doorHandleGeo) {
      doorHandleGeo = new T.BoxGeometry(0.115, 0.018, 0.016);
    }
    if (!doorRosetteGeo) {
      doorRosetteGeo = new T.CylinderGeometry(0.024, 0.024, 0.012, 16);
      doorRosetteGeo.rotateX(Math.PI / 2);
    }

    const origMat = mat;
    mesh.material = doorMat;

    // Add brushed champagne-brass lever handle on both interior & hallway faces
    const handles: T.Object3D[] = [];
    for (const side of [-1, 1]) {
      const rosette = new T.Mesh(doorRosetteGeo, brassHandleMat);
      rosette.position.set(0.36, side * 0.032, -0.05);
      rosette.raycast = () => {};
      mesh.add(rosette);
      handles.push(rosette);

      const lever = new T.Mesh(doorHandleGeo, brassHandleMat);
      lever.position.set(0.32, side * 0.052, -0.05);
      lever.raycast = () => {};
      mesh.add(lever);
      handles.push(lever);
    }

    upgradedDoors.set(mesh, { origMat, handles });
  }

  function patchSurfaceMaterial(mat: T.ShaderMaterial) {
    if (patchedMaterials.has(mat)) return;
    patchedMaterials.set(mat, mat.fragmentShader);

    if (!sharedSurfaceUniforms && mat.uniforms.dusk && mat.uniforms.mirrorPlane && mat.uniforms.reflecting) {
      sharedSurfaceUniforms = {
        dusk: mat.uniforms.dusk as { value: number },
        mirrorPlane: mat.uniforms.mirrorPlane as { value: T.Vector4 },
        reflecting: mat.uniforms.reflecting as { value: number },
      };
    }

    mat.uniforms.uArchEnabled = archUniforms.uArchEnabled;
    mat.uniforms.uKeyDir = archUniforms.uKeyDir;
    mat.uniforms.uKeyColor = archUniforms.uKeyColor;
    mat.uniforms.uFillColor = archUniforms.uFillColor;
    mat.uniforms.uBounceColor = archUniforms.uBounceColor;
    mat.uniforms.uExposure = archUniforms.uExposure;
    mat.uniforms.uAoPower = archUniforms.uAoPower;
    mat.uniforms.uSpecGain = archUniforms.uSpecGain;
    mat.uniforms.uEnvGain = archUniforms.uEnvGain;
    mat.uniforms.uSheenGain = archUniforms.uSheenGain;
    mat.uniforms.uWarmth = archUniforms.uWarmth;
    mat.uniforms.uSaturation = archUniforms.uSaturation;
    mat.uniforms.uLinearOutput = archUniforms.uLinearOutput;

    mat.fragmentShader = upgradedShader;
    mat.needsUpdate = true;
  }

  function syncFurnitureShaderUniforms(sm: T.ShaderMaterial) {
    sm.uniforms.uArchEnabled = archUniforms.uArchEnabled;
    sm.uniforms.uKeyDir = archUniforms.uKeyDir;
    sm.uniforms.uExposure = archUniforms.uExposure;
    sm.uniforms.uWarmth = archUniforms.uWarmth;
    sm.uniforms.uSaturation = archUniforms.uSaturation;
    if ("uKeyColor" in sm.uniforms) sm.uniforms.uKeyColor = archUniforms.uKeyColor;
    if ("uFillColor" in sm.uniforms) sm.uniforms.uFillColor = archUniforms.uFillColor;
    if ("uBounceColor" in sm.uniforms) sm.uniforms.uBounceColor = archUniforms.uBounceColor;
    if ("uSpecGain" in sm.uniforms) sm.uniforms.uSpecGain = archUniforms.uSpecGain;
    if ("uEnvGain" in sm.uniforms) sm.uniforms.uEnvGain = archUniforms.uEnvGain;
    if ("uSheenGain" in sm.uniforms) sm.uniforms.uSheenGain = archUniforms.uSheenGain;
    if ("uLinearOutput" in sm.uniforms) sm.uniforms.uLinearOutput = archUniforms.uLinearOutput;
  }

  function updateUnitShadowInstances(unit: number) {
    const unitPieces = FLOOR_PIECES_BY_UNIT.get(unit);
    if (!unitPieces || !sharedSurfaceUniforms) return;

    let hash = "";
    for (let i = 0; i < unitPieces.length; i++) {
      const m = app.editor.position(unitPieces[i]);
      hash += `${Math.round(m[0] * 100)},${Math.round(m[1] * 100)},${Math.round(m[2] * 100)},${Math.round(m[3])}|`;
    }

    const existing = shadowUnitMeshes.get(unit);
    if (existing && existing.lastHash === hash) return;

    const specs: ContactShadowSpec[] = computeFurnitureContactShadowSpecs({
      pieces: unitPieces,
      unit,
      getMove: (p) => app.editor.position(p as Piece),
    });

    if (specs.length === 0) {
      if (existing) {
        existing.mesh.count = 0;
        existing.lastHash = hash;
      }
      return;
    }

    let entry = existing;
    if (!entry || specs.length > entry.capacity) {
      if (entry) {
        scene.remove(entry.mesh);
        entry.geo.dispose();
        entry.mat.dispose();
      }
      const capacity = Math.max(specs.length + 12, 48);
      const geo = new T.PlaneGeometry(1, 1);
      const paramArray = new Float32Array(capacity * 2);
      const paramAttr = new T.InstancedBufferAttribute(paramArray, 2);
      geo.setAttribute("aShadowParams", paramAttr);

      const mat = new T.ShaderMaterial({
        vertexShader: CONTACT_SHADOW_VERT,
        fragmentShader: CONTACT_SHADOW_FRAG,
        uniforms: {
          uMirrorPlane: sharedSurfaceUniforms.mirrorPlane,
          uReflecting: sharedSurfaceUniforms.reflecting,
          uDusk: sharedSurfaceUniforms.dusk,
          uShadowOpacity: shadowOpacityUniform,
        },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });

      const mesh = new T.InstancedMesh(geo, mat, capacity);
      mesh.name = `archviz-contact-shadows-u${unit}`;
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      mesh.raycast = () => {};
      scene.add(mesh);

      entry = { mesh, geo, mat, paramAttr, capacity, lastHash: "" };
      shadowUnitMeshes.set(unit, entry);
    }

    const params = entry.paramAttr.array as Float32Array;
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      _pos.set(s.x, s.y, s.z);
      _quat.setFromAxisAngle(_zAxis, s.yawRad);
      _scale.set(s.width, s.depth, 1);
      _mat4.compose(_pos, _quat, _scale);
      entry.mesh.setMatrixAt(i, _mat4);
      params[i * 2] = s.shape;
      params[i * 2 + 1] = s.strength;
    }
    entry.mesh.count = specs.length;
    entry.mesh.instanceMatrix.needsUpdate = true;
    entry.paramAttr.needsUpdate = true;
    entry.lastHash = hash;
  }

  function scanScene(force = false) {
    if (disposed) return;

    const childCount = scene.children.length;
    if (force || childCount !== lastSceneChildCount) {
      lastSceneChildCount = childCount;

      scene.traverse((obj) => {
        const mesh = obj as T.Mesh;
        if (!mesh.isMesh || !mesh.material) return;

        enhanceEntranceDoorMesh(mesh);

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (isSelviSurfaceMaterial(m)) {
            patchSurfaceMaterial(m);
          } else {
            const sm = m as T.ShaderMaterial;
            if (sm.isShaderMaterial && sm.uniforms?.uSofaArchSync) {
              syncFurnitureShaderUniforms(sm);
            }
          }
        }
      });

      for (const child of scene.children) {
        if (!(child instanceof T.Group)) continue;
        if (knownZoneUnits.has(child)) continue;
        const unit = detectZoneUnit(child, mountedUnits, app);
        if (unit !== null) {
          knownZoneUnits.set(child, unit);
          mountedUnits.add(unit);
        }
      }
    }

    for (const unit of mountedUnits) {
      updateUnitShadowInstances(unit);
    }
  }

  const syncGeo = new T.BufferGeometry();
  syncGeo.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]), 3),
  );
  const syncMat = new T.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
  });
  const syncSentinel = new T.Mesh(syncGeo, syncMat);
  syncSentinel.name = "archviz-realism-sync";
  syncSentinel.frustumCulled = false;
  syncSentinel.renderOrder = -999;
  syncSentinel.raycast = () => {};
  syncSentinel.onBeforeRender = (renderer) => {
    attachPostPipelineIfNeeded(renderer);
    scanScene(false);
  };
  scene.add(syncSentinel);

  scanScene(true);
  app.redraw();
  const warmTimer = window.setTimeout(() => {
    if (!disposed) {
      scanScene(true);
      app.redraw();
    }
  }, 450);

  return {
    setPreset(preset: RenderLookPreset) {
      if (disposed) return;
      currentPreset = preset;
      const profile = getArchvizProfile(preset);
      applyProfileToUniforms(archUniforms, profile);
      shadowOpacityUniform.value = profile.contactShadowOpacity;
      scanScene(false);
      app.redraw();
    },
    setQuality(quality: RenderQualitySetting) {
      if (disposed) return;
      qualitySetting = quality;
      refreshResolvedQuality(true);
      app.redraw();
    },
    getResolvedQuality() {
      return resolvedQuality;
    },
    scan() {
      scanScene(true);
      app.redraw();
    },
    dispose() {
      disposed = true;
      window.clearTimeout(warmTimer);

      if (attachedRenderer && originalRenderFn) {
        attachedRenderer.render = originalRenderFn;
        attachedRenderer = null;
        originalRenderFn = null;
      }
      postPipeline?.dispose();
      postPipeline = null;

      scene.remove(syncSentinel);
      syncGeo.dispose();
      syncMat.dispose();

      for (const [doorMesh, entry] of upgradedDoors.entries()) {
        doorMesh.material = entry.origMat;
        for (const h of entry.handles) doorMesh.remove(h);
      }
      upgradedDoors.clear();
      doorWoodTex?.dispose();
      doorMat?.dispose();
      brassHandleMat?.dispose();
      doorHandleGeo?.dispose();
      doorRosetteGeo?.dispose();

      for (const entry of shadowUnitMeshes.values()) {
        scene.remove(entry.mesh);
        entry.geo.dispose();
        entry.mat.dispose();
      }
      shadowUnitMeshes.clear();

      for (const [mat, origFrag] of patchedMaterials.entries()) {
        mat.fragmentShader = origFrag;
        mat.needsUpdate = true;
      }
      patchedMaterials.clear();
      app.redraw();
    },
  };
}
