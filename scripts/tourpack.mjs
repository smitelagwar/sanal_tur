#!/usr/bin/env node
/**
 * TourPack v1 CLI — Evrensel Çoklu Sanal Tur Paket Aracı
 *
 * Kullanım:
 *   node scripts/tourpack.mjs validate
 *   node scripts/tourpack.mjs new <slug> [--title "Proje Adı"] [--floor "Zemin Kat"] [--units "1,2"]
 *   node scripts/tourpack.mjs manifest <slug>
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const PUBLIC_DIR = path.resolve(ROOT, "public");
const TOURS_DIR = path.resolve(PUBLIC_DIR, "tours");

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SAFE_ASSET_RE = /^\/[A-Za-z0-9][A-Za-z0-9/._-]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;

function isSafeSlug(value) {
  return typeof value === "string" && SLUG_RE.test(value);
}

function isSafeAssetPath(value) {
  if (typeof value !== "string" || value.length < 2 || value.length > 240) {
    return false;
  }
  if (!SAFE_ASSET_RE.test(value)) return false;
  if (value.includes("..") || value.includes("//")) return false;
  return true;
}

function resolveInside(baseDir, relativeOrAbsolutePublicPath) {
  const rel = relativeOrAbsolutePublicPath.replace(/^\/+/, "");
  const resolved = path.resolve(baseDir, rel);
  const prefix = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
  if (resolved !== baseDir && !resolved.startsWith(prefix)) {
    return null;
  }
  return resolved;
}

async function sha256File(filePath) {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

function validatePackObject(raw, expectedSlug) {
  const errors = [];
  const warnings = [];

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errors: ["pack.json geçerli bir JSON nesnesi değil."], warnings };
  }

  if (raw.schema !== "tour-pack-v1") {
    errors.push(`schema "tour-pack-v1" olmalıdır (bulunan: ${String(raw.schema)}).`);
  }
  if (!isSafeSlug(raw.id)) {
    errors.push(`id geçersiz slug formatında: ${String(raw.id)}`);
  }
  if (!isSafeSlug(raw.slug)) {
    errors.push(`slug geçersiz formatta: ${String(raw.slug)}`);
  } else if (expectedSlug && raw.slug !== expectedSlug) {
    errors.push(`slug ("${raw.slug}") klasör adıyla ("${expectedSlug}") eşleşmelidir.`);
  }
  if (raw.id && raw.slug && raw.id !== raw.slug) {
    warnings.push(`id ("${raw.id}") ile slug ("${raw.slug}") farklı; aynı olması önerilir.`);
  }
  if (
    raw.driver !== "selvi-kat-bin-v1" &&
    raw.driver !== "glb-scene-v1" &&
    raw.driver !== "pano-360-v1" &&
    raw.driver !== "gaussian-splat-v1"
  ) {
    errors.push(
      `driver "selvi-kat-bin-v1", "glb-scene-v1", "pano-360-v1" veya "gaussian-splat-v1" olmalıdır.`,
    );
  }
  if (typeof raw.sceneVersion !== "string" || !raw.sceneVersion.trim()) {
    errors.push("sceneVersion zorunludur.");
  }
  if (typeof raw.title !== "string" || !raw.title.trim()) {
    errors.push("title zorunludur.");
  }
  if (typeof raw.floorLabel !== "string" || !raw.floorLabel.trim()) {
    errors.push("floorLabel zorunludur.");
  }
  if (typeof raw.unitCountLabel !== "string" || !raw.unitCountLabel.trim()) {
    errors.push("unitCountLabel zorunludur.");
  }

  const units = Array.isArray(raw.units)
    ? raw.units.filter((u) => Number.isInteger(u) && u >= 0 && u <= 9999)
    : [];
  if (units.length === 0) {
    errors.push("units en az bir geçerli birim numarası içermelidir.");
  }
  if (!Number.isInteger(raw.defaultUnit) || !units.includes(raw.defaultUnit)) {
    errors.push(`defaultUnit (${String(raw.defaultUnit)}) units listesinde olmalıdır.`);
  }

  if (!isSafeAssetPath(raw.coverImage)) {
    errors.push(`coverImage güvenli yerel yol olmalıdır: ${String(raw.coverImage)}`);
  }

  if (!Array.isArray(raw.gallery) || raw.gallery.length === 0) {
    errors.push("gallery en az bir görsel içermelidir.");
  } else {
    for (let i = 0; i < raw.gallery.length; i++) {
      const g = raw.gallery[i];
      if (!g || typeof g !== "object") {
        errors.push(`gallery[${i}] geçersiz nesne.`);
        continue;
      }
      if (!isSafeAssetPath(g.src)) {
        errors.push(`gallery[${i}].src güvenli yerel yol değil: ${String(g.src)}`);
      }
      if (typeof g.title !== "string" || !g.title.trim()) {
        errors.push(`gallery[${i}].title zorunludur.`);
      }
      if (g.lighting !== undefined && g.lighting !== "day" && g.lighting !== "night") {
        errors.push(`gallery[${i}].lighting yalnızca "day" veya "night" olabilir.`);
      }
    }
  }

  if (!Array.isArray(raw.rooms) || raw.rooms.length === 0) {
    errors.push("rooms en az bir oda içermelidir (veya geçerli roomsFile belirtilmelidir).");
  } else {
    const seen = new Set();
    for (let i = 0; i < raw.rooms.length; i++) {
      const r = raw.rooms[i];
      if (!r || typeof r !== "object") {
        errors.push(`rooms[${i}] geçersiz nesne.`);
        continue;
      }
      if (!Number.isInteger(r.id) || r.id < 1) {
        errors.push(`rooms[${i}].id pozitif tam sayı olmalıdır.`);
      } else if (seen.has(r.id)) {
        errors.push(`Yinelenen oda kimliği: ${r.id}`);
      } else {
        seen.add(r.id);
      }
      if (!Number.isInteger(r.unit) || !units.includes(r.unit)) {
        errors.push(`rooms[${i}].unit (${String(r.unit)}) units listesinde değil.`);
      }
      if (typeof r.label !== "string" || !r.label.trim()) {
        errors.push(`rooms[${i}].label zorunludur.`);
      }
      if (typeof r.area !== "number" || !Number.isFinite(r.area) || r.area <= 0) {
        errors.push(`rooms[${i}].area pozitif sayı olmalıdır.`);
      }
      if (
        typeof r.x !== "number" ||
        !Number.isFinite(r.x) ||
        typeof r.y !== "number" ||
        !Number.isFinite(r.y) ||
        typeof r.yaw !== "number" ||
        !Number.isFinite(r.yaw)
      ) {
        errors.push(`rooms[${i}] geçerli sayısal x, y ve yaw değerlerine sahip olmalıdır.`);
      }
    }
  }

  if (!raw.plan || typeof raw.plan !== "object") {
    errors.push("plan alanı zorunludur.");
  } else if (raw.plan.kind === "image") {
    if (!isSafeAssetPath(raw.plan.src)) {
      errors.push(`plan.src güvenli yerel yol değil: ${String(raw.plan.src)}`);
    }
    const b = raw.plan.bounds;
    if (
      !Array.isArray(b) ||
      b.length !== 4 ||
      b.some((n) => typeof n !== "number" || !Number.isFinite(n)) ||
      b[2] <= b[0] ||
      b[3] <= b[1]
    ) {
      errors.push("plan.bounds [minX, minY, maxX, maxY] (max > min) olmalıdır.");
    }
  } else if (raw.plan.kind === "svg-paths") {
    if (typeof raw.plan.viewBox !== "string" || !raw.plan.viewBox.trim()) {
      errors.push("plan.viewBox zorunludur.");
    }
  } else if (raw.plan.kind !== "auto-rooms") {
    errors.push(`plan.kind "svg-paths", "image" veya "auto-rooms" olmalıdır.`);
  }

  if (raw.driver === "glb-scene-v1") {
    if (!raw.glb || typeof raw.glb !== "object") {
      errors.push("glb-scene-v1 sürücüsü için glb.sceneUrl zorunludur.");
    } else {
      if (!isSafeAssetPath(raw.glb.sceneUrl) || !/\.(glb|gltf)$/i.test(raw.glb.sceneUrl)) {
        errors.push(`glb.sceneUrl geçerli yerel .glb/.gltf yolu olmalıdır: ${String(raw.glb.sceneUrl)}`);
      }
      if (
        raw.glb.nightSceneUrl &&
        (!isSafeAssetPath(raw.glb.nightSceneUrl) || !/\.(glb|gltf)$/i.test(raw.glb.nightSceneUrl))
      ) {
        errors.push(`glb.nightSceneUrl geçerli yerel .glb/.gltf yolu olmalıdır: ${String(raw.glb.nightSceneUrl)}`);
      }
      if (
        raw.glb.envMapUrl &&
        (!isSafeAssetPath(raw.glb.envMapUrl) ||
          !/\.(hdr|exr|png|jpg|jpeg|webp)$/i.test(raw.glb.envMapUrl))
      ) {
        errors.push(`glb.envMapUrl geçerli .hdr/.exr/.png/.jpg/.webp yolu olmalıdır: ${String(raw.glb.envMapUrl)}`);
      }
      if (
        raw.glb.nightEnvMapUrl &&
        (!isSafeAssetPath(raw.glb.nightEnvMapUrl) ||
          !/\.(hdr|exr|png|jpg|jpeg|webp)$/i.test(raw.glb.nightEnvMapUrl))
      ) {
        errors.push(`glb.nightEnvMapUrl geçerli .hdr/.exr/.png/.jpg/.webp yolu olmalıdır: ${String(raw.glb.nightEnvMapUrl)}`);
      }
      if (
        raw.glb.lightingMode !== undefined &&
        raw.glb.lightingMode !== "realtime" &&
        raw.glb.lightingMode !== "baked-lightmap" &&
        raw.glb.lightingMode !== "baked-unlit"
      ) {
        errors.push(`glb.lightingMode "realtime", "baked-lightmap" veya "baked-unlit" olmalıdır.`);
      }
      for (const mapField of ["lightmaps", "nightLightmaps"]) {
        const mapObj = raw.glb[mapField];
        if (mapObj && typeof mapObj === "object" && !Array.isArray(mapObj)) {
          for (const [k, v] of Object.entries(mapObj)) {
            if (!isSafeAssetPath(v) || !/\.(png|jpg|jpeg|webp|hdr|exr)$/i.test(v)) {
              errors.push(`glb.${mapField}["${k}"] geçerli görsel/HDR yolu olmalıdır: ${String(v)}`);
            }
          }
        }
      }
    }
  }

  if (raw.driver === "gaussian-splat-v1") {
    if (!raw.splat || typeof raw.splat !== "object") {
      errors.push("gaussian-splat-v1 sürücüsü için splat.splatUrl zorunludur.");
    } else {
      if (!isSafeAssetPath(raw.splat.splatUrl) || !/\.(splat|ply)$/i.test(raw.splat.splatUrl)) {
        errors.push(`splat.splatUrl geçerli yerel .splat veya .ply yolu olmalıdır: ${String(raw.splat.splatUrl)}`);
      }
      if (
        raw.splat.nightSplatUrl &&
        (!isSafeAssetPath(raw.splat.nightSplatUrl) || !/\.(splat|ply)$/i.test(raw.splat.nightSplatUrl))
      ) {
        errors.push(`splat.nightSplatUrl geçerli yerel .splat veya .ply yolu olmalıdır: ${String(raw.splat.nightSplatUrl)}`);
      }
      if (
        raw.splat.upAxis !== undefined &&
        raw.splat.upAxis !== "y" &&
        raw.splat.upAxis !== "z" &&
        raw.splat.upAxis !== "-y"
      ) {
        errors.push(`splat.upAxis "y", "z" veya "-y" olmalıdır.`);
      }
    }
  }

  if (raw.driver === "pano-360-v1") {
    if (!Array.isArray(raw.panoramas) || raw.panoramas.length === 0) {
      errors.push("pano-360-v1 sürücüsü için en az bir 360° oda panoraması zorunludur.");
    }
  }
  if (Array.isArray(raw.panoramas)) {
    for (let i = 0; i < raw.panoramas.length; i++) {
      const p = raw.panoramas[i];
      if (!p || typeof p !== "object") {
        errors.push(`panoramas[${i}] geçersiz nesne.`);
        continue;
      }
      if (!Number.isInteger(p.roomId) || p.roomId < 1) {
        errors.push(`panoramas[${i}].roomId pozitif tam sayı olmalıdır.`);
      }
      if (!isSafeAssetPath(p.src)) {
        errors.push(`panoramas[${i}].src güvenli yerel yol değil: ${String(p.src)}`);
      }
      if (p.nightSrc && !isSafeAssetPath(p.nightSrc)) {
        errors.push(`panoramas[${i}].nightSrc güvenli yerel yol değil: ${String(p.nightSrc)}`);
      }
    }
  }

  if (!raw.capabilities || typeof raw.capabilities !== "object") {
    errors.push("capabilities nesnesi zorunludur.");
  }

  return { errors, warnings };
}

function collectPackAssetPaths(pack) {
  const paths = new Set();
  if (isSafeAssetPath(pack.coverImage)) paths.add(pack.coverImage);
  if (Array.isArray(pack.gallery)) {
    for (const item of pack.gallery) {
      if (item && isSafeAssetPath(item.src)) paths.add(item.src);
    }
  }
  if (pack.plan?.kind === "image" && isSafeAssetPath(pack.plan.src)) {
    paths.add(pack.plan.src);
  }
  if (pack.glb?.sceneUrl && isSafeAssetPath(pack.glb.sceneUrl)) {
    paths.add(pack.glb.sceneUrl);
  }
  if (pack.glb?.nightSceneUrl && isSafeAssetPath(pack.glb.nightSceneUrl)) {
    paths.add(pack.glb.nightSceneUrl);
  }
  if (pack.glb?.envMapUrl && isSafeAssetPath(pack.glb.envMapUrl)) {
    paths.add(pack.glb.envMapUrl);
  }
  if (pack.glb?.nightEnvMapUrl && isSafeAssetPath(pack.glb.nightEnvMapUrl)) {
    paths.add(pack.glb.nightEnvMapUrl);
  }
  for (const mapField of ["lightmaps", "nightLightmaps"]) {
    const mapObj = pack.glb?.[mapField];
    if (mapObj && typeof mapObj === "object") {
      for (const v of Object.values(mapObj)) {
        if (isSafeAssetPath(v)) paths.add(v);
      }
    }
  }
  if (pack.splat?.splatUrl && isSafeAssetPath(pack.splat.splatUrl)) {
    paths.add(pack.splat.splatUrl);
  }
  if (pack.splat?.nightSplatUrl && isSafeAssetPath(pack.splat.nightSplatUrl)) {
    paths.add(pack.splat.nightSplatUrl);
  }
  if (Array.isArray(pack.panoramas)) {
    for (const p of pack.panoramas) {
      if (p && isSafeAssetPath(p.src)) paths.add(p.src);
      if (p && isSafeAssetPath(p.nightSrc)) paths.add(p.nightSrc);
    }
  }
  if (Array.isArray(pack.exterior?.frames)) {
    for (const f of pack.exterior.frames) {
      if (isSafeAssetPath(f)) paths.add(f);
    }
  }
  if (Array.isArray(pack.exterior?.photos)) {
    for (const f of pack.exterior.photos) {
      if (isSafeAssetPath(f)) paths.add(f);
    }
  }
  if (pack.promoVideo?.src && isSafeAssetPath(pack.promoVideo.src)) {
    paths.add(pack.promoVideo.src);
  }
  if (pack.promoVideo?.poster && isSafeAssetPath(pack.promoVideo.poster)) {
    paths.add(pack.promoVideo.poster);
  }
  return Array.from(paths);
}

async function cmdValidate() {
  let hasError = false;
  let validatedCount = 0;

  // 1. Dahili referans paket (mustafa-selvi) doğrulaması
  const selviRoomsAbs = resolveInside(PUBLIC_DIR, "/selvi/rooms.json");
  const selviPackTsAbs = path.resolve(ROOT, "src/lib/sanal-tur/packs/mustafa-selvi.pack.ts");
  const selviManifestAbs = path.resolve(ROOT, "src/lib/canli-tur/selvi-8ee10db5.json");
  if (!selviRoomsAbs || !existsSync(selviRoomsAbs) || !existsSync(selviPackTsAbs) || !existsSync(selviManifestAbs)) {
    console.error("[HATA] Referans paket (mustafa-selvi) temel dosyaları eksik.");
    hasError = true;
  } else {
    try {
      const selviRooms = JSON.parse(await readFile(selviRoomsAbs, "utf8"));
      if (!Array.isArray(selviRooms) || selviRooms.length === 0) {
        console.error("[HATA] public/selvi/rooms.json geçerli oda listesi içermiyor.");
        hasError = true;
      } else {
        console.log(`[OK] mustafa-selvi (dahili referans, selvi-kat-bin-v1, ${selviRooms.length} oda)`);
        validatedCount++;
      }
    } catch (err) {
      console.error(`[HATA] public/selvi/rooms.json okunamadı: ${err.message}`);
      hasError = true;
    }
  }

  // 2. Drop-in paketleri tara: public/tours/*/pack.json
  if (existsSync(TOURS_DIR)) {
    const entries = await readdir(TOURS_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const slug = entry.name;
      const packDir = path.resolve(TOURS_DIR, slug);
      const packPath = path.join(packDir, "pack.json");
      if (!existsSync(packPath)) {
        console.warn(`[UYARI] public/tours/${slug} içinde pack.json bulunamadı; atlandı.`);
        continue;
      }

      if (!isSafeSlug(slug)) {
        console.error(`[HATA] Geçersiz paket klasör adı: ${slug}`);
        hasError = true;
        continue;
      }

      let raw;
      try {
        raw = JSON.parse(await readFile(packPath, "utf8"));
      } catch (err) {
        console.error(`[HATA] public/tours/${slug}/pack.json okunamadı: ${err.message}`);
        hasError = true;
        continue;
      }

      // Opsiyonel roomsFile desteği
      if (typeof raw.roomsFile === "string" && raw.roomsFile.trim()) {
        const roomsAbs = resolveInside(packDir, raw.roomsFile.trim());
        if (!roomsAbs || !existsSync(roomsAbs)) {
          console.error(`[HATA] ${slug}: roomsFile bulunamadı veya güvenli değil (${raw.roomsFile})`);
          hasError = true;
          continue;
        }
        try {
          raw = { ...raw, rooms: JSON.parse(await readFile(roomsAbs, "utf8")) };
        } catch (err) {
          console.error(`[HATA] ${slug}: roomsFile JSON hatası: ${err.message}`);
          hasError = true;
          continue;
        }
      }

      const { errors, warnings } = validatePackObject(raw, slug);

      // Varlık dosyaları mevcut mu?
      const assetPaths = collectPackAssetPaths(raw);
      for (const asset of assetPaths) {
        const abs = resolveInside(PUBLIC_DIR, asset);
        if (!abs || !existsSync(abs)) {
          errors.push(`Eksik varlık dosyası: public${asset}`);
        }
      }

      // SHA-256 bütünlük kontrolü (integrity.files tanımlıysa)
      if (raw.integrity && typeof raw.integrity === "object") {
        if (raw.integrity.algorithm !== "sha256") {
          errors.push(`integrity.algorithm "sha256" olmalıdır.`);
        }
        if (raw.integrity.files && typeof raw.integrity.files === "object") {
          for (const [relFile, expectedHash] of Object.entries(raw.integrity.files)) {
            if (typeof expectedHash !== "string" || !SHA256_RE.test(expectedHash)) {
              errors.push(`integrity.files["${relFile}"] geçerli 64 haneli SHA-256 değil.`);
              continue;
            }
            const fileAbs = resolveInside(packDir, relFile);
            if (!fileAbs || !existsSync(fileAbs)) {
              errors.push(`integrity dosyası bulunamadı: ${relFile}`);
              continue;
            }
            const actualHash = await sha256File(fileAbs);
            if (actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
              errors.push(`SHA-256 uyuşmazlığı: ${relFile}`);
            }
          }
        }
      }

      for (const w of warnings) {
        console.warn(`[UYARI] ${slug}: ${w}`);
      }
      if (errors.length > 0) {
        hasError = true;
        console.error(`[HATA] ${slug}:`);
        for (const e of errors) console.error(`  - ${e}`);
      } else {
        console.log(`[OK] ${slug} (${raw.driver}, ${raw.rooms.length} oda, ${raw.gallery.length} görsel)`);
        validatedCount++;
      }
    }
  }

  if (hasError) {
    console.error("\nTourPack doğrulaması başarısız.");
    process.exit(1);
  }
  console.log(`\nTourPack doğrulaması tamamlandı (${validatedCount} paket geçerli).`);
}

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = "true";
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

function titleFromSlug(slug) {
  return slug
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

async function cmdNew(args) {
  const { flags, positional } = parseFlags(args);
  const slug = positional[0];
  if (!slug || !isSafeSlug(slug)) {
    console.error("Hata: Geçerli bir slug verin (küçük harf, rakam, tire). Örn: npm run tourpack:new -- ornek-villa");
    process.exit(1);
  }

  const packDir = resolveInside(TOURS_DIR, slug);
  if (!packDir) {
    console.error("Hata: Geçersiz hedef dizin.");
    process.exit(1);
  }
  if (existsSync(packDir)) {
    console.error(`Hata: public/tours/${slug} zaten mevcut; üzerine yazılmadı.`);
    process.exit(1);
  }

  const title = flags.title?.trim() || titleFromSlug(slug);
  const floorLabel = flags.floor?.trim() || "Zemin Kat";
  const parsedUnits = (flags.units || "1")
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9999);
  const units = parsedUnits.length > 0 ? Array.from(new Set(parsedUnits)) : [1];
  const defaultUnit = units[0];
  const unitCountLabel = units.length === 1 ? "1 bağımsız bölüm" : `${units.length} bağımsız bölüm`;

  const rooms = units.flatMap((unit, idx) => {
    const offsetX = idx * 9;
    return [
      {
        id: idx * 3 + 1,
        unit,
        label: "Salon",
        area: 28.5,
        x: offsetX + 2.5,
        y: 3.0,
        eye: 1.6,
        yaw: 0,
      },
      {
        id: idx * 3 + 2,
        unit,
        label: "Mutfak",
        area: 14.0,
        x: offsetX + 6.0,
        y: 3.0,
        eye: 1.6,
        yaw: 1.57,
      },
      {
        id: idx * 3 + 3,
        unit,
        label: "Yatak Odası",
        area: 16.5,
        x: offsetX + 2.5,
        y: 7.0,
        eye: 1.6,
        yaw: 3.14,
      },
    ];
  });

  const driverArg = (flags.driver || "glb").trim().toLowerCase();
  const resolvedDriver =
    driverArg === "splat" || driverArg === "gaussian-splat-v1"
      ? "gaussian-splat-v1"
      : driverArg === "pano" || driverArg === "pano-360-v1"
        ? "pano-360-v1"
        : "glb-scene-v1";

  const pack = {
    schema: "tour-pack-v1",
    id: slug,
    slug,
    driver: resolvedDriver,
    sceneVersion: `${slug}-v1`,
    title,
    floorLabel,
    tourFloorLabel: floorLabel,
    unitCountLabel,
    defaultUnit,
    defaultRoomLabel: "Salon",
    units,
    coverImage: `/tours/${slug}/kapak.webp`,
    gallery: [
      {
        id: "salon-gunduz",
        src: `/tours/${slug}/kapak.webp`,
        title: "Salon — Gündüz",
        unit: defaultUnit,
        roomLabel: "Salon",
        lighting: "day",
      },
    ],
    roomsFile: "rooms.json",
    plan: {
      kind: "auto-rooms",
      padding: 80,
    },
    ...(resolvedDriver === "glb-scene-v1"
      ? {
          glb: {
            sceneUrl: `/tours/${slug}/scene.glb`,
            upAxis: "y",
            eyeHeight: 1.6,
            walkSpeed: 2.35,
            dayExposure: 1.08,
            nightExposure: 0.72,
            lightingMode: "realtime",
          },
        }
      : {}),
    ...(resolvedDriver === "gaussian-splat-v1"
      ? {
          splat: {
            splatUrl: `/tours/${slug}/scene.splat`,
            upAxis: "-y",
            scale: 1,
            eyeHeight: 1.6,
            walkSpeed: 2.35,
            splatScale: 1,
            dayExposure: 1.05,
            nightExposure: 0.78,
          },
        }
      : {}),
    ...(resolvedDriver === "pano-360-v1"
      ? {
          panoramas: [
            {
              roomId: rooms[0].id,
              src: `/tours/${slug}/salon-360.webp`,
              yawOffsetDeg: 0,
            },
          ],
        }
      : {}),
    capabilities: {
      personalLayouts: resolvedDriver === "glb-scene-v1",
      namedVersions: resolvedDriver === "glb-scene-v1",
      liveTour: false,
      comparison: resolvedDriver === "glb-scene-v1",
      furnitureEditor: resolvedDriver === "glb-scene-v1",
      laserTools: false,
      cabinetBuilder: false,
      metraj: resolvedDriver === "glb-scene-v1",
      shareQr: true,
    },
  };

  const readme =
    resolvedDriver === "gaussian-splat-v1"
      ? `# ${title} — TourPack v1 (3D Gaussian Splatting)

Bu klasör \`gaussian-splat-v1\` sürücüsüyle otomatik oluşturuldu.

## Yapmanız Gerekenler

1. Luma AI, Polycam, PostShot, Scaniverse veya Nerfstudio çıktısı olan \`.splat\` veya 3DGS binary \`.ply\` dosyanızı \`public/tours/${slug}/scene.splat\` olarak yerleştirin.
   - COLMAP / OpenCV (Y-aşağı) taramalarda \`splat.upAxis: "-y"\` kullanın; Three.js (Y-yukarı) için \`"y"\`, Blender/CAD (Z-yukarı) için \`"z"\` seçin.
   - İsteğe bağlı akşam taraması için \`splat.nightSplatUrl\` ekleyin.
2. Kapak görselini \`public/tours/${slug}/kapak.webp\` olarak ekleyin.
3. Oda başlangıç konumlarını \`rooms.json\` içinde güncelleyin.
4. Bütünlük özetini üretip paketi doğrulayın:
   \`\`\`bash
   npm run tourpack:manifest -- ${slug}
   npm run tourpack:validate
   \`\`\`
`
      : `# ${title} — TourPack v1 Paketi

Bu klasör \`tour-pack-v1\` (\`${resolvedDriver}\`) standardıyla otomatik oluşturuldu.

## Yapmanız Gerekenler

1. Blender / Cycles / Corona / V-Ray sahnenizi \`public/tours/${slug}/scene.glb\` olarak yerleştirin.
   - Gerçek HDRI ortam ışığı için \`glb.envMapUrl\` (\`.hdr\` / \`.exr\`) ve pişirilmiş (baked) ışık haritaları için \`glb.lightingMode: "baked-lightmap"\` + \`glb.lightmaps\` tanımlayabilirsiniz.
   - Taşınabilir eşyaları \`esya_\`, \`mobilya_\`, \`item_\` veya \`movable_\` ön ekiyle adlandırın.
2. Kapak görselini \`public/tours/${slug}/kapak.webp\` olarak ekleyin.
3. Oda koordinatlarını \`rooms.json\` içinde güncelleyin.
4. Bütünlük özetini üretip paketi doğrulayın:
   \`\`\`bash
   npm run tourpack:manifest -- ${slug}
   npm run tourpack:validate
   \`\`\`
5. Uygulamayı yenilediğinizde proje \`/sanal-tur\` kataloğunda ve \`/sanal-tur/proje/${slug}\` adresinde otomatik görünür.
`;

  await mkdir(packDir, { recursive: true });
  await writeFile(path.join(packDir, "pack.json"), `${JSON.stringify(pack, null, 2)}\n`, "utf8");
  await writeFile(path.join(packDir, "rooms.json"), `${JSON.stringify(rooms, null, 2)}\n`, "utf8");
  await writeFile(path.join(packDir, "README-PAKET.md"), readme, "utf8");

  console.log(`[OK] Yeni TourPack iskeleti oluşturuldu (${resolvedDriver}): public/tours/${slug}/`);
  console.log(
    resolvedDriver === "gaussian-splat-v1"
      ? "Sonraki adımlar: scene.splat (veya .ply) ve kapak.webp ekleyin, ardından tourpack:manifest ve tourpack:validate çalıştırın."
      : "Sonraki adımlar: scene.glb ve kapak.webp ekleyin, ardından tourpack:manifest ve tourpack:validate çalıştırın.",
  );
}

async function listFilesRecursive(dir, baseDir) {
  const results = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listFilesRecursive(abs, baseDir)));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, abs).split(path.sep).join("/");
      results.push({ rel, abs });
    }
  }
  return results;
}

async function cmdManifest(args) {
  const { positional } = parseFlags(args);
  const slug = positional[0];
  if (!slug || !isSafeSlug(slug)) {
    console.error("Hata: Geçerli bir slug verin. Örn: npm run tourpack:manifest -- ornek-villa");
    process.exit(1);
  }

  const packDir = resolveInside(TOURS_DIR, slug);
  if (!packDir || !existsSync(packDir)) {
    console.error(`Hata: public/tours/${slug} bulunamadı.`);
    process.exit(1);
  }
  const packPath = path.join(packDir, "pack.json");
  if (!existsSync(packPath)) {
    console.error(`Hata: public/tours/${slug}/pack.json bulunamadı.`);
    process.exit(1);
  }

  const raw = JSON.parse(await readFile(packPath, "utf8"));
  const allFiles = await listFilesRecursive(packDir, packDir);
  const ignored = new Set(["pack.json", "README-PAKET.md"]);
  const files = {};

  for (const item of allFiles.sort((a, b) => a.rel.localeCompare(b.rel))) {
    if (ignored.has(item.rel) || item.rel.startsWith(".")) continue;
    const info = await stat(item.abs);
    if (!info.isFile()) continue;
    files[item.rel] = await sha256File(item.abs);
  }

  raw.integrity = {
    algorithm: "sha256",
    generatedAt: new Date().toISOString(),
    files,
  };

  await writeFile(packPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  console.log(`[OK] ${slug} için SHA-256 bütünlük özeti güncellendi (${Object.keys(files).length} dosya).`);
}

function printHelp() {
  console.log(`TourPack v1 CLI

Komutlar:
  validate                                                    Tüm dahili ve drop-in TourPack paketlerini doğrular
  new <slug> [--driver glb|splat|pano] [--title "..."]        public/tours/<slug>/ altında yeni paket iskeleti oluşturur
  manifest <slug>                                             Paket dosyalarının SHA-256 bütünlük özetini pack.json'a yazar
`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case "validate":
      await cmdValidate();
      break;
    case "new":
      await cmdNew(rest);
      break;
    case "manifest":
      await cmdManifest(rest);
      break;
    case "help":
    case "--help":
    case "-h":
    case undefined:
      printHelp();
      break;
    default:
      console.error(`Bilinmeyen komut: ${command}`);
      printHelp();
      process.exit(1);
  }
}

main().catch((err) => {
  console.error("TourPack CLI hatası:", err);
  process.exit(1);
});
