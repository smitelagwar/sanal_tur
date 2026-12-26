import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  TOUR_PACK_SCHEMA_VERSION,
  validateTourPack,
} from "../../src/lib/sanal-tur/tour-pack";
import { MUSTAFA_SELVI_PROJECT } from "../../src/lib/sanal-tur/catalog";
import { resolveWorkspaceShortcut } from "../../src/lib/sanal-tur/fps-workspace";
import {
  buildMiniPlanData,
  computeRoomDoorwayPortals,
  computeSingleRoomFocusOrbit,
  findRoomRenderPhoto,
  formatAzimuthDegrees,
  nextRenderLookPreset,
  orderUnitRoomsForStrip,
  projectPortalsToViewport,
  RENDER_LOOK_ORDER,
  RENDER_LOOK_PRESETS,
  type NavGridLike,
} from "../../src/lib/sanal-tur/pano-walk";

describe("TourPack v1 pano-360-v1 & architectural media schema", () => {
  const baseValidPanoPack = {
    schema: TOUR_PACK_SCHEMA_VERSION,
    id: "cicek-apartmani",
    slug: "cicek-apartmani",
    driver: "pano-360-v1",
    sceneVersion: "cicek-v1",
    title: "Çiçek Apartmanı",
    floorLabel: "Zemin Kat",
    unitCountLabel: "3+1 · 108 m²",
    defaultUnit: 3,
    defaultRoomLabel: "Antre",
    units: [3],
    unitLabels: { "3": "Daire 3" },
    coverImage: "/tours/cicek-apartmani/cover.webp",
    gallery: [
      {
        id: "salon",
        src: "/tours/cicek-apartmani/salon.webp",
        title: "Salon",
        unit: 3,
        roomLabel: "Salon",
      },
    ],
    rooms: [
      { id: 1, unit: 3, label: "Antre", area: 5.4, x: 2, y: 2, yaw: 0 },
      { id: 2, unit: 3, label: "Salon", area: 28.5, x: 6, y: 2, yaw: 1.57 },
      { id: 3, unit: 3, label: "Mutfak", area: 14.2, x: 2, y: 6, yaw: 0 },
    ],
    plan: { kind: "auto-rooms", padding: 80 },
    panoramas: [
      {
        roomId: 1,
        src: "/tours/cicek-apartmani/pano-antre.webp",
        initialYawDeg: 0,
        links: [
          { toRoomId: 2, yawDeg: 90, pitchDeg: -4 },
          { toRoomId: 3, yawDeg: 0, pitchDeg: -4 },
        ],
      },
      {
        roomId: 2,
        src: "/tours/cicek-apartmani/pano-salon.webp",
        links: [{ toRoomId: 1, yawDeg: -90, pitchDeg: -4 }],
      },
    ],
    exterior: {
      frames: [
        "/tours/cicek-apartmani/ext-00.webp",
        "/tours/cicek-apartmani/ext-01.webp",
      ],
      photos: ["/tours/cicek-apartmani/ext-hero.webp"],
      badgeLabel: "Zemin Kat · Daire 3",
    },
    promoVideo: {
      src: "/tours/cicek-apartmani/film.mp4",
      poster: "/tours/cicek-apartmani/cover.webp",
      title: "Tanıtım Filmi",
    },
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

  it("accepts a valid pano-360-v1 TourPack with panoramas, exterior, and promoVideo", () => {
    const res = validateTourPack(baseValidPanoPack);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.pack.driver, "pano-360-v1");
      assert.equal(res.pack.panoramas?.length, 2);
      assert.equal(res.pack.exterior?.frames.length, 2);
      assert.equal(res.pack.promoVideo?.src, "/tours/cicek-apartmani/film.mp4");
    }
  });

  it("rejects pano-360-v1 when panoramas array is missing or empty", () => {
    const res = validateTourPack({
      ...baseValidPanoPack,
      panoramas: [],
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.ok(res.errors.some((e) => e.path === "panoramas"));
    }
  });

  it("rejects panorama links targeting non-existent room IDs", () => {
    const res = validateTourPack({
      ...baseValidPanoPack,
      panoramas: [
        {
          roomId: 1,
          src: "/tours/cicek-apartmani/pano-antre.webp",
          links: [{ toRoomId: 999, yawDeg: 45, pitchDeg: 0 }],
        },
      ],
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.ok(res.errors.some((e) => e.path.includes("links.999")));
    }
  });
});

describe("360° Gez doorway portal discovery & viewport projection", () => {
  const sampleRooms = [
    { id: 1, unit: 10, label: "Antre", area: 6.5, x: 2.0, y: 2.0, yaw: 0 },
    { id: 2, unit: 10, label: "Salon", area: 28.0, x: 6.0, y: 2.0, yaw: 0 },
    { id: 3, unit: 10, label: "Mutfak", area: 14.0, x: 2.0, y: 6.0, yaw: 0 },
    { id: 4, unit: 11, label: "Komşu Salon", area: 26.0, x: 6.0, y: 6.0, yaw: 0 },
  ];

  it("extracts exact physical doorway centroids from a floor navigation grid", () => {
    // 100×100 grid at scale=10 (10m×10m): Room 1 (x=0..4m, y=0..4m),
    // Room 2 (x=4..8m, y=0..4m) touching along x=4m for y=1.5..2.5m (doorway!)
    const width = 100;
    const height = 100;
    const scale = 10;
    const grid = new Uint8Array(width * height);

    for (let y = 10; y < 35; y++) {
      for (let x = 10; x < 40; x++) grid[y * width + x] = 1;
    }
    for (let y = 15; y < 25; y++) {
      for (let x = 40; x < 70; x++) grid[y * width + x] = 2;
    }
    // Cross-unit neighbor (unit 11) should be excluded!
    for (let y = 35; y < 60; y++) {
      for (let x = 15; x < 25; x++) grid[y * width + x] = 4;
    }

    const navGrid: NavGridLike = { width, height, scale, grid };
    const portals = computeRoomDoorwayPortals({
      rooms: sampleRooms,
      currentRoom: sampleRooms[0],
      navGrid,
    });

    assert.equal(portals.length, 1);
    assert.equal(portals[0].toRoom.id, 2);
    assert.equal(portals[0].source, "nav-grid");
    // Doorway sits near x ≈ 4m, y ≈ 2m (pulled slightly toward room center x=2m)
    assert.ok(portals[0].x > 3.5 && portals[0].x <= 4.1);
    assert.ok(Math.abs(portals[0].y - 2.0) < 0.2);
  });

  it("extracts real doorway portals from Mustafa Selvi map.bin when cached", () => {
    const mapPath = existsSync("/tmp/selvi-cache/map.bin")
      ? "/tmp/selvi-cache/map.bin"
      : path.resolve(process.cwd(), "public/selvi/map.bin");
    if (!existsSync(mapPath)) return;

    const buf = readFileSync(mapPath);
    const grid = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const antre = MUSTAFA_SELVI_PROJECT.rooms.find(
      (r) => r.unit === 10 && /antre/i.test(r.label),
    );
    assert.ok(antre, "Mustafa Selvi D10 Antre should exist");

    const portals = computeRoomDoorwayPortals({
      rooms: MUSTAFA_SELVI_PROJECT.rooms,
      currentRoom: antre,
      navGrid: { width: 1190, height: 590, scale: 25, grid },
    });

    assert.ok(
      portals.length >= 2,
      `Expected at least 2 real doorways from D10 Antre, found ${portals.length}`,
    );
    assert.equal(portals[0].source, "nav-grid");
  });

  it("falls back to nearest same-unit rooms for GLB scenes without navGrid", () => {
    const portals = computeRoomDoorwayPortals({
      rooms: sampleRooms,
      currentRoom: sampleRooms[0],
      navGrid: null,
    });

    assert.equal(portals.length, 2);
    assert.ok(portals.every((p) => p.source === "nearest"));
    assert.ok(portals.every((p) => p.toRoom.unit === 10));
  });

  it("projects portals in front of camera and culls portals behind camera", () => {
    const portals = computeRoomDoorwayPortals({
      rooms: sampleRooms,
      currentRoom: sampleRooms[0],
      explicitLinks: [
        { toRoomId: 2, yawDeg: 0, pitchDeg: 0 }, // directly ahead (+Y)
        { toRoomId: 3, yawDeg: 180, pitchDeg: 0 }, // directly behind (-Y)
      ],
    });

    const projected = projectPortalsToViewport({
      portals,
      camX: 2.0,
      camY: 2.0,
      camZ: 1.54,
      yaw: 0,
      pitch: 0,
      fovDeg: 66,
      width: 1280,
      height: 720,
    });

    assert.equal(projected.length, 1);
    assert.equal(projected[0].portal.toRoom.id, 2);
    assert.ok(Math.abs(projected[0].leftPx - 640) < 2);
    assert.equal(projected[0].arrow, "↑");
  });
});

describe("Render Look presets, Mini Kat Planı, azimuth & studio room focus", () => {
  it("cycles cleanly through all Render Look presets", () => {
    let cur = RENDER_LOOK_ORDER[0];
    for (let i = 0; i < RENDER_LOOK_ORDER.length; i++) {
      assert.ok(RENDER_LOOK_PRESETS[cur].label.length > 0);
      cur = nextRenderLookPreset(cur);
    }
    assert.equal(cur, RENDER_LOOK_ORDER[0]);
  });

  it("normalizes Mini Kat Planı nodes inside 0..100 SVG bounds", () => {
    const data = buildMiniPlanData(MUSTAFA_SELVI_PROJECT.rooms, 10);
    assert.ok(data.nodes.length >= 5);
    for (const n of data.nodes) {
      assert.ok(n.nx >= 8 && n.nx <= 92);
      assert.ok(n.ny >= 8 && n.ny <= 92);
      assert.ok(n.radius >= 4 && n.radius <= 13);
    }
  });

  it("orders unit rooms naturally starting with Antre/Salon/Mutfak", () => {
    const ordered = orderUnitRoomsForStrip(MUSTAFA_SELVI_PROJECT.rooms, 10);
    assert.ok(ordered.length >= 5);
    assert.match(ordered[0].label, /antre|salon/i);
  });

  it("matches room render photo from gallery when available", () => {
    const salon = MUSTAFA_SELVI_PROJECT.rooms.find(
      (r) => r.unit === 10 && r.label === "Salon",
    );
    assert.ok(salon);
    const match = findRoomRenderPhoto({
      gallery: MUSTAFA_SELVI_PROJECT.gallery,
      room: salon,
      night: false,
    });
    assert.ok(match, "Should match a Salon render photo in gallery");
  });

  it("formats azimuth degrees as 3-digit zero-padded string", () => {
    assert.equal(formatAzimuthDegrees(0), "000°");
    assert.equal(formatAzimuthDegrees((22 * Math.PI) / 180), "022°");
    assert.equal(formatAzimuthDegrees((-90 * Math.PI) / 180), "270°");
    assert.equal(formatAzimuthDegrees(Math.PI * 2), "000°");
  });

  it("computes single-room studio focus orbit centered on target room", () => {
    const salon = MUSTAFA_SELVI_PROJECT.rooms.find(
      (r) => r.unit === 10 && r.label === "Salon",
    )!;
    const orbit = computeSingleRoomFocusOrbit(salon, 16 / 9, 46, -0.6);
    assert.equal(orbit.targetX, salon.x);
    assert.equal(orbit.targetY, salon.y);
    assert.ok(orbit.distance >= 4.6 && orbit.distance <= 15.5);
  });

  it("resolves KeyG (360° Gez) and KeyV (Render Look outside laser slot)", () => {
    const gAction = resolveWorkspaceShortcut({
      code: "KeyG",
      activeSlot: "move",
      levelActive: false,
      blocked: false,
      overlay: "none",
    });
    assert.deepEqual(gAction, { type: "toggle-pano" });

    const vMove = resolveWorkspaceShortcut({
      code: "KeyV",
      activeSlot: "move",
      levelActive: false,
      blocked: false,
      overlay: "none",
    });
    assert.deepEqual(vMove, { type: "cycle-render-look" });

    const vLaser = resolveWorkspaceShortcut({
      code: "KeyV",
      activeSlot: "laser",
      levelActive: false,
      blocked: false,
      overlay: "none",
    });
    assert.deepEqual(vLaser, { type: "cycle-laser-subtool" });
  });
});
