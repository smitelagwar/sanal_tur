import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeBakedLightingRig,
  detectEnvMapFormat,
  resolveBakedLightmapUrl,
} from "@/lib/sanal-tur/glb-baked-lighting";
import {
  buildSplatBasisMatrix,
  createSplatSortScratch,
  encodeSplatBuffer,
  parseSplatAuto,
  parseSplatBuffer,
  SH_C0,
  sortSplatsByDepth,
  SPLAT_FRAGMENT_SHADER,
  SPLAT_RECORD_BYTES,
  SPLAT_VERTEX_SHADER,
  writeSplatCovariance3D,
} from "@/lib/sanal-tur/gaussian-splat";
import { validateTourPack } from "@/lib/sanal-tur/tour-pack";

function buildSyntheticBinaryPly(
  vertices: {
    x: number;
    y: number;
    z: number;
    r: number;
    g: number;
    b: number;
    alpha: number;
    sx: number;
    sy: number;
    sz: number;
    qw: number;
    qx: number;
    qy: number;
    qz: number;
  }[],
): ArrayBuffer {
  const header = [
    "ply",
    "format binary_little_endian 1.0",
    `element vertex ${vertices.length}`,
    "property float x",
    "property float y",
    "property float z",
    "property float f_dc_0",
    "property float f_dc_1",
    "property float f_dc_2",
    "property float f_rest_0",
    "property float opacity",
    "property float scale_0",
    "property float scale_1",
    "property float scale_2",
    "property float rot_0",
    "property float rot_1",
    "property float rot_2",
    "property float rot_3",
    "end_header\n",
  ].join("\n");

  const headerBytes = new TextEncoder().encode(header);
  const floatsPerVertex = 15;
  const bodyBytes = vertices.length * floatsPerVertex * 4;
  const buf = new ArrayBuffer(headerBytes.byteLength + bodyBytes);
  new Uint8Array(buf).set(headerBytes, 0);

  const view = new DataView(buf, headerBytes.byteLength);
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    const base = i * floatsPerVertex * 4;
    const clampedA = Math.max(0.001, Math.min(0.999, v.alpha));
    const opacityLogit = Math.log(clampedA / (1 - clampedA));
    const vals = [
      v.x,
      v.y,
      v.z,
      (v.r - 0.5) / SH_C0,
      (v.g - 0.5) / SH_C0,
      (v.b - 0.5) / SH_C0,
      0.0,
      opacityLogit,
      Math.log(v.sx),
      Math.log(v.sy),
      Math.log(v.sz),
      v.qw,
      v.qx,
      v.qy,
      v.qz,
    ];
    for (let k = 0; k < vals.length; k++) {
      view.setFloat32(base + k * 4, vals[k], true);
    }
  }
  return buf;
}

describe("Stage 3: HDRI/EXR IBL & Cycles Baked Lightmap Engine", () => {
  it("detects .hdr, .exr, and equirectangular image formats cleanly", () => {
    assert.equal(detectEnvMapFormat("/tours/demo/studio.hdr"), "hdr");
    assert.equal(detectEnvMapFormat("/tours/demo/sky.EXR?v=2"), "exr");
    assert.equal(detectEnvMapFormat("/tours/demo/env.webp"), "equirect-image");
    assert.equal(detectEnvMapFormat("/tours/demo/env.png"), "equirect-image");
    assert.equal(detectEnvMapFormat("/tours/demo/scene.glb"), "unknown");
    assert.equal(detectEnvMapFormat(undefined), "unknown");
  });

  it("resolves baked lightmap URLs with exact -> substring -> wildcard precedence", () => {
    const lightmaps = {
      "*": "/tours/demo/lm-all.png",
      salon_duvar: "/tours/demo/lm-salon-duvar.png",
      parke: "/tours/demo/lm-parke.png",
      Mat_Tavan: "/tours/demo/lm-tavan.png",
    };

    assert.equal(
      resolveBakedLightmapUrl({ meshName: "salon_duvar", lightmaps }),
      "/tours/demo/lm-salon-duvar.png",
    );
    assert.equal(
      resolveBakedLightmapUrl({
        meshName: "mesh_01",
        materialName: "mat_tavan",
        lightmaps,
      }),
      "/tours/demo/lm-tavan.png",
    );
    assert.equal(
      resolveBakedLightmapUrl({
        meshName: "zemin_parke_oak",
        lightmaps,
      }),
      "/tours/demo/lm-parke.png",
    );
    assert.equal(
      resolveBakedLightmapUrl({ meshName: "koltuk_02", lightmaps }),
      "/tours/demo/lm-all.png",
    );
    assert.equal(
      resolveBakedLightmapUrl({ meshName: "koltuk_02", lightmaps: {} }),
      null,
    );
  });

  it("calibrates realtime, baked-lightmap, and baked-unlit lighting rigs without double-darkening", () => {
    const rt = computeBakedLightingRig({
      mode: "realtime",
      night: false,
      preset: "render",
      hasCustomEnvMap: true,
      envMapIntensity: 1.2,
    });
    assert.equal(rt.castDynamicShadows, true);
    assert.equal(rt.usePostPipeline, true);
    assert.ok(rt.sunIntensity > 1.0);
    assert.ok(rt.environmentIntensity > 1.1);

    const bakedLm = computeBakedLightingRig({
      mode: "baked-lightmap",
      night: false,
      preset: "render",
      hasCustomEnvMap: true,
      lightmapIntensity: 1.25,
    });
    assert.equal(bakedLm.castDynamicShadows, false);
    assert.equal(bakedLm.ambientIntensity, 0);
    assert.ok(bakedLm.sunIntensity < 0.35);
    assert.ok(bakedLm.lightmapIntensity > 0.9 && bakedLm.lightmapIntensity < 1.2);

    const unlit = computeBakedLightingRig({
      mode: "baked-unlit",
      night: false,
      preset: "original",
      hasCustomEnvMap: false,
    });
    assert.equal(unlit.ambientIntensity, 0);
    assert.equal(unlit.hemiIntensity, 0);
    assert.equal(unlit.sunIntensity, 0);
    assert.equal(unlit.castDynamicShadows, false);
    assert.equal(unlit.usePostPipeline, false);
  });
});

describe("Stage 3: Native 3D Gaussian Splatting Engine (.splat & .ply)", () => {
  it("round-trips 32-byte .splat encoding and parsing with bounds & covariance", () => {
    const buf = encodeSplatBuffer([
      {
        x: 1.5,
        y: 2.0,
        z: -3.0,
        sx: 0.2,
        sy: 0.1,
        sz: 0.05,
        r: 220,
        g: 180,
        b: 140,
        a: 245,
        qw: 1,
        qx: 0,
        qy: 0,
        qz: 0,
      },
      {
        x: -1.0,
        y: 0.5,
        z: 1.0,
        sx: 0.15,
        sy: 0.15,
        sz: 0.15,
        r: 60,
        g: 95,
        b: 150,
        a: 200,
      },
    ]);
    assert.equal(buf.byteLength, 2 * SPLAT_RECORD_BYTES);

    const cloud = parseSplatBuffer(buf, { upAxis: "y", scale: 1 });
    assert.equal(cloud.count, 2);
    assert.ok(Math.abs(cloud.positions[0] - 1.5) < 1e-5);
    assert.ok(Math.abs(cloud.positions[1] - 2.0) < 1e-5);
    assert.ok(Math.abs(cloud.positions[2] - -3.0) < 1e-5);
    assert.equal(cloud.colors[0], 220);
    assert.equal(cloud.colors[1], 180);
    assert.equal(cloud.colors[2], 140);
    assert.equal(cloud.colors[3], 245);
    assert.ok(Math.abs(cloud.cov3d[0] - 0.04) < 1e-4);
    assert.ok(Math.abs(cloud.cov3d[3] - 0.01) < 1e-4);
    assert.ok(Math.abs(cloud.cov3d[5] - 0.0025) < 1e-4);
    assert.deepEqual(cloud.bounds.min, [-1, 0.5, -3]);
    assert.deepEqual(cloud.bounds.max, [1.5, 2, 1]);
  });

  it("normalizes COLMAP (-y) and Blender (z) coordinate conventions properly", () => {
    const basisNegY = buildSplatBasisMatrix("-y", 0);
    const px = 1,
      py = -2,
      pz = -3;
    const wy = basisNegY[3] * px + basisNegY[4] * py + basisNegY[5] * pz;
    const wz = basisNegY[6] * px + basisNegY[7] * py + basisNegY[8] * pz;
    assert.ok(Math.abs(wy - 2) < 1e-6);
    assert.ok(Math.abs(wz - 3) < 1e-6);

    const basisZ = buildSplatBasisMatrix("z", [0, 0, 0]);
    const wyZ = basisZ[3] * 1 + basisZ[4] * 2 + basisZ[5] * 3;
    const wzZ = basisZ[6] * 1 + basisZ[7] * 2 + basisZ[8] * 3;
    assert.ok(Math.abs(wyZ - 3) < 1e-6);
    assert.ok(Math.abs(wzZ - -2) < 1e-6);

    const cov = new Float32Array(6);
    writeSplatCovariance3D(basisZ, 2.0, 0.1, 0.2, 0.3, 0.7, 0.3, 0.4, 0.5, cov, 0);
    assert.ok(cov[0] > 0 && cov[3] > 0 && cov[5] > 0);
  });

  it("parses standard 3DGS binary little-endian .ply files via parseSplatAuto", () => {
    const plyBuf = buildSyntheticBinaryPly([
      {
        x: 2.0,
        y: -1.5,
        z: -4.0,
        r: 0.8,
        g: 0.4,
        b: 0.2,
        alpha: 0.9,
        sx: 0.12,
        sy: 0.08,
        sz: 0.04,
        qw: 1,
        qx: 0,
        qy: 0,
        qz: 0,
      },
    ]);

    const cloud = parseSplatAuto(plyBuf, "/tours/demo/scan.ply", {
      upAxis: "-y",
    });
    assert.equal(cloud.count, 1);
    assert.ok(Math.abs(cloud.positions[0] - 2.0) < 1e-4);
    assert.ok(Math.abs(cloud.positions[1] - 1.5) < 1e-4);
    assert.ok(Math.abs(cloud.positions[2] - 4.0) < 1e-4);
    assert.ok(Math.abs(cloud.colors[0] - Math.round(0.8 * 255)) <= 2);
    assert.ok(Math.abs(cloud.colors[1] - Math.round(0.4 * 255)) <= 2);
    assert.ok(Math.abs(cloud.colors[2] - Math.round(0.2 * 255)) <= 2);
    assert.ok(Math.abs(cloud.colors[3] - Math.round(0.9 * 255)) <= 2);
  });

  it("sorts splats back-to-front in O(N) via 16-bit counting radix sort and culls behind-camera splats", () => {
    const identityView = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ];
    const positions = new Float32Array([
      0, 0, -2.0,
      0, 0, -12.0,
      0, 0, 3.0,
      0, 0, -6.5,
      0, 0, -0.5,
    ]);
    const out = new Float32Array(5);
    const scratch = createSplatSortScratch(5);

    const visible = sortSplatsByDepth(positions, 5, identityView, out, scratch);
    assert.equal(visible, 4);
    assert.deepEqual(Array.from(out.subarray(0, visible)), [1, 3, 0, 4]);
  });

  it("ships valid GLSL 3.00 ES EWA splat shaders", () => {
    assert.ok(SPLAT_VERTEX_SHADER.includes("texelFetch(uTexPos"));
    assert.ok(SPLAT_VERTEX_SHADER.includes("in float aSplatIndex;"));
    assert.ok(SPLAT_FRAGMENT_SHADER.includes("out vec4 fragColor;"));
    assert.ok(SPLAT_FRAGMENT_SHADER.includes("exp(-0.5 * r2)"));
  });
});

describe("Stage 3: TourPack v1 Schema Validation (Baked GLB + Gaussian Splat)", () => {
  const basePack = {
    schema: "tour-pack-v1",
    id: "ornek-stage3",
    slug: "ornek-stage3",
    sceneVersion: "stage3-v1",
    title: "Örnek Stage 3",
    floorLabel: "Zemin Kat",
    unitCountLabel: "1 daire",
    defaultUnit: 1,
    units: [1],
    coverImage: "/tours/ornek-stage3/kapak.png",
    gallery: [
      {
        id: "g1",
        src: "/tours/ornek-stage3/kapak.png",
        title: "Salon",
      },
    ],
    rooms: [{ id: 1, unit: 1, label: "Salon", area: 28, x: 0, y: 0, yaw: 0 }],
    plan: { kind: "auto-rooms" as const },
    capabilities: {
      personalLayouts: false,
      namedVersions: false,
      liveTour: false,
      comparison: false,
      furnitureEditor: false,
      laserTools: false,
      cabinetBuilder: false,
      metraj: false,
      shareQr: true,
    },
  };

  it("validates a baked-lightmap glb-scene-v1 TourPack with .hdr and day/night lightmaps", () => {
    const res = validateTourPack({
      ...basePack,
      driver: "glb-scene-v1",
      glb: {
        sceneUrl: "/tours/ornek-stage3/scene.glb",
        envMapUrl: "/tours/ornek-stage3/studio.hdr",
        nightEnvMapUrl: "/tours/ornek-stage3/night.exr",
        envMapBackground: true,
        envMapIntensity: 1.15,
        lightingMode: "baked-lightmap",
        lightmaps: { "*": "/tours/ornek-stage3/lm-day.png" },
        nightLightmaps: { "*": "/tours/ornek-stage3/lm-night.png" },
        lightmapIntensity: 1.2,
      },
    });
    assert.equal(res.ok, true);
  });

  it("rejects invalid envMapUrl extensions on glb-scene-v1", () => {
    const res = validateTourPack({
      ...basePack,
      driver: "glb-scene-v1",
      glb: {
        sceneUrl: "/tours/ornek-stage3/scene.glb",
        envMapUrl: "/tours/ornek-stage3/not-an-env.glb",
      },
    });
    assert.equal(res.ok, false);
  });

  it("validates a gaussian-splat-v1 TourPack (.splat and .ply) and rejects missing splat config", () => {
    const okSplat = validateTourPack({
      ...basePack,
      driver: "gaussian-splat-v1",
      splat: {
        splatUrl: "/tours/ornek-stage3/room.splat",
        nightSplatUrl: "/tours/ornek-stage3/room-night.ply",
        upAxis: "-y",
        scale: 1,
        splatScale: 1.05,
      },
    });
    assert.equal(okSplat.ok, true);

    const badMissing = validateTourPack({
      ...basePack,
      driver: "gaussian-splat-v1",
    });
    assert.equal(badMissing.ok, false);

    const badExt = validateTourPack({
      ...basePack,
      driver: "gaussian-splat-v1",
      splat: {
        splatUrl: "/tours/ornek-stage3/room.glb",
      },
    });
    assert.equal(badExt.ok, false);
  });
});
