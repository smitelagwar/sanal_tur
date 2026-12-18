import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  fetchVerifiedSceneAsset,
  getSceneAssetsDir,
  getSceneCacheDir,
  loadSceneManifest,
  resolveInsideDir,
  sha256Hex,
} from "../src/lib/aistudio-compat/scene-cache.mjs";

const args = process.argv.slice(2);
const verifyOnly = args.includes("--verify-only");
const outIdx = args.indexOf("--out");
const outDir =
  outIdx >= 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : null;

const targetDir = outDir ?? getSceneCacheDir();
const assetsDir = getSceneAssetsDir();
const manifest = loadSceneManifest();
const entries = Object.entries(manifest).filter(([k]) =>
  k.startsWith("public/selvi/"),
);

mkdirSync(targetDir, { recursive: true });

let downloaded = 0;
let reused = 0;
let missing = 0;

for (const [key, expected] of entries) {
  const file = key.slice("public/selvi/".length);
  const localSources = [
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
      if (dest && (!existsSync(dest) || sha256Hex(readFileSync(dest)) !== expected)) {
        writeFileSync(dest, verifiedBytes);
      }
    }
    continue;
  }

  if (verifyOnly) {
    missing++;
    console.error(`Missing or mismatched verified asset: ${file}`);
    continue;
  }

  const bytes = await fetchVerifiedSceneAsset(file, expected);
  if (outDir) {
    const dest = resolveInsideDir(targetDir, file);
    if (dest) writeFileSync(dest, bytes);
  }
  downloaded++;
}

if (verifyOnly && missing > 0) {
  process.exit(1);
}

console.log(
  `Verified ${entries.length} selvi assets (${reused} local/cached, ${downloaded} fetched) -> ${targetDir}`,
);
