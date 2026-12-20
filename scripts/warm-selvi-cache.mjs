import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_LIVE_CACHE_NAME,
  fetchVerifiedSceneAsset,
  getLiveSceneCacheDir,
  getSceneAssetsDir,
  getSceneCacheDir,
  loadLiveSceneOverrides,
  loadSceneManifest,
  resolveInsideDir,
  sha256Hex,
} from "../src/lib/aistudio-compat/scene-cache.mjs";

const args = process.argv.slice(2);
const verifyOnly = args.includes("--verify-only");
const outIdx = args.indexOf("--out");
const outDir =
  outIdx >= 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : null;

const archiveTargetDir = outDir ?? getSceneCacheDir();
const liveTargetDir = outDir
  ? path.join(outDir, DEFAULT_LIVE_CACHE_NAME)
  : getLiveSceneCacheDir();
const assetsDir = getSceneAssetsDir();

const manifest = loadSceneManifest();
const archiveEntries = Object.entries(manifest).filter(([k]) =>
  k.startsWith("public/selvi/"),
);
const liveOverrides = loadLiveSceneOverrides();
const liveEntries = Object.entries(liveOverrides).filter(([k]) =>
  k.startsWith("public/selvi/"),
);

mkdirSync(archiveTargetDir, { recursive: true });
mkdirSync(liveTargetDir, { recursive: true });

let downloaded = 0;
let reused = 0;
let missing = 0;

async function ensureEntry(file, expected, { live, targetDir }) {
  const localSources = live
    ? [
        path.resolve("public/selvi", file),
        assetsDir
          ? resolveInsideDir(path.join(assetsDir, DEFAULT_LIVE_CACHE_NAME), file)
          : null,
        assetsDir ? resolveInsideDir(assetsDir, file) : null,
        resolveInsideDir(getLiveSceneCacheDir(), file),
        resolveInsideDir(targetDir, file),
      ].filter(Boolean)
    : [
        path.resolve("public/selvi-8ee10db5", file),
        path.resolve("public/selvi", file),
        assetsDir ? resolveInsideDir(assetsDir, file) : null,
        resolveInsideDir(getSceneCacheDir(), file),
        resolveInsideDir(targetDir, file),
      ].filter(Boolean);

  let verifiedBytes = null;
  for (const source of localSources) {
    if (!existsSync(source)) continue;
    const raw = readFileSync(source);
    if (sha256Hex(raw) === expected) {
      verifiedBytes = raw;
      break;
    }
  }

  if (verifiedBytes) {
    reused++;
    if (outDir) {
      const dest = resolveInsideDir(targetDir, file);
      if (
        dest &&
        (!existsSync(dest) || sha256Hex(readFileSync(dest)) !== expected)
      ) {
        writeFileSync(dest, verifiedBytes);
      }
    }
    return;
  }

  if (verifyOnly) {
    missing++;
    console.error(
      `Missing or mismatched verified ${live ? "live" : "archived"} asset: ${file}`,
    );
    return;
  }

  const bytes = await fetchVerifiedSceneAsset(file, expected, { live });
  if (outDir) {
    const dest = resolveInsideDir(targetDir, file);
    if (dest) writeFileSync(dest, bytes);
  }
  downloaded++;
}

for (const [key, expected] of archiveEntries) {
  await ensureEntry(key.slice("public/selvi/".length), expected, {
    live: false,
    targetDir: archiveTargetDir,
  });
}

for (const [key, expected] of liveEntries) {
  await ensureEntry(key.slice("public/selvi/".length), expected, {
    live: true,
    targetDir: liveTargetDir,
  });
}

if (verifyOnly && missing > 0) {
  process.exit(1);
}

console.log(
  `Verified ${archiveEntries.length} archived + ${liveEntries.length} live selvi assets (${reused} local/cached, ${downloaded} fetched)`,
);
