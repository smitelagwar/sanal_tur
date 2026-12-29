"use client";

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import type { RenderLookPreset } from "@/lib/sanal-tur/pano-walk";
import {
  classifyGlbArchvizMaterial,
  getArchvizProfile,
} from "@/lib/sanal-tur/archviz-realism";
import { createArchvizPostPipeline } from "@/lib/sanal-tur/archviz-post-runtime";
import { readSahneSettings } from "@/lib/sanal-tur/settings";
import {
  probeWebGLHardware,
  resolveRenderQualityProfile,
} from "@/lib/sanal-tur/render-quality";
import {
  computeBakedLightingRig,
  detectEnvMapFormat,
  resolveBakedLightmapUrl,
} from "@/lib/sanal-tur/glb-baked-lighting";
import type {
  TourPackGlbConfig,
  TourPackGlbLightingMode,
} from "@/lib/sanal-tur/tour-pack";

type ProceduralBumpKind = "wood" | "fabric" | "stone" | "plaster" | "brushed";

function makeProceduralBumpTexture(
  kind: ProceduralBumpKind,
  maxAniso: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 128;
      if (kind === "wood") {
        const grain = Math.sin(x * 0.42 + Math.sin(y * 0.06) * 4.5) * 28;
        const fine = Math.sin(x * 1.9 + y * 0.12) * 10;
        v = 128 + grain + fine;
      } else if (kind === "fabric") {
        const warp = Math.sin(x * 1.57) * 20;
        const weft = Math.sin(y * 1.57) * 20;
        const weave =
          ((Math.floor(x / 2) + Math.floor(y / 2)) & 1) === 0 ? warp : weft;
        v = 128 + weave + Math.sin(x * 0.37 + y * 0.29) * 8;
      } else if (kind === "stone") {
        const vein =
          Math.sin(x * 0.08 + y * 0.05 + Math.sin(y * 0.14) * 3.0) * 18;
        const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
        v = 128 + vein + (grain - 0.5) * 16;
      } else if (kind === "brushed") {
        const streak = Math.sin(y * 2.4 + Math.sin(x * 0.05) * 2.0) * 14;
        v = 128 + streak;
      } else {
        const n1 = Math.sin(x * 0.31) * Math.cos(y * 0.29) * 10;
        const n2 =
          ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 14 - 7;
        v = 128 + n1 + n2;
      }
      const c = Math.max(0, Math.min(255, Math.round(v)));
      const o = (y * size + x) * 4;
      d[o] = c;
      d[o + 1] = c;
      d[o + 2] = c;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === "fabric" ? 6 : 3, kind === "fabric" ? 6 : 3);
  tex.anisotropy = Math.min(8, maxAniso);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

async function loadEquirectPmrem(
  renderer: THREE.WebGLRenderer,
  url: string,
): Promise<THREE.WebGLRenderTarget | null> {
  const fmt = detectEnvMapFormat(url);
  if (fmt === "unknown") return null;

  let rawTex: THREE.Texture | null = null;
  try {
    if (fmt === "hdr") {
      rawTex = await new RGBELoader().loadAsync(url);
    } else if (fmt === "exr") {
      rawTex = await new EXRLoader().loadAsync(url);
    } else {
      rawTex = await new THREE.TextureLoader().loadAsync(url);
      rawTex.colorSpace = THREE.SRGBColorSpace;
    }
    rawTex.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const target = pmrem.fromEquirectangular(rawTex);
    rawTex.dispose();
    pmrem.dispose();
    return target;
  } catch {
    rawTex?.dispose();
    return null;
  }
}

async function loadLightmapTexture(
  url: string,
  maxAniso: number,
): Promise<THREE.Texture | null> {
  const fmt = detectEnvMapFormat(url);
  try {
    let tex: THREE.Texture;
    if (fmt === "hdr") {
      tex = await new RGBELoader().loadAsync(url);
      tex.colorSpace = THREE.LinearSRGBColorSpace;
    } else if (fmt === "exr") {
      tex = await new EXRLoader().loadAsync(url);
      tex.colorSpace = THREE.LinearSRGBColorSpace;
    } else {
      tex = await new THREE.TextureLoader().loadAsync(url);
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.flipY = false;
    tex.channel = 1;
    tex.anisotropy = Math.min(8, maxAniso);
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

export type GlbArchvizEnvHandle = {
  applyPreset: (
    preset: RenderLookPreset,
    night: boolean,
    dayExposure?: number,
    nightExposure?: number,
    dollhouseActive?: boolean,
  ) => void;
  upgradeLoadedRoot: (
    root: THREE.Object3D,
    movableMeshes: readonly THREE.Object3D[],
  ) => void;
  renderFrame: (
    camera: THREE.PerspectiveCamera,
    preset: RenderLookPreset,
    night: boolean,
    bypassPost?: boolean,
  ) => void;
  dispose: () => void;
};

type LightmappedMaterialBinding = {
  material: THREE.MeshStandardMaterial;
  dayUrl: string | null;
  nightUrl: string | null;
};

export function createGlbArchvizEnvironment(params: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  ambientLight?: THREE.AmbientLight;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  glbConfig?: Partial<TourPackGlbConfig>;
}): GlbArchvizEnvHandle {
  const { renderer, scene, ambientLight, sunLight, hemiLight, glbConfig } = params;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  let disposed = false;
  let effectiveMode: TourPackGlbLightingMode = glbConfig?.lightingMode ?? "realtime";
  let lastPreset: RenderLookPreset = "render";
  let lastNight = false;
  let lastDayExposure = glbConfig?.dayExposure ?? 1.08;
  let lastNightExposure = glbConfig?.nightExposure ?? 0.72;
  let lastDollhouse = false;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sunLight.castShadow = effectiveMode === "realtime";
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 2.4;
  scene.add(sunLight.target);

  const initPmrem = new THREE.PMREMGenerator(renderer);
  const fallbackEnvTarget = initPmrem.fromScene(new RoomEnvironment(), 0.04);
  initPmrem.dispose();
  scene.environment = fallbackEnvTarget.texture;

  let dayEnvTarget: THREE.WebGLRenderTarget | null = null;
  let nightEnvTarget: THREE.WebGLRenderTarget | null = null;

  const glbHardware = probeWebGLHardware(renderer);
  const glbQuality = resolveRenderQualityProfile(
    readSahneSettings().renderQuality,
    glbHardware,
  );
  const postPipeline = createArchvizPostPipeline({
    THREE,
    renderer,
    upAxis: "y",
    sceneColorSpace: "linear",
  });
  const origRender = renderer.render.bind(renderer);
  const sceneBoundsCenter = new THREE.Vector3(0, 1.2, 0);
  let sceneSpan = 14;

  const bumpCache = new Map<ProceduralBumpKind, THREE.CanvasTexture>();
  const getBump = (kind: ProceduralBumpKind) => {
    let tex = bumpCache.get(kind);
    if (!tex) {
      tex = makeProceduralBumpTexture(kind, maxAniso);
      bumpCache.set(kind, tex);
    }
    return tex;
  };

  const lightmapCache = new Map<string, THREE.Texture>();
  const lightmapBindings: LightmappedMaterialBinding[] = [];

  const shadowGroup = new THREE.Group();
  shadowGroup.name = "glb-archviz-contact-shadows";
  scene.add(shadowGroup);
  const shadowGeos: THREE.BufferGeometry[] = [];
  const shadowMats: THREE.Material[] = [];

  const shadowTex = (() => {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.5,
    );
    grad.addColorStop(0, "rgba(18, 12, 8, 0.50)");
    grad.addColorStop(0.55, "rgba(18, 12, 8, 0.24)");
    grad.addColorStop(1, "rgba(18, 12, 8, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  })();

  let currentEnvIntensity = 0.85;
  let currentLightmapIntensity = glbConfig?.lightmapIntensity ?? 1.15;
  const upgradedMats = new Set<THREE.Material>();

  const syncActiveEnvironment = () => {
    if (disposed) return;
    const activeTarget = lastNight
      ? (nightEnvTarget ?? dayEnvTarget ?? fallbackEnvTarget)
      : (dayEnvTarget ?? fallbackEnvTarget);
    scene.environment = activeTarget.texture;
    if (glbConfig?.envMapBackground && !lastDollhouse && (dayEnvTarget || nightEnvTarget)) {
      scene.background = activeTarget.texture;
      if ("backgroundBlurriness" in scene) {
        (scene as unknown as { backgroundBlurriness: number }).backgroundBlurriness = 0.06;
      }
    }
  };

  const syncActiveLightmaps = () => {
    if (disposed) return;
    for (const b of lightmapBindings) {
      const targetUrl = lastNight ? (b.nightUrl ?? b.dayUrl) : b.dayUrl;
      if (!targetUrl) continue;
      const tex = lightmapCache.get(targetUrl);
      if (tex && b.material.lightMap !== tex) {
        b.material.lightMap = tex;
        b.material.needsUpdate = true;
      }
      b.material.lightMapIntensity = currentLightmapIntensity;
    }
  };

  const applyRigNow = () => {
    if (disposed) return;
    const profile = getArchvizProfile(lastPreset);
    const hasCustomEnvMap = Boolean(
      lastNight ? (nightEnvTarget ?? dayEnvTarget) : dayEnvTarget,
    );
    const rig = computeBakedLightingRig({
      mode: effectiveMode,
      night: lastNight,
      preset: lastPreset,
      hasCustomEnvMap,
      envMapIntensity: glbConfig?.envMapIntensity,
      lightmapIntensity: glbConfig?.lightmapIntensity,
    });

    const baseExp = lastNight ? lastNightExposure : lastDayExposure;
    renderer.toneMappingExposure =
      baseExp *
      (lastPreset === "original" ? 1.0 : profile.exposure * rig.exposureScale);

    currentEnvIntensity = rig.environmentIntensity;
    currentLightmapIntensity = rig.lightmapIntensity;

    if ("environmentIntensity" in scene) {
      (scene as unknown as { environmentIntensity: number }).environmentIntensity =
        currentEnvIntensity;
    }

    if (ambientLight) {
      ambientLight.intensity = rig.ambientIntensity;
    }
    hemiLight.intensity = rig.hemiIntensity;
    sunLight.intensity = rig.sunIntensity;

    if (!lastNight) {
      sunLight.color.setRGB(
        Math.min(1, profile.keyColor[0]),
        Math.min(1, profile.keyColor[1]),
        Math.min(1, profile.keyColor[2]),
      );
      const sunDist = Math.max(14, sceneSpan * 1.4);
      sunLight.position.set(
        sceneBoundsCenter.x + profile.keyDir[0] * sunDist,
        sceneBoundsCenter.y + Math.max(5, profile.keyDir[2] * sunDist),
        sceneBoundsCenter.z + profile.keyDir[1] * sunDist,
      );
      sunLight.target.position.copy(sceneBoundsCenter);
      sunLight.target.updateMatrixWorld();
      hemiLight.color.setRGB(
        Math.min(1, profile.fillColor[0]),
        Math.min(1, profile.fillColor[1]),
        Math.min(1, profile.fillColor[2]),
      );
    }

    sunLight.castShadow = rig.castDynamicShadows;
    shadowGroup.visible = rig.showContactShadows;
    syncActiveEnvironment();
    syncActiveLightmaps();
  };

  if (glbConfig?.envMapUrl) {
    void loadEquirectPmrem(renderer, glbConfig.envMapUrl).then((target) => {
      if (disposed) {
        target?.dispose();
        return;
      }
      if (target) {
        dayEnvTarget = target;
        applyRigNow();
      }
    });
  }
  if (glbConfig?.nightEnvMapUrl) {
    void loadEquirectPmrem(renderer, glbConfig.nightEnvMapUrl).then((target) => {
      if (disposed) {
        target?.dispose();
        return;
      }
      if (target) {
        nightEnvTarget = target;
        applyRigNow();
      }
    });
  }

  return {
    upgradeLoadedRoot(
      root: THREE.Object3D,
      movableMeshes: readonly THREE.Object3D[],
    ) {
      let totalMeshes = 0;
      let basicUnlitMeshes = 0;
      const urlsToLoad = new Set<string>();

      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        totalMeshes++;
        const list = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        let anyTransparent = false;
        let meshUsesLightmap = false;

        for (const raw of list) {
          if ((raw as THREE.MeshStandardMaterial).transparent) {
            anyTransparent = true;
          }
          if ((raw as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
            basicUnlitMeshes++;
          }
          if (upgradedMats.has(raw)) continue;
          upgradedMats.add(raw);
          const std = raw as THREE.MeshStandardMaterial;
          if (!std.isMeshStandardMaterial) continue;

          const dayLmUrl = resolveBakedLightmapUrl({
            meshName: mesh.name,
            materialName: std.name,
            parentName: mesh.parent?.name,
            lightmaps: glbConfig?.lightmaps,
          });
          const nightLmUrl = resolveBakedLightmapUrl({
            meshName: mesh.name,
            materialName: std.name,
            parentName: mesh.parent?.name,
            lightmaps: glbConfig?.nightLightmaps,
          });

          if (dayLmUrl || nightLmUrl) {
            meshUsesLightmap = true;
            if (dayLmUrl) urlsToLoad.add(dayLmUrl);
            if (nightLmUrl) urlsToLoad.add(nightLmUrl);
            lightmapBindings.push({
              material: std,
              dayUrl: dayLmUrl,
              nightUrl: nightLmUrl,
            });
          }

          const tuning = classifyGlbArchvizMaterial({
            meshName: `${mesh.name} ${mesh.parent?.name ?? ""}`,
            materialName: std.name,
            colorHex: std.color?.getHex(),
            roughness: std.roughness,
            metalness: std.metalness,
            transparent: std.transparent,
            opacity: std.opacity,
          });

          if (!std.roughnessMap) {
            std.roughness = tuning.roughness;
          }
          if (!std.metalnessMap) {
            std.metalness = tuning.metalness;
          }
          std.envMapIntensity = tuning.envMapIntensity * currentEnvIntensity;

          if (
            !std.normalMap &&
            !std.bumpMap &&
            tuning.bumpKind !== "none" &&
            tuning.bumpScale > 0
          ) {
            std.bumpMap = getBump(tuning.bumpKind);
            std.bumpScale = tuning.bumpScale;
          }

          const phys = std as THREE.MeshPhysicalMaterial;
          if (phys.isMeshPhysicalMaterial) {
            phys.clearcoat = Math.max(phys.clearcoat ?? 0, tuning.clearcoat);
            phys.clearcoatRoughness = tuning.clearcoatRoughness;
            if (tuning.sheen > 0) {
              phys.sheen = tuning.sheen;
              phys.sheenRoughness = tuning.sheenRoughness;
              phys.sheenColor = new THREE.Color(0xf8efe2);
            }
          }

          if (std.map) {
            std.map.anisotropy = Math.min(8, maxAniso);
          }
          std.needsUpdate = true;
        }

        if (meshUsesLightmap && mesh.geometry) {
          const geom = mesh.geometry as THREE.BufferGeometry;
          if (!geom.getAttribute("uv1") && geom.getAttribute("uv")) {
            geom.setAttribute("uv1", geom.getAttribute("uv"));
          }
        }

        mesh.castShadow = effectiveMode === "realtime" && !anyTransparent;
        mesh.receiveShadow = effectiveMode === "realtime";
      });

      if (!glbConfig?.lightingMode) {
        if (lightmapBindings.length > 0) {
          effectiveMode = "baked-lightmap";
        } else if (totalMeshes > 0 && basicUnlitMeshes / totalMeshes >= 0.8) {
          effectiveMode = "baked-unlit";
        }
      }

      for (const url of urlsToLoad) {
        if (lightmapCache.has(url)) continue;
        void loadLightmapTexture(url, maxAniso).then((tex) => {
          if (disposed) {
            tex?.dispose();
            return;
          }
          if (tex) {
            lightmapCache.set(url, tex);
            syncActiveLightmaps();
          }
        });
      }

      const rootBox = new THREE.Box3().setFromObject(root);
      if (!rootBox.isEmpty()) {
        const rootSize = new THREE.Vector3();
        rootBox.getSize(rootSize);
        rootBox.getCenter(sceneBoundsCenter);
        sceneSpan = Math.max(6, Math.max(rootSize.x, rootSize.z) * 0.68);
        const shadowCam = sunLight.shadow.camera;
        shadowCam.left = -sceneSpan;
        shadowCam.right = sceneSpan;
        shadowCam.top = sceneSpan;
        shadowCam.bottom = -sceneSpan;
        shadowCam.near = 0.5;
        shadowCam.far = Math.max(48, sceneSpan * 4.5);
        shadowCam.updateProjectionMatrix();
        sunLight.target.position.copy(sceneBoundsCenter);
        sunLight.target.updateMatrixWorld();
      }

      const box = new THREE.Box3();
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      for (const m of movableMeshes) {
        box.setFromObject(m);
        if (box.isEmpty()) continue;
        box.getSize(size);
        box.getCenter(center);
        if (box.min.y > 0.25 || size.x < 0.2 || size.z < 0.2) continue;

        const geo = new THREE.PlaneGeometry(size.x * 1.28, size.z * 1.28);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const disc = new THREE.Mesh(geo, mat);
        disc.position.set(
          center.x,
          Math.max(0.008, box.min.y + 0.006),
          center.z,
        );
        disc.raycast = () => {};
        shadowGroup.add(disc);
        shadowGeos.push(geo);
        shadowMats.push(mat);
      }

      applyRigNow();
    },

    applyPreset(
      preset: RenderLookPreset,
      night: boolean,
      dayExposure = 1.08,
      nightExposure = 0.72,
      dollhouseActive = false,
    ) {
      lastPreset = preset;
      lastNight = night;
      lastDayExposure = dayExposure;
      lastNightExposure = nightExposure;
      lastDollhouse = dollhouseActive;
      applyRigNow();
    },

    renderFrame(
      camera: THREE.PerspectiveCamera,
      preset: RenderLookPreset,
      night: boolean,
      bypassPost = false,
    ) {
      if (bypassPost || preset === "original" || !glbQuality.enablePostProcessing) {
        origRender(scene, camera);
        return;
      }
      postPipeline.renderFrame({
        origRender,
        scene,
        camera,
        preset,
        night,
        toneExposure: renderer.toneMappingExposure,
        quality: glbQuality,
      });
    },

    dispose() {
      disposed = true;
      postPipeline.dispose();
      scene.remove(sunLight.target);
      scene.environment = null;
      fallbackEnvTarget.dispose();
      dayEnvTarget?.dispose();
      nightEnvTarget?.dispose();
      for (const tex of lightmapCache.values()) tex.dispose();
      lightmapCache.clear();
      lightmapBindings.length = 0;
      for (const tex of bumpCache.values()) tex.dispose();
      bumpCache.clear();
      shadowTex.dispose();
      for (const g of shadowGeos) g.dispose();
      for (const m of shadowMats) m.dispose();
      scene.remove(shadowGroup);
    },
  };
}
