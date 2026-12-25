import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { MUSTAFA_SELVI_PACK } from "../../src/lib/sanal-tur/packs/mustafa-selvi.pack";
import {
  formatTourUnitName,
  isSafeAssetPath,
  isSafeTourSlug,
  summarizeTourPack,
  TOUR_PACK_SCHEMA_VERSION,
  tourExportFilename,
  tourStorageKey,
  validateTourPack,
  type TourPack,
} from "../../src/lib/sanal-tur/tour-pack";
import { buildAutoRoomPlan } from "../../src/lib/sanal-tur/plan-auto";
import {
  classifyGlbMesh,
  computeGenericLayoutDiff,
  computeGlbLocalTransform,
  computeNearestRoom,
  formatGlbPieceLabel,
  isMovableGlbRole,
  parseGlbLayoutDraft,
  roomToWorldPosition,
  serializeGlbLayoutDraft,
  summarizeGlbSurfaceAreas,
  worldToRoomCoords,
} from "../../src/lib/sanal-tur/glb-scene-adapter";
import {
  buildTourShareBundle,
  resolveSharePreviewImage,
} from "../../src/lib/sanal-tur/share";
import {
  discoverDropInTourPacks,
  getServerTourProjectBySlug,
  getServerTourProjects,
} from "../../src/lib/sanal-tur/tour-pack-server";

function makeSampleGlbPack(overrides: Partial<TourPack> = {}): TourPack {
  return {
    schema: TOUR_PACK_SCHEMA_VERSION,
    id: "deneme-villa",
    slug: "deneme-villa",
    driver: "glb-scene-v1",
    sceneVersion: "deneme-villa-v1",
    title: "Deneme Villa",
    floorLabel: "Zemin Kat",
    tourFloorLabel: "Zemin Kat",
    unitCountLabel: "2 bölüm",
    defaultUnit: 1,
    defaultRoomLabel: "Salon",
    units: [1, 2],
    unitLabels: {
      "1": "Ana Ev",
      "2": "Misafir Evi",
    },
    coverImage: "/tours/deneme-villa/kapak.webp",
    gallery: [
      {
        id: "salon-gunduz",
        src: "/tours/deneme-villa/salon-gunduz.webp",
        title: "Salon Gündüz",
        unit: 1,
        roomLabel: "Salon",
        lighting: "day",
      },
      {
        id: "salon-gece",
        src: "/tours/deneme-villa/salon-gece.webp",
        title: "Salon Gece",
        unit: 1,
        roomLabel: "Salon",
        lighting: "night",
      },
    ],
    rooms: [
      { id: 1, unit: 1, label: "Salon", area: 32, x: 0, y: 0, eye: 1.6, yaw: 0 },
      { id: 2, unit: 1, label: "Mutfak", area: 14, x: 5, y: 0, eye: 1.6, yaw: 1.5 },
      { id: 3, unit: 2, label: "Stüdyo", area: 24, x: 12, y: 4, eye: 1.6, yaw: 3.1 },
    ],
    plan: {
      kind: "auto-rooms",
      padding: 80,
    },
    glb: {
      sceneUrl: "/tours/deneme-villa/scene.glb",
      upAxis: "y",
      eyeHeight: 1.6,
      walkSpeed: 2.35,
      dayExposure: 1.08,
      nightExposure: 0.72,
    },
    capabilities: {
      personalLayouts: true,
      namedVersions: true,
      liveTour: false,
      comparison: true,
      furnitureEditor: true,
      laserTools: false,
      cabinetBuilder: false,
      metraj: true,
      shareQr: true,
    },
    ...overrides,
  };
}

test("MUSTAFA_SELVI_PACK passes TourPack v1 validation and summarizes cleanly", () => {
  const res = validateTourPack(MUSTAFA_SELVI_PACK);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const summary = summarizeTourPack(res.pack);
  assert.equal(summary.schema, "tour-pack-v1");
  assert.equal(summary.slug, "mustafa-selvi");
  assert.equal(summary.driver, "selvi-kat-bin-v1");
  assert.equal(summary.unitCount, MUSTAFA_SELVI_PACK.units.length);
  assert.equal(summary.roomCount, MUSTAFA_SELVI_PACK.rooms.length);
  assert.equal(summary.galleryCount, MUSTAFA_SELVI_PACK.gallery.length);
  assert.equal(summary.capabilities.liveTour, true);
});

test("valid glb-scene-v1 TourPack validates cleanly", () => {
  const sample = makeSampleGlbPack();
  const res = validateTourPack(sample);
  assert.equal(res.ok, true);
});

test("security & semantic validation rejects traversal, external URLs, bad slugs, and invalid GLB config", () => {
  assert.equal(isSafeTourSlug("deneme-villa-1"), true);
  assert.equal(isSafeTourSlug("UPPER_BAD"), false);
  assert.equal(isSafeTourSlug("../etc"), false);
  assert.equal(isSafeAssetPath("/tours/a/scene.glb"), true);
  assert.equal(isSafeAssetPath("/tours/../secret.glb"), false);
  assert.equal(isSafeAssetPath("https://evil.example/scene.glb"), false);
  assert.equal(isSafeAssetPath("javascript:alert(1)"), false);

  const badSlug = validateTourPack(makeSampleGlbPack({ slug: "UPPER_BAD" }));
  assert.equal(badSlug.ok, false);

  const traversalCover = validateTourPack(
    makeSampleGlbPack({ coverImage: "/tours/../etc/passwd" }),
  );
  assert.equal(traversalCover.ok, false);

  const externalScene = validateTourPack(
    makeSampleGlbPack({
      glb: {
        sceneUrl: "https://evil.example/scene.glb",
        upAxis: "y",
        eyeHeight: 1.6,
        walkSpeed: 2.35,
        dayExposure: 1.08,
        nightExposure: 0.72,
      },
    }),
  );
  assert.equal(externalScene.ok, false);

  const badExt = validateTourPack(
    makeSampleGlbPack({
      glb: {
        sceneUrl: "/tours/deneme-villa/payload.exe",
        upAxis: "y",
        eyeHeight: 1.6,
        walkSpeed: 2.35,
        dayExposure: 1.08,
        nightExposure: 0.72,
      },
    }),
  );
  assert.equal(badExt.ok, false);

  const missingGlb = validateTourPack(makeSampleGlbPack({ glb: undefined }));
  assert.equal(missingGlb.ok, false);

  const dupRooms = validateTourPack(
    makeSampleGlbPack({
      rooms: [
        { id: 1, unit: 1, label: "Salon", area: 25, x: 0, y: 0, yaw: 0 },
        { id: 1, unit: 1, label: "Mutfak", area: 12, x: 3, y: 0, yaw: 0 },
      ],
    }),
  );
  assert.equal(dupRooms.ok, false);

  const badDefaultUnit = validateTourPack(
    makeSampleGlbPack({ defaultUnit: 99 }),
  );
  assert.equal(badDefaultUnit.ok, false);
});

test("tourStorageKey preserves Mustafa Selvi legacy keys and isolates other TourPacks", () => {
  assert.equal(tourStorageKey("mustafa-selvi", "guest"), "selvi.guest.v1");
  assert.equal(tourStorageKey("mustafa-selvi", "account", "u42"), "selvi.v1.u42");
  assert.equal(tourStorageKey("mustafa-selvi", "cabinets"), "selvi.cabinets.v1");
  assert.equal(tourStorageKey("mustafa-selvi", "laser"), "selvi-laser-tools-v1");

  assert.equal(tourStorageKey("deneme-villa", "guest"), "tour.deneme-villa.guest.v1");
  assert.equal(tourStorageKey("deneme-villa", "account", "u42"), "tour.deneme-villa.v1.u42");
  assert.equal(tourStorageKey("deneme-villa", "cabinets"), "tour.deneme-villa.cabinets.v1");
  assert.equal(tourStorageKey("deneme-villa", "laser"), "tour.deneme-villa.laser.v1");
  assert.equal(tourStorageKey("deneme-villa", "lastRoom"), "sanalTur.lastRoom.v1.deneme-villa");

  assert.equal(tourExportFilename("deneme-villa", "duzen", "json"), "deneme-villa-duzen.json");
  assert.equal(tourExportFilename("mustafa-selvi", "metraj", "csv"), "mustafa-selvi-metraj.csv");

  assert.equal(formatTourUnitName(1, { "1": "Ana Ev" }), "Ana Ev");
  assert.equal(formatTourUnitName(3), "Daire 3");
  assert.equal(formatTourUnitName(0), "Kat holü");
  assert.equal(formatTourUnitName(3, undefined, "short"), "D3");
});

test("buildAutoRoomPlan generates valid viewBox, unit zones, room outlines, and bounded projections", () => {
  const pack = makeSampleGlbPack();
  const plan = buildAutoRoomPlan(pack.rooms, 80);

  assert.equal(plan.viewBox, "0 0 1000 660");
  assert.equal(plan.units.length, 2);
  assert.equal(plan.rooms.length, 3);
  for (const r of pack.rooms) {
    const [px, py] = plan.projectPoint(r.x, r.y);
    assert.ok(px >= 0 && px <= plan.width);
    assert.ok(py >= 0 && py <= plan.height);
  }
});

test("glb-scene-adapter classifies fixed vs movable meshes, formats labels, computes nearest room & surface metraj", () => {
  assert.equal(classifyGlbMesh("Duvar_Salon_01"), "wall");
  assert.equal(classifyGlbMesh("floor_parquet"), "floor");
  assert.equal(classifyGlbMesh("Tavan_Asma"), "ceiling");
  assert.equal(classifyGlbMesh("Pencere_Kuzey"), "window");
  assert.equal(classifyGlbMesh("Kapi_Giris"), "door");
  assert.equal(classifyGlbMesh("Led_Spot_04"), "lighting");
  assert.equal(classifyGlbMesh("WC_Musluk_01"), "fixture");
  assert.equal(classifyGlbMesh("Koltuk_Takimi_01"), "furniture");

  assert.equal(isMovableGlbRole("wall"), false);
  assert.equal(isMovableGlbRole("floor"), false);
  assert.equal(isMovableGlbRole("window"), false);
  assert.equal(isMovableGlbRole("door"), false);
  assert.equal(isMovableGlbRole("lighting"), true);
  assert.equal(isMovableGlbRole("fixture"), true);
  assert.equal(isMovableGlbRole("furniture"), true);

  assert.equal(formatGlbPieceLabel("sofa_living_01.002"), "Sofa Living");
  assert.equal(formatGlbPieceLabel("glb-0-koltuk_salon_01"), "Koltuk Salon");
  assert.equal(formatGlbPieceLabel("   "), "Eşya");

  const pack = makeSampleGlbPack();
  const nearest = computeNearestRoom(pack.rooms, 4.8, 0.2);
  assert.equal(nearest?.id, 2);

  const summary = summarizeGlbSurfaceAreas([
    { role: "floor", areaM2: 40.123 },
    { role: "wall", areaM2: 95.5 },
    { role: "ceiling", areaM2: 40.123 },
    { role: "window", areaM2: 8.4 },
    { role: "furniture", areaM2: 12 },
  ]);
  assert.equal(summary.floorM2, 40.12);
  assert.equal(summary.wallM2, 95.5);
  assert.equal(summary.ceilingM2, 40.12);
  assert.equal(summary.openingsM2, 8.4);
  assert.equal(summary.totalShellM2, 175.74);

  const serialized = serializeGlbLayoutDraft({
    koltuk_1: { dx: 0.5, dy: 0, dz: -0.25, ryDeg: 90 },
    lamba_2: { deleted: true },
  });
  const parsed = parseGlbLayoutDraft(serialized);
  assert.deepEqual(parsed.koltuk_1, { dx: 0.5, dy: 0, dz: -0.25, ryDeg: 90 });
  assert.deepEqual(parsed.lamba_2, { deleted: true });
  assert.deepEqual(parseGlbLayoutDraft("not-json"), {});
});

test("GLB coordinate transforms handle both Y-up and Z-up roots accurately", () => {
  const room = { x: 2.5, y: 4.0, eye: 1.65 };

  // Y-up: room (x, y) -> world (x, eye, y)
  const wy = roomToWorldPosition(room, 1.6, "y");
  assert.deepEqual(wy, [2.5, 1.65, 4.0]);
  assert.deepEqual(worldToRoomCoords(wy[0], wy[2], "y"), [2.5, 4.0]);

  // Z-up: room (x, y) -> world (x, eye, -y) under root.rotation.x = -PI/2
  const wz = roomToWorldPosition({ x: 2.5, y: 4.0 }, 1.6, "z");
  assert.deepEqual(wz, [2.5, 1.6, -4.0]);
  assert.deepEqual(worldToRoomCoords(wz[0], wz[2], "z"), [2.5, 4.0]);

  // Undefined patch preserves origin & visible = true
  const untouched = computeGlbLocalTransform([1, 2, 3], [0, 0.5, 0], undefined, "y");
  assert.deepEqual(untouched, { pos: [1, 2, 3], rot: [0, 0.5, 0], visible: true });

  // Y-up patch applies (dx, dy, dz) directly and rotates around local Y
  const patchY = computeGlbLocalTransform(
    [1, 0, -2],
    [0, 0, 0],
    { dx: 0.5, dy: 0.2, dz: -0.75, ryDeg: 90 },
    "y",
  );
  assert.deepEqual(patchY.pos, [1.5, 0.2, -2.75]);
  assert.ok(Math.abs(patchY.rot[1] - Math.PI / 2) < 1e-9);
  assert.equal(patchY.visible, true);

  // Z-up patch maps world (dx, dy, dz) -> local (dx, -dz, dy) and rotates around local Z
  const patchZ = computeGlbLocalTransform(
    [1, 2, 0.5],
    [0, 0, 0],
    { dx: 0.5, dy: 0.2, dz: -0.75, ryDeg: 90, deleted: true },
    "z",
  );
  assert.deepEqual(patchZ.pos, [1.5, 2.75, 0.7]);
  assert.ok(Math.abs(patchZ.rot[2] - Math.PI / 2) < 1e-9);
  assert.equal(patchZ.visible, false);
});

test("computeGenericLayoutDiff produces valid LayoutDiffSummary for GLB TourPacks", () => {
  const empty = computeGenericLayoutDiff(null, "Deneme Villa");
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.counts, { added: 0, moved: 0, rotated: 0, deleted: 0 });
  assert.deepEqual(empty.groups, []);

  const summary = computeGenericLayoutDiff(
    {
      "glb-0-koltuk_salon_01": { dx: 0.45, dz: -0.3 },
      "glb-1-sehpa_01": { ryDeg: 90 },
      "glb-2-avize_01": { deleted: true },
      "glb-3-noop": { dx: 0, ryDeg: 0 },
    },
    "Deneme Villa",
  );
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.counts, { added: 0, moved: 1, rotated: 1, deleted: 1 });
  assert.equal(summary.groups.length, 1);
  assert.equal(summary.groups[0].title, "Deneme Villa");
  assert.equal(summary.groups[0].items.length, 3);
  assert.equal(summary.groups[0].items[0].label, "Koltuk Salon");
  assert.equal(summary.groups[0].items[0].operation, "moved");
  assert.equal(summary.groups[0].items[1].operation, "rotated");
  assert.equal(summary.groups[0].items[1].deltaAngleDeg, 90);
  assert.equal(summary.groups[0].items[2].operation, "deleted");
});

test("share utilities generalize night preview image and unitLabels for non-Selvi TourPacks", () => {
  const pack = makeSampleGlbPack();
  const salon = pack.rooms[0];

  assert.equal(
    resolveSharePreviewImage(pack, salon, "night"),
    "/tours/deneme-villa/salon-gece.webp",
  );
  assert.equal(
    resolveSharePreviewImage(pack, salon, "day"),
    "/tours/deneme-villa/salon-gunduz.webp",
  );

  const bundle = buildTourShareBundle({
    project: pack,
    scope: "unit",
    currentRoom: salon,
    lighting: "night",
    origin: "https://muhendislik-site.vercel.app",
  });
  assert.ok(bundle.title.includes("Ana Ev"));
  assert.equal(bundle.previewImage, "/tours/deneme-villa/salon-gece.webp");
  assert.ok(bundle.url.includes("/sanal-tur/proje/deneme-villa"));
});

test("discoverDropInTourPacks loads valid pack with roomsFile and rejects traversal/malformed packs", async () => {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "tourpack-test-"));
  try {
    // 1. Valid drop-in pack using external roomsFile
    const validDir = path.join(tmpRoot, "deneme-villa");
    await mkdir(validDir, { recursive: true });
    const sample = makeSampleGlbPack();
    const { rooms, ...withoutRooms } = sample;
    await writeFile(
      path.join(validDir, "rooms.json"),
      JSON.stringify(rooms),
      "utf8",
    );
    await writeFile(
      path.join(validDir, "pack.json"),
      JSON.stringify({ ...withoutRooms, roomsFile: "rooms.json" }),
      "utf8",
    );

    // 2. Malicious pack trying path traversal via coverImage & roomsFile
    const evilDir = path.join(tmpRoot, "kotu-paket");
    await mkdir(evilDir, { recursive: true });
    await writeFile(
      path.join(evilDir, "pack.json"),
      JSON.stringify({
        ...withoutRooms,
        id: "kotu-paket",
        slug: "kotu-paket",
        coverImage: "/tours/../../etc/passwd",
        roomsFile: "../../etc/passwd",
      }),
      "utf8",
    );

    const discovered = await discoverDropInTourPacks(tmpRoot);
    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].slug, "deneme-villa");
    assert.equal(discovered[0].rooms.length, 3);

    const all = await getServerTourProjects(tmpRoot);
    assert.ok(all.some((p) => p.slug === "mustafa-selvi"));
    assert.ok(all.some((p) => p.slug === "deneme-villa"));

    const found = await getServerTourProjectBySlug("deneme-villa", tmpRoot);
    assert.equal(found?.title, "Deneme Villa");
    assert.equal(await getServerTourProjectBySlug("kotu-paket", tmpRoot), null);
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
});
