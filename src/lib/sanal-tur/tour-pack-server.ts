import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PROJECTS, type TourProject } from "./catalog";
import {
  isSafeTourSlug,
  summarizeTourPack,
  validateTourPack,
  type TourPackSummary,
} from "./tour-pack";

const DEFAULT_DROP_IN_DIR = path.resolve(process.cwd(), "public", "tours");

/**
 * Scans public/tours/<slug>/pack.json for drop-in TourPack v1 packages.
 * Invalid, malformed, or path-traversing packages are silently rejected so one
 * broken folder can never break the portal catalog.
 */
export async function discoverDropInTourPacks(
  toursRootDir: string = DEFAULT_DROP_IN_DIR,
): Promise<TourProject[]> {
  const resolvedRoot = path.resolve(toursRootDir);
  let entries;
  try {
    entries = await readdir(resolvedRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const discovered: TourProject[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const folderSlug = entry.name;
    if (!isSafeTourSlug(folderSlug)) continue;

    const packDir = path.resolve(resolvedRoot, folderSlug);
    if (!packDir.startsWith(resolvedRoot + path.sep)) continue;

    const packJsonPath = path.resolve(packDir, "pack.json");
    if (!packJsonPath.startsWith(packDir + path.sep)) continue;

    try {
      const rawText = await readFile(packJsonPath, "utf8");
      const rawObj = JSON.parse(rawText) as Record<string, unknown>;

      // Optional external roomsFile (relative to the pack folder)
      if (
        !Array.isArray(rawObj.rooms) &&
        typeof rawObj.roomsFile === "string" &&
        rawObj.roomsFile.trim().length > 0
      ) {
        const cleanRel = rawObj.roomsFile.trim().replace(/^\/+/, "");
        const roomsPath = path.resolve(packDir, cleanRel);
        if (roomsPath.startsWith(packDir + path.sep)) {
          const roomsText = await readFile(roomsPath, "utf8");
          rawObj.rooms = JSON.parse(roomsText);
        }
      }

      if (rawObj.slug !== folderSlug) continue;

      const validated = validateTourPack(rawObj);
      if (validated.ok) {
        discovered.push(validated.pack);
      }
    } catch {
      // Skip invalid or unreadable drop-in folder
    }
  }

  return discovered.sort((a, b) => a.title.localeCompare(b.title, "tr-TR"));
}

/**
 * Returns all built-in + valid drop-in TourPack v1 projects (built-in packs
 * take precedence on slug collision so Mustafa Selvi cannot be shadowed).
 */
export async function getServerTourProjects(
  toursRootDir?: string,
): Promise<TourProject[]> {
  const dropIns = await discoverDropInTourPacks(toursRootDir);
  const bySlug = new Map<string, TourProject>();
  for (const builtin of PROJECTS) {
    bySlug.set(builtin.slug.toLowerCase(), builtin);
  }
  for (const pack of dropIns) {
    const key = pack.slug.toLowerCase();
    if (!bySlug.has(key)) {
      bySlug.set(key, pack);
    }
  }
  return [...bySlug.values()];
}

export async function getServerTourProjectBySlug(
  slug: string,
  toursRootDir?: string,
): Promise<TourProject | null> {
  const clean = slug.trim().toLowerCase();
  if (!isSafeTourSlug(clean)) return null;
  const all = await getServerTourProjects(toursRootDir);
  return all.find((p) => p.slug.toLowerCase() === clean) ?? null;
}

export async function getServerTourPackSummaries(
  toursRootDir?: string,
): Promise<TourPackSummary[]> {
  const all = await getServerTourProjects(toursRootDir);
  return all.map(summarizeTourPack);
}
