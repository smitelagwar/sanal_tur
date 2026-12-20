import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const PINNED_UPSTREAM_COMMIT =
  "c308961b9d062b8c9453272ed9ab9508417145cc";
export const DEFAULT_UPSTREAM_RAW_BASE = `https://raw.githubusercontent.com/smitelagwar/muhendislik-site/${PINNED_UPSTREAM_COMMIT}/public/selvi/`;
export const DEFAULT_CACHE_NAME = "selvi-cache-c308961b";

export const LIVE_UPSTREAM_COMMIT =
  "a99c10d854cc1d0bde69aa0683f6e513b9883a0a";
export const DEFAULT_LIVE_UPSTREAM_RAW_BASE = `https://raw.githubusercontent.com/smitelagwar/muhendislik-site/${LIVE_UPSTREAM_COMMIT}/public/selvi/`;
export const DEFAULT_LIVE_CACHE_NAME = "selvi-cache-a99c10d8";

let cachedManifest = null;
let cachedLiveOverrides = null;
const inFlight = new Map();

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function isSafeSceneFilename(file) {
  return Boolean(
    file &&
      !file.includes("/") &&
      !file.includes("\\") &&
      !file.includes("..") &&
      /^[A-Za-z0-9._-]+$/.test(file),
  );
}

export function resolveInsideDir(dir, file) {
  const base = path.resolve(dir);
  const target = path.resolve(base, file);
  if (!target.startsWith(base + path.sep)) return null;
  return target;
}

/** @param {Record<string, string | undefined>} [env] */
export function getSceneCacheDir(env = process.env) {
  const custom = env.SELVI_CACHE_DIR?.trim();
  if (custom) return path.resolve(custom);
  return path.join(os.tmpdir(), DEFAULT_CACHE_NAME);
}

/** @param {Record<string, string | undefined>} [env] */
export function getLiveSceneCacheDir(env = process.env) {
  const custom = env.SELVI_CACHE_DIR?.trim();
  if (custom) return path.join(path.resolve(custom), DEFAULT_LIVE_CACHE_NAME);
  return path.join(os.tmpdir(), DEFAULT_LIVE_CACHE_NAME);
}

/** @param {Record<string, string | undefined>} [env] */
export function getSceneAssetsDir(env = process.env) {
  const custom = env.SELVI_ASSETS_DIR?.trim();
  return custom ? path.resolve(custom) : null;
}

/** @param {Record<string, string | undefined>} [env] */
export function getUpstreamBaseUrl(env = process.env) {
  const custom = env.SELVI_ASSETS_BASE_URL?.trim();
  if (!custom) return DEFAULT_UPSTREAM_RAW_BASE;
  return custom.endsWith("/") ? custom : custom + "/";
}

/** @param {Record<string, string | undefined>} [env] */
export function getLiveUpstreamBaseUrl(env = process.env) {
  const custom =
    env.SELVI_LIVE_ASSETS_BASE_URL?.trim() ||
    env.SELVI_ASSETS_BASE_URL?.trim();
  if (!custom) return DEFAULT_LIVE_UPSTREAM_RAW_BASE;
  return custom.endsWith("/") ? custom : custom + "/";
}

export function loadSceneManifest(root = process.cwd()) {
  if (cachedManifest && root === process.cwd()) return cachedManifest;
  const manifestPath = path.resolve(
    root,
    "src/lib/canli-tur/selvi-8ee10db5.json",
  );
  const data = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (root === process.cwd()) cachedManifest = data;
  return data;
}

export function loadLiveSceneOverrides(root = process.cwd()) {
  if (cachedLiveOverrides && root === process.cwd()) return cachedLiveOverrides;
  const overridesPath = path.resolve(
    root,
    "src/lib/aistudio-compat/selvi-live-a99c10d8.json",
  );
  const data = existsSync(overridesPath)
    ? JSON.parse(readFileSync(overridesPath, "utf8"))
    : {};
  if (root === process.cwd()) cachedLiveOverrides = data;
  return data;
}

export function getExpectedSceneSha(file, root = process.cwd()) {
  const manifest = loadSceneManifest(root);
  const key = "public/selvi/" + file;
  return Object.hasOwn(manifest, key) ? manifest[key] : null;
}

export function getExpectedLiveSceneSha(file, root = process.cwd()) {
  const overrides = loadLiveSceneOverrides(root);
  const key = "public/selvi/" + file;
  if (Object.hasOwn(overrides, key)) {
    return { sha: overrides[key], isLiveOverride: true };
  }
  const base = getExpectedSceneSha(file, root);
  return { sha: base, isLiveOverride: false };
}

/**
 * Synchronously resolves an already-present scene asset on disk across
 * public/, optional SELVI_ASSETS_DIR offline bundle, and OS temp caches.
 * For versioned folders, verifies SHA-256 so mismatched files are skipped.
 */
export function resolveSceneAssetSync(
  folder,
  file,
  options = {},
) {
  if (!isSafeSceneFilename(file)) return null;
  const root = options.root ?? process.cwd();
  const env = options.env ?? process.env;
  const assetsDir = getSceneAssetsDir(env);
  const archiveCacheDir = getSceneCacheDir(env);
  const liveCacheDir = getLiveSceneCacheDir(env);

  if (folder === "selvi-8ee10db5") {
    const expectedSha = getExpectedSceneSha(file, root);
    if (!expectedSha) return null;
    const candidates = [
      resolveInsideDir(path.resolve(root, "public", "selvi-8ee10db5"), file),
      assetsDir ? resolveInsideDir(assetsDir, file) : null,
      resolveInsideDir(archiveCacheDir, file),
      resolveInsideDir(path.resolve(root, "public", "selvi"), file),
    ].filter(Boolean);

    for (const candidate of candidates) {
      if (!existsSync(candidate)) continue;
      if (sha256Hex(readFileSync(candidate)) === expectedSha) return candidate;
    }
    return null;
  }

  const { sha: expectedLiveSha, isLiveOverride } = getExpectedLiveSceneSha(
    file,
    root,
  );
  const primary = resolveInsideDir(path.resolve(root, "public", "selvi"), file);
  if (primary && existsSync(primary)) return primary;

  const candidates = [
    assetsDir && isLiveOverride
      ? resolveInsideDir(path.join(assetsDir, DEFAULT_LIVE_CACHE_NAME), file)
      : null,
    assetsDir ? resolveInsideDir(assetsDir, file) : null,
    isLiveOverride ? resolveInsideDir(liveCacheDir, file) : null,
    resolveInsideDir(archiveCacheDir, file),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    if (!expectedLiveSha) return candidate;
    if (sha256Hex(readFileSync(candidate)) === expectedLiveSha) return candidate;
  }
  return null;
}

export async function fetchVerifiedSceneAsset(
  file,
  expectedSha,
  options = {},
) {
  const env = options.env ?? process.env;
  const cacheDir =
    options.cacheDir ??
    (options.live ? getLiveSceneCacheDir(env) : getSceneCacheDir(env));
  const baseUrl =
    options.baseUrl ??
    (options.live ? getLiveUpstreamBaseUrl(env) : getUpstreamBaseUrl(env));
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const inflightKey = `${baseUrl}|${cacheDir}|${file}|${expectedSha}`;
  const existing = inFlight.get(inflightKey);
  if (existing) return existing;

  const work = (async () => {
    const res = await fetchImpl(baseUrl + encodeURIComponent(file), {
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(
        `Upstream scene asset fetch failed (${res.status}): ${file}`,
      );
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    const actualSha = sha256Hex(bytes);
    if (actualSha !== expectedSha) {
      throw new Error(`SHA-256 mismatch for ${file}`);
    }
    try {
      mkdirSync(cacheDir, { recursive: true });
      const cacheTarget = resolveInsideDir(cacheDir, file);
      if (cacheTarget) writeFileSync(cacheTarget, bytes);
    } catch {
      // Cache persistence is best-effort; verified bytes are still returned.
    }
    return bytes;
  })().finally(() => {
    inFlight.delete(inflightKey);
  });

  inFlight.set(inflightKey, work);
  return work;
}

/**
 * Resolves a scene asset as verified bytes.
 *
 * - /selvi-8ee10db5/* (archived Canlı Tur model, commit c308961b):
 *   Strictly verified against src/lib/canli-tur/selvi-8ee10db5.json. Never
 *   polluted when /selvi/* advances to a newer model version.
 *
 * - /selvi/* (live normal tour, commit a99c10d8 with exposed beams & retained
 *   wet-room clip-in ceilings):
 *   Serves local public/selvi/<file> if present; otherwise resolves verified
 *   bytes from offline bundle / live cache / upstream commit a99c10d8.
 */
export async function resolveSceneAssetBytes(
  folder,
  file,
  options = {},
) {
  if (!isSafeSceneFilename(file)) return { ok: false, status: 404 };
  const root = options.root ?? process.cwd();
  const env = options.env ?? process.env;
  const assetsDir = getSceneAssetsDir(env);
  const archiveCacheDir = getSceneCacheDir(env);
  const liveCacheDir = getLiveSceneCacheDir(env);

  if (folder === "selvi-8ee10db5") {
    const expectedSha = getExpectedSceneSha(file, root);
    if (!expectedSha) return { ok: false, status: 404 };

    let sawLocalMismatch = false;
    const candidates = [
      resolveInsideDir(path.resolve(root, "public", "selvi-8ee10db5"), file),
      assetsDir ? resolveInsideDir(assetsDir, file) : null,
      resolveInsideDir(archiveCacheDir, file),
      resolveInsideDir(path.resolve(root, "public", "selvi"), file),
    ].filter(Boolean);

    for (const candidate of candidates) {
      if (!existsSync(candidate)) continue;
      const raw = readFileSync(candidate);
      if (sha256Hex(raw) === expectedSha) {
        return {
          ok: true,
          status: 200,
          bytes: raw,
          immutable: true,
          sha: expectedSha,
        };
      }
      sawLocalMismatch = true;
    }

    try {
      const bytes = await fetchVerifiedSceneAsset(file, expectedSha, {
        ...options,
        live: false,
      });
      return {
        ok: true,
        status: 200,
        bytes,
        immutable: true,
        sha: expectedSha,
      };
    } catch {
      return {
        ok: false,
        status: sawLocalMismatch ? 409 : 503,
      };
    }
  }

  // Live /selvi/* folder
  const { sha: expectedLiveSha, isLiveOverride } = getExpectedLiveSceneSha(
    file,
    root,
  );

  // Non-manifest files in /selvi/* (e.g. MODELS.txt, LICENSE-2.0.txt)
  if (!expectedLiveSha) {
    const localOnly = resolveInsideDir(
      path.resolve(root, "public", "selvi"),
      file,
    );
    if (!localOnly || !existsSync(localOnly)) return { ok: false, status: 404 };
    const bytes = readFileSync(localOnly);
    return {
      ok: true,
      status: 200,
      bytes,
      immutable: false,
      sha: sha256Hex(bytes),
    };
  }

  const primary = resolveInsideDir(path.resolve(root, "public", "selvi"), file);
  if (primary && existsSync(primary)) {
    const bytes = readFileSync(primary);
    return {
      ok: true,
      status: 200,
      bytes,
      immutable: false,
      sha: sha256Hex(bytes),
    };
  }

  let sawLocalMismatch = false;
  const fallbacks = [
    assetsDir && isLiveOverride
      ? resolveInsideDir(path.join(assetsDir, DEFAULT_LIVE_CACHE_NAME), file)
      : null,
    assetsDir ? resolveInsideDir(assetsDir, file) : null,
    isLiveOverride ? resolveInsideDir(liveCacheDir, file) : null,
    resolveInsideDir(archiveCacheDir, file),
  ].filter(Boolean);

  for (const candidate of fallbacks) {
    if (!existsSync(candidate)) continue;
    const raw = readFileSync(candidate);
    if (sha256Hex(raw) === expectedLiveSha) {
      return {
        ok: true,
        status: 200,
        bytes: raw,
        immutable: false,
        sha: expectedLiveSha,
      };
    }
    sawLocalMismatch = true;
  }

  try {
    const bytes = await fetchVerifiedSceneAsset(file, expectedLiveSha, {
      ...options,
      live: isLiveOverride,
    });
    return {
      ok: true,
      status: 200,
      bytes,
      immutable: false,
      sha: expectedLiveSha,
    };
  } catch {
    return {
      ok: false,
      status: sawLocalMismatch ? 409 : 503,
    };
  }
}
