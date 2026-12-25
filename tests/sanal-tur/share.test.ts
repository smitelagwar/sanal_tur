import test from "node:test";
import assert from "node:assert/strict";
import { MUSTAFA_SELVI_PROJECT } from "../../src/lib/sanal-tur/catalog";
import {
  buildTourJsonLd,
  buildTourShareBundle,
  buildTourSharePath,
  parseLightingParam,
  resolveSharePreviewImage,
  resolveShareTargetRoom,
  sanitizeOrigin,
} from "../../src/lib/sanal-tur/share";
import { createQrMatrix, generateQrSvg } from "../../src/lib/sanal-tur/qr-render";

test("sanitizeOrigin normalizes valid domains and rejects unsafe protocols", () => {
  assert.equal(
    sanitizeOrigin("https://muhendislik.example.com/sanal-tur?x=1"),
    "https://muhendislik.example.com",
  );
  assert.equal(sanitizeOrigin("ornek.com.tr"), "https://ornek.com.tr");
  assert.equal(sanitizeOrigin("javascript:alert(1)"), null);
  assert.equal(sanitizeOrigin("   "), null);
});

test("parseLightingParam recognizes Turkish and English lighting parameters", () => {
  assert.equal(parseLightingParam("gece"), "night");
  assert.equal(parseLightingParam("AKSAM"), "night");
  assert.equal(parseLightingParam("night"), "night");
  assert.equal(parseLightingParam("gunduz"), "day");
  assert.equal(parseLightingParam("day"), "day");
  assert.equal(parseLightingParam("unknown"), undefined);
});

test("buildTourShareBundle generates public deep-links, night previews, and all 6 social channels", () => {
  const mutfakD10 = MUSTAFA_SELVI_PROJECT.rooms.find(
    (r) => r.unit === 10 && r.label === "Mutfak",
  );
  assert.ok(mutfakD10, "D10 Mutfak should exist in catalog");

  const roomDay = buildTourShareBundle({
    project: MUSTAFA_SELVI_PROJECT,
    scope: "room",
    currentRoom: mutfakD10,
    lighting: "day",
    origin: "https://huseyinmuhendislik.com",
  });

  assert.equal(
    roomDay.relativePath,
    `/sanal-tur/proje/mustafa-selvi?mod=orijinal&oda=${mutfakD10.id}`,
  );
  assert.equal(
    roomDay.url,
    `https://huseyinmuhendislik.com/sanal-tur/proje/mustafa-selvi?mod=orijinal&oda=${mutfakD10.id}`,
  );
  assert.equal(roomDay.previewImage, "/selvi/Mutfak.webp");
  assert.equal(roomDay.fileStem, "mustafa-selvi-d10-mutfak");
  assert.match(roomDay.title, /Mustafa Selvi · Daire 10 · Mutfak/);
  assert.equal(roomDay.channels.length, 6);

  const wa = roomDay.channels.find((c) => c.id === "whatsapp");
  const li = roomDay.channels.find((c) => c.id === "linkedin");
  const email = roomDay.channels.find((c) => c.id === "email");
  assert.ok(wa?.href.startsWith("https://wa.me/?text="));
  assert.ok(wa?.href.includes(encodeURIComponent(roomDay.url)));
  assert.ok(li?.href.includes(encodeURIComponent(roomDay.url)));
  assert.ok(email?.href.startsWith("mailto:?subject="));
  assert.equal(email?.external, false);

  const roomNight = buildTourShareBundle({
    project: MUSTAFA_SELVI_PROJECT,
    scope: "room",
    currentRoom: mutfakD10,
    lighting: "night",
    origin: "https://huseyinmuhendislik.com",
  });
  assert.equal(
    roomNight.relativePath,
    `/sanal-tur/proje/mustafa-selvi?mod=orijinal&oda=${mutfakD10.id}&isik=gece`,
  );
  assert.equal(roomNight.previewImage, "/selvi/MutfakAksam.webp");
});

test("unit and project scopes resolve clean canonical targets and preview renders", () => {
  const wcD15 = MUSTAFA_SELVI_PROJECT.rooms.find(
    (r) => r.unit === 15 && r.label === "WC",
  );
  assert.ok(wcD15);

  const unitTarget = resolveShareTargetRoom(MUSTAFA_SELVI_PROJECT, "unit", wcD15);
  assert.ok(unitTarget);
  assert.equal(unitTarget.unit, 15);
  assert.equal(unitTarget.label, "Salon");
  assert.equal(
    resolveSharePreviewImage(MUSTAFA_SELVI_PROJECT, unitTarget, "day"),
    "/selvi/SalonB.webp",
  );

  const projectBundle = buildTourShareBundle({
    project: MUSTAFA_SELVI_PROJECT,
    scope: "project",
    currentRoom: wcD15,
    origin: "https://huseyinmuhendislik.com",
  });
  assert.equal(projectBundle.relativePath, "/sanal-tur/proje/mustafa-selvi");
  assert.equal(projectBundle.previewImage, "/selvi/Salon.webp");
  assert.equal(
    buildTourSharePath({
      projectSlug: "mustafa-selvi",
      scope: "project",
      lighting: "night",
    }),
    "/sanal-tur/proje/mustafa-selvi?isik=gece",
  );
});

test("buildTourJsonLd returns valid Schema.org WebApplication data", () => {
  const salon = MUSTAFA_SELVI_PROJECT.rooms.find(
    (r) => r.unit === 10 && r.label === "Salon",
  );
  const ld = buildTourJsonLd({
    project: MUSTAFA_SELVI_PROJECT,
    room: salon,
    origin: "https://huseyinmuhendislik.com",
  });
  assert.equal(ld["@context"], "https://schema.org");
  assert.equal(ld["@type"], "WebApplication");
  assert.equal(ld.inLanguage, "tr-TR");
  assert.equal(
    ld.image,
    "https://huseyinmuhendislik.com/selvi/Salon.webp",
  );
});

test("QR matrix & vector SVG include valid finder patterns and crisp quiet zone", () => {
  const url =
    "https://huseyinmuhendislik.com/sanal-tur/proje/mustafa-selvi?mod=orijinal&oda=10&isik=gece";
  const matrix = createQrMatrix(url);
  assert.ok(matrix.size >= 25 && matrix.size <= 177);
  assert.equal(matrix.modules.length, matrix.size * matrix.size);

  // Top-left 7x7 finder pattern outer ring & 3x3 center must be dark (1)
  for (let i = 0; i < 7; i++) {
    assert.equal(matrix.modules[i], 1);
    assert.equal(matrix.modules[6 * matrix.size + i], 1);
    assert.equal(matrix.modules[i * matrix.size], 1);
    assert.equal(matrix.modules[i * matrix.size + 6], 1);
  }
  assert.equal(matrix.modules[3 * matrix.size + 3], 1);
  // Top-left inner white ring at (1, 1)
  assert.equal(matrix.modules[1 * matrix.size + 1], 0);

  const svg = generateQrSvg(url, { title: "Mustafa Selvi QR" });
  const total = matrix.size + 8;
  assert.ok(svg.includes(`viewBox="0 0 ${total} ${total}"`));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes("<title>Mustafa Selvi QR</title>"));
  assert.ok(svg.includes("<path d=\"M"));

  assert.throws(() => createQrMatrix("   "));
});

test("buildTourShareBundle supports short /t/[token] URLs, /t/[token]/gorsel OG image, and presenter notes", () => {
  const salon = MUSTAFA_SELVI_PROJECT.rooms.find(
    (r) => r.unit === 10 && r.label === "Salon",
  );
  assert.ok(salon);

  const bundle = buildTourShareBundle({
    project: MUSTAFA_SELVI_PROJECT,
    scope: "room",
    currentRoom: salon,
    lighting: "night",
    origin: "https://muhendislik-site.vercel.app",
    shareToken: "k7m9p2x4q8r1v3w5",
    note: "Sayın Ahmet Bey için Daire 10 sunumu",
  });

  assert.equal(bundle.relativePath, "/t/k7m9p2x4q8r1v3w5");
  assert.equal(bundle.url, "https://muhendislik-site.vercel.app/t/k7m9p2x4q8r1v3w5");
  assert.equal(bundle.shortUrl, "muhendislik-site.vercel.app/t/k7m9p2x4q8r1v3w5");
  assert.equal(
    bundle.previewImageUrl,
    "https://muhendislik-site.vercel.app/t/k7m9p2x4q8r1v3w5/gorsel",
  );
  assert.ok(bundle.shareText.startsWith("Sayın Ahmet Bey için Daire 10 sunumu\n"));
  assert.ok(bundle.shareText.includes("https://muhendislik-site.vercel.app/t/k7m9p2x4q8r1v3w5"));

  // Short token produces a much more compact QR matrix than full query URLs
  const shortQr = createQrMatrix(bundle.url);
  const longQr = createQrMatrix(
    "https://muhendislik-site.vercel.app/sanal-tur/proje/mustafa-selvi?mod=orijinal&oda=10&isik=gece",
  );
  assert.ok(shortQr.size <= longQr.size);

  const ld = buildTourJsonLd({
    project: MUSTAFA_SELVI_PROJECT,
    room: salon,
    lighting: "night",
    origin: "https://muhendislik-site.vercel.app",
    shareToken: "k7m9p2x4q8r1v3w5",
  });
  assert.equal(ld.url, "https://muhendislik-site.vercel.app/t/k7m9p2x4q8r1v3w5");
  assert.equal(
    ld.image,
    "https://muhendislik-site.vercel.app/t/k7m9p2x4q8r1v3w5/gorsel",
  );
});

