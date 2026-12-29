import { z } from "zod";

export const TOUR_PACK_SCHEMA_VERSION = "tour-pack-v1" as const;

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SAFE_ASSET_RE = /^\/[A-Za-z0-9][A-Za-z0-9/._-]*$/;

export function isSafeTourSlug(value: string): boolean {
  return SLUG_RE.test(value);
}

export function isSafeAssetPath(value: string): boolean {
  if (!value || value.length > 240) return false;
  if (!SAFE_ASSET_RE.test(value)) return false;
  if (value.includes("..") || value.includes("//")) return false;
  return true;
}

const SafeSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isSafeTourSlug, "Slug yalnızca küçük harf, rakam ve tire içerebilir.");

const SafeAssetPathSchema = z
  .string()
  .min(2)
  .max(240)
  .refine(
    isSafeAssetPath,
    "Varlık yolu '/' ile başlayan güvenli yerel bir yol olmalıdır.",
  );

export const TourPackRoomSchema = z.object({
  id: z.number().int().min(1).max(99999),
  unit: z.number().int().min(0).max(9999),
  label: z.string().min(1).max(80),
  area: z.number().finite().positive().max(100000),
  x: z.number().finite(),
  y: z.number().finite(),
  eye: z.number().finite().min(0.4).max(10).optional(),
  yaw: z.number().finite(),
});

export type TourPackRoom = z.infer<typeof TourPackRoomSchema>;

export const TourPackGalleryItemSchema = z.object({
  id: z.string().min(1).max(80),
  src: SafeAssetPathSchema,
  title: z.string().min(1).max(120),
  unit: z.number().int().min(0).max(9999).optional(),
  roomLabel: z.string().min(1).max(80).optional(),
  lighting: z.enum(["day", "night"]).optional(),
  focalDesktop: z.string().min(1).max(40).optional(),
  focalMobile: z.string().min(1).max(40).optional(),
});

export type TourPackGalleryItem = z.infer<typeof TourPackGalleryItemSchema>;

export const TourPackPlanSpecSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("svg-paths"),
    viewBox: z.string().min(3).max(60),
    height: z.number().finite().positive(),
    scale: z.number().finite().positive(),
    invertY: z.boolean().default(true),
    unitPaths: z.record(z.string(), z.string().min(1)),
    wallPaths: z.array(z.string().min(1)),
  }),
  z.object({
    kind: z.literal("image"),
    src: SafeAssetPathSchema,
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
    bounds: z.tuple([
      z.number().finite(),
      z.number().finite(),
      z.number().finite(),
      z.number().finite(),
    ]),
  }),
  z.object({
    kind: z.literal("auto-rooms"),
    padding: z.number().finite().min(16).max(240).default(80),
  }),
]);

export type TourPackPlanSpec = z.infer<typeof TourPackPlanSpecSchema>;

export const TourPackGlbLightingModeSchema = z.enum([
  "realtime",
  "baked-lightmap",
  "baked-unlit",
]);

export type TourPackGlbLightingMode = z.infer<
  typeof TourPackGlbLightingModeSchema
>;

export const TourPackGlbConfigSchema = z.object({
  sceneUrl: SafeAssetPathSchema,
  nightSceneUrl: SafeAssetPathSchema.optional(),
  upAxis: z.enum(["y", "z"]).default("y"),
  eyeHeight: z.number().finite().min(1.0).max(2.4).default(1.6),
  walkSpeed: z.number().finite().min(0.6).max(6.0).default(2.35),
  dayExposure: z.number().finite().min(0.3).max(2.5).default(1.08),
  nightExposure: z.number().finite().min(0.2).max(2.0).default(0.72),
  /** Optional HDRI/EXR/equirectangular environment map (.hdr, .exr, .webp, .jpg, .png) */
  envMapUrl: SafeAssetPathSchema.optional(),
  /** Optional evening/night HDRI/EXR environment map */
  nightEnvMapUrl: SafeAssetPathSchema.optional(),
  /** Show blurred HDRI as sky/window background */
  envMapBackground: z.boolean().optional(),
  /** Environment IBL intensity multiplier */
  envMapIntensity: z.number().finite().min(0.05).max(3.0).optional(),
  /** Lighting workflow: realtime PBR, Cycles/V-Ray baked UV2 lightmaps, or fully baked unlit */
  lightingMode: TourPackGlbLightingModeSchema.optional(),
  /** Mesh/material pattern (or "*" atlas) -> baked day lightmap texture path */
  lightmaps: z.record(z.string().min(1).max(80), SafeAssetPathSchema).optional(),
  /** Mesh/material pattern (or "*" atlas) -> baked night lightmap texture path */
  nightLightmaps: z.record(z.string().min(1).max(80), SafeAssetPathSchema).optional(),
  /** Baked lightmap intensity multiplier */
  lightmapIntensity: z.number().finite().min(0.1).max(4.0).optional(),
});

export type TourPackGlbConfig = z.infer<typeof TourPackGlbConfigSchema>;

export const TourPackSplatConfigSchema = z.object({
  /** 3D Gaussian Splatting scene file (.splat or 3DGS binary .ply) */
  splatUrl: SafeAssetPathSchema,
  /** Optional evening/night 3DGS capture (.splat or .ply) */
  nightSplatUrl: SafeAssetPathSchema.optional(),
  /** Coordinate convention: "y" (Three/Web), "z" (Blender), "-y" (COLMAP/OpenCV) */
  upAxis: z.enum(["y", "z", "-y"]).default("y"),
  /** Uniform scene scale factor */
  scale: z.number().finite().min(0.01).max(100).default(1.0),
  /** World translation offset [x, y, z] in meters */
  offset: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).default([0, 0, 0]),
  /** Euler rotation in degrees [rx, ry, rz] */
  rotationDeg: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).default([0, 0, 0]),
  eyeHeight: z.number().finite().min(0.6).max(3.5).default(1.6),
  walkSpeed: z.number().finite().min(0.4).max(6.0).default(2.1),
  /** Visual multiplier for Gaussian ellipse radii */
  splatScale: z.number().finite().min(0.25).max(2.5).default(1.0),
  background: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#161412"),
  dayExposure: z.number().finite().min(0.3).max(2.5).default(1.05),
  nightExposure: z.number().finite().min(0.2).max(2.0).default(0.78),
  maxSplats: z.number().int().min(1000).max(4000000).default(500000),
});

export type TourPackSplatConfig = z.infer<typeof TourPackSplatConfigSchema>;

export const TourPackPanoLinkSchema = z.object({
  toRoomId: z.number().int().min(1).max(99999),
  /** Horizontal direction in degrees (0 = north/+Y, 90 = east/+X, clockwise) */
  yawDeg: z.number().finite(),
  /** Vertical pitch in degrees (-45..45, default -4) */
  pitchDeg: z.number().finite().min(-60).max(60).default(-4),
  label: z.string().min(1).max(80).optional(),
});

export type TourPackPanoLink = z.infer<typeof TourPackPanoLinkSchema>;

export const TourPackPanoRoomSchema = z.object({
  roomId: z.number().int().min(1).max(99999),
  /** Equirectangular 360° panorama image path (.webp / .jpg / .png) */
  src: SafeAssetPathSchema,
  /** Optional evening / night 360° panorama variant */
  nightSrc: SafeAssetPathSchema.optional(),
  /** Optional initial horizontal heading in degrees */
  initialYawDeg: z.number().finite().optional(),
  /** Explicit directional doorway hotspots to connected rooms */
  links: z.array(TourPackPanoLinkSchema).default([]),
});

export type TourPackPanoRoom = z.infer<typeof TourPackPanoRoomSchema>;

export const TourPackExteriorSchema = z.object({
  /** 360° exterior turntable frames (ordered clockwise) or single hero image */
  frames: z.array(SafeAssetPathSchema).min(1),
  /** Optional still exterior gallery photos */
  photos: z.array(SafeAssetPathSchema).default([]),
  /** Optional unit badge text (e.g. "Zemin Kat · Daire 3") */
  badgeLabel: z.string().min(1).max(80).optional(),
});

export type TourPackExterior = z.infer<typeof TourPackExteriorSchema>;

export const TourPackPromoVideoSchema = z.object({
  src: SafeAssetPathSchema,
  poster: SafeAssetPathSchema.optional(),
  title: z.string().min(1).max(120).optional(),
});

export type TourPackPromoVideo = z.infer<typeof TourPackPromoVideoSchema>;

export const TourPackCapabilitiesSchema = z.object({
  personalLayouts: z.boolean().default(true),
  namedVersions: z.boolean().default(true),
  liveTour: z.boolean().default(false),
  comparison: z.boolean().default(true),
  furnitureEditor: z.boolean().default(true),
  laserTools: z.boolean().default(false),
  cabinetBuilder: z.boolean().default(false),
  metraj: z.boolean().default(true),
  shareQr: z.boolean().default(true),
});

export type TourPackCapabilities = z.infer<typeof TourPackCapabilitiesSchema>;

export const TourPackIntegritySchema = z.object({
  algorithm: z.literal("sha256").default("sha256"),
  generatedAt: z.string().optional(),
  files: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/i)),
});

export type TourPackIntegrity = z.infer<typeof TourPackIntegritySchema>;

export const TourPackSchema = z.object({
  schema: z.literal(TOUR_PACK_SCHEMA_VERSION),
  id: SafeSlugSchema,
  slug: SafeSlugSchema,
  driver: z.enum([
    "selvi-kat-bin-v1",
    "glb-scene-v1",
    "pano-360-v1",
    "gaussian-splat-v1",
  ]),
  sceneVersion: z.string().min(1).max(64),
  title: z.string().min(1).max(100),
  floorLabel: z.string().min(1).max(60),
  tourFloorLabel: z.string().min(1).max(60).optional(),
  unitCountLabel: z.string().min(1).max(60),
  defaultUnit: z.number().int().min(0).max(9999),
  defaultRoomLabel: z.string().min(1).max(80).default("Salon"),
  units: z.array(z.number().int().min(0).max(9999)).min(1),
  unitLabels: z.record(z.string(), z.string().min(1).max(60)).optional(),
  coverImage: SafeAssetPathSchema,
  gallery: z.array(TourPackGalleryItemSchema).min(1),
  rooms: z.array(TourPackRoomSchema).min(1),
  plan: TourPackPlanSpecSchema,
  glb: TourPackGlbConfigSchema.optional(),
  splat: TourPackSplatConfigSchema.optional(),
  panoramas: z.array(TourPackPanoRoomSchema).optional(),
  exterior: TourPackExteriorSchema.optional(),
  promoVideo: TourPackPromoVideoSchema.optional(),
  capabilities: TourPackCapabilitiesSchema,
  integrity: TourPackIntegritySchema.optional(),
});

export type TourPack = z.infer<typeof TourPackSchema>;

export type TourPackIssue = {
  severity: "error" | "warning";
  path: string;
  message: string;
};

export type TourPackValidationResult =
  | { ok: true; pack: TourPack; warnings: TourPackIssue[] }
  | { ok: false; errors: TourPackIssue[]; warnings: TourPackIssue[] };

/**
 * Full structural + semantic validator for any TourPack v1 descriptor.
 */
export function validateTourPack(raw: unknown): TourPackValidationResult {
  const parsed = TourPackSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        severity: "error",
        path: issue.path.join(".") || "root",
        message: issue.message,
      })),
      warnings: [],
    };
  }

  const pack = parsed.data;
  const errors: TourPackIssue[] = [];
  const warnings: TourPackIssue[] = [];

  if (pack.id !== pack.slug) {
    warnings.push({
      severity: "warning",
      path: "id",
      message: `id ("${pack.id}") ile slug ("${pack.slug}") farklı; aynı olması önerilir.`,
    });
  }

  if (!pack.units.includes(pack.defaultUnit)) {
    errors.push({
      severity: "error",
      path: "defaultUnit",
      message: `defaultUnit (${pack.defaultUnit}) units listesinde yer almalıdır.`,
    });
  }

  const seenRoomIds = new Set<number>();
  for (const room of pack.rooms) {
    if (seenRoomIds.has(room.id)) {
      errors.push({
        severity: "error",
        path: `rooms.${room.id}`,
        message: `Yinelenen oda kimliği: ${room.id}`,
      });
    }
    seenRoomIds.add(room.id);
    if (!pack.units.includes(room.unit)) {
      errors.push({
        severity: "error",
        path: `rooms.${room.id}.unit`,
        message: `Oda birimi (${room.unit}) units listesinde tanımlı değil.`,
      });
    }
  }

  if (pack.driver === "glb-scene-v1" && !pack.glb) {
    errors.push({
      severity: "error",
      path: "glb",
      message: "glb-scene-v1 sürücüsü için glb.sceneUrl zorunludur.",
    });
  }

  if (pack.driver === "glb-scene-v1" && pack.glb) {
    if (!/\.(glb|gltf)$/i.test(pack.glb.sceneUrl)) {
      errors.push({
        severity: "error",
        path: "glb.sceneUrl",
        message: "glb.sceneUrl .glb veya .gltf uzantılı olmalıdır.",
      });
    }
    if (
      pack.glb.nightSceneUrl &&
      !/\.(glb|gltf)$/i.test(pack.glb.nightSceneUrl)
    ) {
      errors.push({
        severity: "error",
        path: "glb.nightSceneUrl",
        message: "glb.nightSceneUrl .glb veya .gltf uzantılı olmalıdır.",
      });
    }
    if (
      pack.glb.envMapUrl &&
      !/\.(hdr|exr|png|jpg|jpeg|webp)$/i.test(pack.glb.envMapUrl)
    ) {
      errors.push({
        severity: "error",
        path: "glb.envMapUrl",
        message: "glb.envMapUrl .hdr, .exr, .png, .jpg veya .webp uzantılı olmalıdır.",
      });
    }
    if (
      pack.glb.nightEnvMapUrl &&
      !/\.(hdr|exr|png|jpg|jpeg|webp)$/i.test(pack.glb.nightEnvMapUrl)
    ) {
      errors.push({
        severity: "error",
        path: "glb.nightEnvMapUrl",
        message: "glb.nightEnvMapUrl .hdr, .exr, .png, .jpg veya .webp uzantılı olmalıdır.",
      });
    }
    for (const [label, mapObj] of [
      ["glb.lightmaps", pack.glb.lightmaps],
      ["glb.nightLightmaps", pack.glb.nightLightmaps],
    ] as const) {
      if (!mapObj) continue;
      for (const [key, url] of Object.entries(mapObj)) {
        if (!/\.(png|jpg|jpeg|webp|hdr|exr)$/i.test(url)) {
          errors.push({
            severity: "error",
            path: `${label}.${key}`,
            message: `${label}["${key}"] geçerli görsel veya HDR/EXR uzantılı olmalıdır.`,
          });
        }
      }
    }
  }

  if (pack.driver === "gaussian-splat-v1" && !pack.splat) {
    errors.push({
      severity: "error",
      path: "splat",
      message: "gaussian-splat-v1 sürücüsü için splat.splatUrl zorunludur.",
    });
  }

  if (pack.driver === "gaussian-splat-v1" && pack.splat) {
    if (!/\.(splat|ply)$/i.test(pack.splat.splatUrl)) {
      errors.push({
        severity: "error",
        path: "splat.splatUrl",
        message: "splat.splatUrl .splat veya .ply uzantılı olmalıdır.",
      });
    }
    if (
      pack.splat.nightSplatUrl &&
      !/\.(splat|ply)$/i.test(pack.splat.nightSplatUrl)
    ) {
      errors.push({
        severity: "error",
        path: "splat.nightSplatUrl",
        message: "splat.nightSplatUrl .splat veya .ply uzantılı olmalıdır.",
      });
    }
  }

  if (pack.driver === "pano-360-v1" && (!pack.panoramas || pack.panoramas.length === 0)) {
    errors.push({
      severity: "error",
      path: "panoramas",
      message: "pano-360-v1 sürücüsü için en az bir 360° oda panoraması zorunludur.",
    });
  }

  if (pack.panoramas && pack.panoramas.length > 0) {
    const seenPanoRooms = new Set<number>();
    for (const pano of pack.panoramas) {
      if (!seenRoomIds.has(pano.roomId)) {
        errors.push({
          severity: "error",
          path: `panoramas.${pano.roomId}`,
          message: `Panorama oda kimliği (${pano.roomId}) rooms listesinde bulunamadı.`,
        });
      }
      if (seenPanoRooms.has(pano.roomId)) {
        warnings.push({
          severity: "warning",
          path: `panoramas.${pano.roomId}`,
          message: `Yinelenen panorama oda kimliği: ${pano.roomId}`,
        });
      }
      seenPanoRooms.add(pano.roomId);
      for (const link of pano.links) {
        if (!seenRoomIds.has(link.toRoomId)) {
          errors.push({
            severity: "error",
            path: `panoramas.${pano.roomId}.links.${link.toRoomId}`,
            message: `Geçiş hedef oda kimliği (${link.toRoomId}) rooms listesinde bulunamadı.`,
          });
        }
      }
    }
  }

  if (pack.plan.kind === "image") {
    const [minX, minY, maxX, maxY] = pack.plan.bounds;
    if (maxX <= minX || maxY <= minY) {
      errors.push({
        severity: "error",
        path: "plan.bounds",
        message: "plan.bounds için maxX > minX ve maxY > minY olmalıdır.",
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }
  return { ok: true, pack, warnings };
}

export type TourStorageSlot =
  | "guest"
  | "account"
  | "cabinets"
  | "laser"
  | "lastRoom";

/**
 * Returns a project-isolated localStorage key while preserving 100% backward
 * compatibility with existing Mustafa Selvi browser drafts.
 */
export function tourStorageKey(
  projectSlug: string,
  slot: TourStorageSlot,
  ownerId?: string,
): string {
  const cleanSlug = projectSlug.trim().toLowerCase() || "mustafa-selvi";
  const isLegacySelvi = cleanSlug === "mustafa-selvi";

  switch (slot) {
    case "guest":
      return isLegacySelvi ? "selvi.guest.v1" : `tour.${cleanSlug}.guest.v1`;
    case "account":
      return isLegacySelvi
        ? `selvi.v1.${ownerId ?? ""}`
        : `tour.${cleanSlug}.v1.${ownerId ?? ""}`;
    case "cabinets":
      return isLegacySelvi
        ? "selvi.cabinets.v1"
        : `tour.${cleanSlug}.cabinets.v1`;
    case "laser":
      return isLegacySelvi
        ? "selvi-laser-tools-v1"
        : `tour.${cleanSlug}.laser.v1`;
    case "lastRoom":
      return `sanalTur.lastRoom.v1.${cleanSlug}`;
  }
}

/**
 * Produces clean, project-scoped export filenames for JSON/CSV downloads.
 */
export function tourExportFilename(
  projectSlug: string,
  suffix: string,
  ext: "json" | "csv",
): string {
  const safeSlug =
    projectSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "sanal-tur";
  const safeSuffix = suffix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return safeSuffix
    ? `${safeSlug}-${safeSuffix}.${ext}`
    : `${safeSlug}.${ext}`;
}

export function formatTourUnitName(
  unit: number,
  unitLabels?: Record<string, string>,
  style: "full" | "short" = "full",
): string {
  const custom = unitLabels?.[String(unit)];
  if (custom) return custom;
  if (style === "short") {
    return unit ? `D${unit}` : "Ortak";
  }
  return unit ? `Daire ${unit}` : "Kat holü";
}

export type TourPackSummary = {
  schema: typeof TOUR_PACK_SCHEMA_VERSION;
  id: string;
  slug: string;
  driver: TourPack["driver"];
  sceneVersion: string;
  title: string;
  floorLabel: string;
  unitCountLabel: string;
  coverImage: string;
  unitCount: number;
  roomCount: number;
  galleryCount: number;
  capabilities: TourPackCapabilities;
};

export function summarizeTourPack(pack: TourPack): TourPackSummary {
  return {
    schema: pack.schema,
    id: pack.id,
    slug: pack.slug,
    driver: pack.driver,
    sceneVersion: pack.sceneVersion,
    title: pack.title,
    floorLabel: pack.floorLabel,
    unitCountLabel: pack.unitCountLabel,
    coverImage: pack.coverImage,
    unitCount: pack.units.length,
    roomCount: pack.rooms.length,
    galleryCount: pack.gallery.length,
    capabilities: pack.capabilities,
  };
}
