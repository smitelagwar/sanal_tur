import {
  getDefaultRoom,
  roomDisplayLocation,
  unitDisplayName,
  type CatalogRoom,
  type TourProject,
} from "./catalog";

export type ShareScope = "room" | "unit" | "project";
export type ShareLighting = "day" | "night";

export type SocialChannelId =
  | "whatsapp"
  | "linkedin"
  | "x"
  | "telegram"
  | "email"
  | "facebook";

export type SocialShareLink = {
  id: SocialChannelId;
  label: string;
  href: string;
  external: boolean;
};

export type TourShareBundle = {
  scope: ShareScope;
  lighting: ShareLighting;
  relativePath: string;
  url: string;
  shortUrl: string;
  title: string;
  subtitle: string;
  metaLine: string;
  description: string;
  shareText: string;
  previewImage: string;
  previewImageUrl: string;
  fileStem: string;
  channels: SocialShareLink[];
};

export const SITE_BRAND_NAME = "İnşa Blog";
const DEFAULT_FALLBACK_ORIGIN = "https://muhendislik-site.vercel.app";

/**
 * Resolves the canonical public origin for QR codes, OpenGraph tags, and shared links.
 * Portable across AI Studio previews and production engineering portals (muhendislik-site).
 */
export function resolvePublicSiteOrigin(runtimeOrigin?: string): string {
  const candidates = [
    typeof process !== "undefined" ? process.env.NEXT_PUBLIC_SITE_URL : undefined,
    typeof process !== "undefined"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : undefined,
    typeof process !== "undefined" ? process.env.SITE_URL : undefined,
    typeof process !== "undefined" ? process.env.APP_URL : undefined,
    runtimeOrigin,
  ];
  for (const raw of candidates) {
    const clean = sanitizeOrigin(raw);
    if (clean) return clean;
  }
  return DEFAULT_FALLBACK_ORIGIN;
}

export function sanitizeOrigin(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseLightingParam(raw?: string | null): ShareLighting | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "gece" || normalized === "aksam" || normalized === "night") {
    return "night";
  }
  if (normalized === "gunduz" || normalized === "day") {
    return "day";
  }
  return undefined;
}

export function formatAreaTr(area: number): string {
  return (
    area.toLocaleString("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + " m²"
  );
}

/**
 * Resolves the target room for a given share scope.
 * - "room": the exact current room
 * - "unit": the unit's main entry/Salon (or largest room in that unit)
 * - "project": null (project showcase root)
 */
export function resolveShareTargetRoom(
  project: Pick<TourProject, "rooms" | "defaultUnit" | "defaultRoomLabel">,
  scope: ShareScope,
  currentRoom?: CatalogRoom | null,
): CatalogRoom | null {
  if (scope === "project") return null;
  const fallback =
    currentRoom ??
    project.rooms.find(
      (r) =>
        r.unit === project.defaultUnit &&
        r.label === project.defaultRoomLabel,
    ) ??
    project.rooms[0] ??
    null;

  if (!fallback) return null;
  if (scope === "room") return fallback;

  const sameUnit = project.rooms.filter((r) => r.unit === fallback.unit);
  if (sameUnit.length === 0) return fallback;
  return (
    sameUnit.find((r) => r.label === "Salon") ??
    sameUnit.find((r) => r.label === "Antre") ??
    [...sameUnit].sort((a, b) => b.area - a.area)[0] ??
    fallback
  );
}

/**
 * Picks the highest-relevance architectural render for social share cards & printable QR posters.
 */
export function resolveSharePreviewImage(
  project: Pick<TourProject, "coverImage" | "gallery">,
  room?: Pick<CatalogRoom, "unit" | "label"> | null,
  lighting: ShareLighting = "day",
): string {
  const gallery = project.gallery;
  if (lighting === "night") {
    const nightSlides = gallery.filter((g) => g.lighting === "night");
    if (nightSlides.length > 0) {
      if (room) {
        const exactNight = nightSlides.find(
          (g) => g.unit === room.unit && g.roomLabel === room.label,
        );
        if (exactNight) return exactNight.src;
        const labelNight = nightSlides.find((g) => g.roomLabel === room.label);
        if (labelNight) return labelNight.src;
      }
      const salonNight = nightSlides.find((g) => g.roomLabel === "Salon");
      return (salonNight ?? nightSlides[0]).src;
    }
  }

  if (room) {
    const exact = gallery.find(
      (g) =>
        g.lighting !== "night" &&
        g.unit === room.unit &&
        g.roomLabel === room.label,
    );
    if (exact) return exact.src;

    const byLabel = gallery.find(
      (g) => g.lighting !== "night" && g.roomLabel === room.label,
    );
    if (byLabel) return byLabel.src;
  }

  return project.coverImage || gallery[0]?.src || "/selvi/Salon.webp";
}

export function buildTourSharePath(options: {
  projectSlug: string;
  scope: ShareScope;
  roomId?: number | null;
  lighting?: ShareLighting;
}): string {
  const base = `/sanal-tur/proje/${encodeURIComponent(options.projectSlug)}`;
  if (options.scope === "project") {
    return options.lighting === "night" ? `${base}?isik=gece` : base;
  }
  const params = new URLSearchParams();
  params.set("mod", "orijinal");
  if (typeof options.roomId === "number" && Number.isInteger(options.roomId)) {
    params.set("oda", String(options.roomId));
  }
  if (options.lighting === "night") {
    params.set("isik", "gece");
  }
  return `${base}?${params.toString()}`;
}

function slugifyFilePart(input: string): string {
  return input
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatShortDisplayUrl(fullUrl: string): string {
  try {
    const u = new URL(fullUrl);
    return `${u.host}${u.pathname}${u.search}`;
  } catch {
    return fullUrl.replace(/^https?:\/\//i, "");
  }
}

export type PublicShareContext = {
  token: string;
  scope: ShareScope;
  lighting: ShareLighting;
  note?: string;
  expiresAt?: string | null;
};

export function buildTourShareBundle(options: {
  project: TourProject;
  scope: ShareScope;
  currentRoom?: CatalogRoom | null;
  lighting?: ShareLighting;
  origin?: string;
  shareToken?: string | null;
  note?: string;
}): TourShareBundle {
  const { project, scope } = options;
  const lighting: ShareLighting = options.lighting ?? "day";
  const origin = sanitizeOrigin(options.origin) ?? resolvePublicSiteOrigin();
  const targetRoom = resolveShareTargetRoom(project, scope, options.currentRoom);
  const lightingSuffix = lighting === "night" ? " · Akşam ışığı" : "";
  const cleanToken = options.shareToken?.trim() || null;
  const cleanNote = (options.note ?? "").trim();

  const relativePath = cleanToken
    ? `/t/${encodeURIComponent(cleanToken)}`
    : buildTourSharePath({
        projectSlug: project.slug,
        scope,
        roomId: targetRoom?.id ?? null,
        lighting,
      });
  const url = `${origin}${relativePath}`;
  const shortUrl = formatShortDisplayUrl(url);

  let title: string;
  let subtitle: string;
  let metaLine: string;
  let description: string;
  let fileStem: string;

  if (scope === "project" || !targetRoom) {
    title = `${project.title} | 3B Sanal Tur`;
    subtitle = `${project.floorLabel} · ${project.unitCountLabel}`;
    metaLine = `${project.title} · ${project.floorLabel} · ${project.unitCountLabel}`;
    description = `${project.title} projesinin ${project.floorLabel.toLocaleLowerCase("tr-TR")} katındaki ${project.unitCountLabel.toLocaleLowerCase("tr-TR")} planını 3B sanal tur ile tarayıcıdan gezin, ölçü ve yerleşimleri inceleyin.`;
    fileStem = slugifyFilePart(`${project.slug}-sanal-tur`);
  } else if (scope === "unit") {
    const unitLabel = unitDisplayName(targetRoom.unit, project.unitLabels);
    title = `${project.title} · ${unitLabel} | 3B Sanal Tur`;
    subtitle = `${unitLabel} · ${project.floorLabel}${lightingSuffix}`;
    metaLine = `${project.title} · ${unitLabel} · ${project.floorLabel}`;
    description = `${project.title} ${unitLabel} 3B sanal turunu tarayıcıdan anında gezin, tüm odaları, ölçüleri ve mimari yerleşimi inceleyin.`;
    fileStem = slugifyFilePart(`${project.slug}-${unitLabel}`);
  } else {
    const roomLoc = roomDisplayLocation(targetRoom, project.unitLabels);
    const areaText = formatAreaTr(targetRoom.area);
    title = `${project.title} · ${roomLoc} | 3B Sanal Tur`;
    subtitle = `${roomLoc} · ${areaText}${lightingSuffix}`;
    metaLine = `${project.title} · ${roomLoc} · ${areaText}`;
    description = `${project.title} ${roomLoc} (${areaText}) görünümünü 3B sanal turda tarayıcıdan anında gezin, ölçü ve yerleşimi inceleyin.`;
    fileStem = slugifyFilePart(
      `${project.slug}-${targetRoom.unit ? `d${targetRoom.unit}` : "ortak"}-${targetRoom.label}`,
    );
  }

  const previewImage = resolveSharePreviewImage(project, targetRoom, lighting);
  const previewImageUrl = cleanToken
    ? `${origin}/t/${encodeURIComponent(cleanToken)}/gorsel`
    : `${origin}${previewImage.startsWith("/") ? previewImage : `/${previewImage}`}`;

  const notePrefix = cleanNote ? `${cleanNote}\n` : "";
  const shareText = `${notePrefix}${metaLine} — 3B Sanal Turu tarayıcıdan doğrudan inceleyin:\n${url}`;
  const socialHeadline = cleanNote
    ? `${cleanNote} — ${metaLine}`
    : `${metaLine} — 3B Sanal Tur`;

  const channels: SocialShareLink[] = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      href: `https://wa.me/?text=${encodeURIComponent(shareText)}`,
      external: true,
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
      external: true,
    },
    {
      id: "x",
      label: "X",
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(socialHeadline)}&url=${encodeURIComponent(url)}`,
      external: true,
    },
    {
      id: "telegram",
      label: "Telegram",
      href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(socialHeadline)}`,
      external: true,
    },
    {
      id: "email",
      label: "E-posta",
      href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(shareText)}`,
      external: false,
    },
    {
      id: "facebook",
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
      external: true,
    },
  ];

  return {
    scope,
    lighting,
    relativePath,
    url,
    shortUrl,
    title,
    subtitle,
    metaLine,
    description,
    shareText,
    previewImage,
    previewImageUrl,
    fileStem,
    channels,
  };
}

export function buildTourJsonLd(options: {
  project: TourProject;
  room?: CatalogRoom | null;
  lighting?: ShareLighting;
  origin?: string;
  shareToken?: string | null;
}): Record<string, unknown> {
  const scope: ShareScope = options.room ? "room" : "project";
  const bundle = buildTourShareBundle({
    project: options.project,
    scope,
    currentRoom: options.room ?? getDefaultRoom(options.project),
    lighting: options.lighting,
    origin: options.origin,
    shareToken: options.shareToken,
  });

  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: bundle.title,
    description: bundle.description,
    url: bundle.url,
    image: bundle.previewImageUrl,
    applicationCategory: "DesignApplication",
    operatingSystem: "All",
    inLanguage: "tr-TR",
    isAccessibleForFree: true,
  };
}
