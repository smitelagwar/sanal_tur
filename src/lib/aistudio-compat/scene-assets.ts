import path from "node:path";
import {
  DEFAULT_UPSTREAM_RAW_BASE,
  PINNED_UPSTREAM_COMMIT,
  getSceneCacheDir,
  resolveSceneAssetBytes,
} from "./scene-cache.mjs";

export { PINNED_UPSTREAM_COMMIT, DEFAULT_UPSTREAM_RAW_BASE as UPSTREAM_RAW_BASE };
export const RUNTIME_CACHE_DIR = getSceneCacheDir();

const MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".bin": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Serves a Mustafa Selvi scene asset for either /selvi/* or /selvi-8ee10db5/*.
 * Delegates resolution and strict SHA-256 verification to scene-cache.mjs so
 * runtime routes, CLI tools, and tests all share one cross-platform source of truth.
 */
export async function serveSceneAsset(
  folder: "selvi" | "selvi-8ee10db5",
  segments: string[] | undefined,
): Promise<Response> {
  if (!segments || segments.length !== 1) {
    return new Response("Not Found", { status: 404 });
  }
  const file = segments[0];
  const resolved = await resolveSceneAssetBytes(folder, file);
  if (!resolved.ok || !resolved.bytes) {
    const message =
      resolved.status === 404
        ? "Not Found"
        : resolved.status === 409
          ? "Scene version mismatch"
          : "Scene asset unavailable";
    return new Response(message, {
      status: resolved.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const ext = path.extname(file).toLowerCase();
  const headers: Record<string, string> = {
    "Content-Type": MIME[ext] ?? "application/octet-stream",
    "Content-Length": String(resolved.bytes.byteLength),
    "Cache-Control":
      folder === "selvi-8ee10db5" && resolved.immutable
        ? "public, max-age=31536000, immutable"
        : "public, max-age=0, must-revalidate",
    "X-Content-Type-Options": "nosniff",
  };
  if (resolved.sha) {
    headers.ETag = `"${resolved.sha}"`;
  }
  return new Response(new Uint8Array(resolved.bytes), {
    status: 200,
    headers,
  });
}
