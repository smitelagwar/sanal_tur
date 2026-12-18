import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const PINNED_UPSTREAM_COMMIT =
  "c308961b9d062b8c9453272ed9ab9508417145cc";
export const DEFAULT_UPSTREAM_RAW_BASE = `https://raw.githubusercontent.com/smitelagwar/muhendislik-site/${PINNED_UPSTREAM_COMMIT}/public/selvi/`;
export const DEFAULT_CACHE_NAME = "selvi-cache-c308961b";

let cachedManifest = null;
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

export function getExpectedSceneSha(file, root = process.cwd()) {
  const manifest = loadSceneManifest(root);
  const key = "public/selvi/" + file;
  return Object.hasOwn(manifest, key) ? manifest[key] : null;
}

/**
 * Synchronously resolves an already-present scene asset on disk across
 * public/, optional SELVI_ASSETS_DIR offline bundle, and OS temp cache.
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
  const expectedSha = getExpectedSceneSha(file, root);
  const assetsDir = getSceneAssetsDir(env);
  const cacheDir = getSceneCacheDir(env);

  const candidates = [];
  if (folder === "selvi-8ee10db5") {
    const versioned = resolveInsideDir(
      path.resolve(root, "public", "selvi-8ee10db5"),
      file,
    );
    if (versioned) candidates.push({ path: versioned, requireHash: true });
    if (assetsDir) {
      const offline = resolveInsideDir(assetsDir, file);
      if (offline) candidates.push({ path: offline, requireHash: true });
    }
    const cached = resolveInsideDir(cacheDir, file);
    if (cached) candidates.push({ path: cached, requireHash: true });
    const primary = resolveInsideDir(path.resolve(root, "public", "selvi"), file);
    if (primary) candidates.push({ path: primary, requireHash: true });
  } else {
    const primary = resolveInsideDir(path.resolve(root, "public", "selvi"), file);
    if (primary) candidates.push({ path: primary, requireHash: false });
    if (assetsDir) {
      const offline = resolveInsideDir(assetsDir, file);
      if (offline) candidates.push({ path: offline, requireHash: Boolean(expectedSha) });
    }
    const cached = resolveInsideDir(cacheDir, file);
    if (cached) candidates.push({ path: cached, requireHash: Boolean(expectedSha) });
  }

  for (const candidate of candidates) {
    if (!existsSync(candidate.path)) continue;
    if (!candidate.requireHash || !expectedSha) return candidate.path;
    const raw = readFileSync(candidate.path);
    if (sha256Hex(raw) === expectedSha) return candidate.path;
  }
  return null;
}

export async function fetchVerifiedSceneAsset(
  file,
  expectedSha,
  options = {},
) {
  const env = options.env ?? process.env;
  const cacheDir = getSceneCacheDir(env);
  const baseUrl = getUpstreamBaseUrl(env);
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
 * For versioned /selvi-8ee10db5/* requests:
 *   1. public/selvi-8ee10db5/<file> (must match SHA-256)
 *   2. SELVI_ASSETS_DIR/<file> (must match SHA-256)
 *   3. <cacheDir>/<file> (must match SHA-256)
 *   4. public/selvi/<file> (ONLY if SHA-256 matches; mismatch is skipped so
 *      newer models in public/selvi/ never break archived sessions!)
 *   5. Verified fetch from SELVI_ASSETS_BASE_URL / pinned commit c308961b
 *   6. Only if ALL sources fail: returns { status: 409 } if a mismatched local
 *      file existed, or { status: 503 } if no verified source was reachable.
 */
export async function resolveSceneAssetBytes(
  folder,
  file,
  options = {},
) {
  if (!isSafeSceneFilename(file)) return { ok: false, status: 404 };
  const root = options.root ?? process.cwd();
  const env = options.env ?? process.env;
  const expectedSha = getExpectedSceneSha(file, root);

  if (folder === "selvi-8ee10db5" && !expectedSha) {
    return { ok: false, status: 404 };
  }

  // Non-manifest files in /selvi/* (e.g. MODELS.txt, LICENSE-2.0.txt)
  if (!expectedSha) {
    const localOnly = resolveInsideDir(path.resolve(root, "public", "selvi"), file);
    if (!localOnly || !existsSync(localOnly)) return { ok: false, status: 404 };
    return { ok: true, status: 200, bytes: readFileSync(localOnly), immutable: false };
  }

  const assetsDir = getSceneAssetsDir(env);
  const cacheDir = getSceneCacheDir(env);
  let sawLocalMismatch = false;

  if (folder === "selvi") {
    // Live latest tour serves local public/selvi/<file> directly if present
    // (supports intentional local model development while keeping verified
    // fallback for binary assets stored out-of-workspace).
    const primary = resolveInsideDir(path.resolve(root, "public", "selvi"), file);
    if (primary && existsSync(primary)) {
      return { ok: true, status: 200, bytes: readFileSync(primary), immutable: true };
    }
    const fallbacks = [
      assetsDir ? resolveInsideDir(assetsDir, file) : null,
      resolveInsideDir(cacheDir, file),
    ].filter(Boolean);
    for (const candidate of fallbacks) {
      if (!existsSync(candidate)) continue;
      const raw = readFileSync(candidate);
      if (sha256Hex(raw) === expectedSha) {
        return { ok: true, status: 200, bytes: raw, immutable: true };
      }
      sawLocalMismatch = true;
    }
  } else {
    // Versioned /selvi-8ee10db5/* checks ALL verified local/cache sources
    // before falling back to pinned upstream fetch. Never returns 409 early
    // just because public/selvi/ moved to a newer version!
    const candidates = [
      resolveInsideDir(path.resolve(root, "public", "selvi-8ee10db5"), file),
      assetsDir ? resolveInsideDir(assetsDir, file) : null,
      resolveInsideDir(cacheDir, file),
      resolveInsideDir(path.resolve(root, "public", "selvi"), file),
    ].filter(Boolean);

    for (const candidate of candidates) {
      if (!existsSync(candidate)) continue;
      const raw = readFileSync(candidate);
      if (sha256Hex(raw) === expectedSha) {
        return { ok: true, status: 200, bytes: raw, immutable: true };
      }
      sawLocalMismatch = true;
    }
  }

  try {
    const bytes = await fetchVerifiedSceneAsset(file, expectedSha, options);
    return { ok: true, status: 200, bytes, immutable: true };
  } catch {
    return {
      ok: false,
      status: sawLocalMismatch ? 409 : 503,
    };
  }
}
