import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import manifest from "@/lib/canli-tur/selvi-8ee10db5.json";

export const PINNED_UPSTREAM_COMMIT =
  "c308961b9d062b8c9453272ed9ab9508417145cc";
export const UPSTREAM_RAW_BASE = `https://raw.githubusercontent.com/smitelagwar/muhendislik-site/${PINNED_UPSTREAM_COMMIT}/public/selvi/`;
export const RUNTIME_CACHE_DIR = "/tmp/selvi-cache-c308961b";

const MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".bin": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
};

const inFlight = new Map<string, Promise<Buffer>>();

function sha256Hex(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function isSafeFilename(file: string): boolean {
  return Boolean(
    file &&
      !file.includes("/") &&
      !file.includes("\\") &&
      !file.includes("..") &&
      /^[A-Za-z0-9._-]+$/.test(file),
  );
}

function resolveInside(dir: string, file: string): string | null {
  const base = path.resolve(dir);
  const target = path.resolve(base, file);
  if (!target.startsWith(base + path.sep)) return null;
  return target;
}

async function fetchPinnedFromGitHub(
  file: string,
  expectedSha: string,
): Promise<Buffer> {
  const existing = inFlight.get(file);
  if (existing) return existing;

  const work = (async () => {
    const res = await fetch(UPSTREAM_RAW_BASE + encodeURIComponent(file), {
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Upstream scene asset fetch failed (${res.status}): ${file}`);
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    const actualSha = sha256Hex(bytes);
    if (actualSha !== expectedSha) {
      throw new Error(`SHA-256 mismatch for ${file}`);
    }
    try {
      mkdirSync(RUNTIME_CACHE_DIR, { recursive: true });
      const cacheTarget = resolveInside(RUNTIME_CACHE_DIR, file);
      if (cacheTarget) writeFileSync(cacheTarget, bytes);
    } catch {
      // Cache persistence is best-effort; verified bytes are still returned.
    }
    return bytes;
  })().finally(() => {
    inFlight.delete(file);
  });

  inFlight.set(file, work);
  return work;
}

/**
 * Serves a Mustafa Selvi scene asset for either /selvi/* or /selvi-8ee10db5/*.
 *
 * Resolution order:
 * 1. Local disk in public/<folder>/<file> (used natively after re-integration)
 * 2. Local disk in public/selvi/<file> (single-copy fallback)
 * 3. Out-of-workspace verified cache in /tmp/selvi-cache-c308961b/<file>
 * 4. Pinned GitHub commit raw fetch + strict SHA-256 verification against
 *    src/lib/canli-tur/selvi-8ee10db5.json
 *
 * For versioned /selvi-8ee10db5/* requests, SHA-256 is ALWAYS verified against
 * the manifest so future model updates in public/selvi/ can never silently
 * serve mismatched geometry or textures to archived sessions.
 */
export async function serveSceneAsset(
  folder: "selvi" | "selvi-8ee10db5",
  segments: string[] | undefined,
): Promise<Response> {
  if (!segments || segments.length !== 1) {
    return new Response("Not Found", { status: 404 });
  }
  const file = segments[0];
  if (!isSafeFilename(file)) {
    return new Response("Not Found", { status: 404 });
  }

  const root = process.cwd();
  const manifestKey = "public/selvi/" + file;
  const inManifest = Object.hasOwn(manifest, manifestKey);
  const expectedSha = inManifest
    ? manifest[manifestKey as keyof typeof manifest]
    : null;

  // Versioned requests only allow manifest-pinned files.
  if (folder === "selvi-8ee10db5" && !expectedSha) {
    return new Response("Not Found", { status: 404 });
  }

  // Non-manifest files in /selvi/* (e.g. MODELS.txt, LICENSE-2.0.txt) are only
  // served if physically present inside public/selvi/.
  if (!expectedSha) {
    const localOnly = resolveInside(path.resolve(root, "public", "selvi"), file);
    if (!localOnly || !existsSync(localOnly)) {
      return new Response("Not Found", { status: 404 });
    }
    const bytes = readFileSync(localOnly);
    const ext = path.extname(file).toLowerCase();
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": MIME[ext] ?? "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // 1 & 2. Check workspace public folders first.
  const candidates: string[] = [];
  if (folder === "selvi-8ee10db5") {
    const p = resolveInside(path.resolve(root, "public", "selvi-8ee10db5"), file);
    if (p) candidates.push(p);
  }
  const primary = resolveInside(path.resolve(root, "public", "selvi"), file);
  if (primary) candidates.push(primary);

  // 3. Check out-of-workspace runtime cache.
  const cached = resolveInside(RUNTIME_CACHE_DIR, file);
  if (cached) candidates.push(cached);

  let bytes: Buffer | null = null;
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const raw = readFileSync(candidate);
    if (sha256Hex(raw) === expectedSha) {
      bytes = raw;
      break;
    }
    // If local public/selvi was updated to a different version and the request
    // is for a pinned archive (/selvi-8ee10db5/*), fail closed unless a verified
    // versioned copy exists.
    if (folder === "selvi-8ee10db5" && candidate === primary) {
      return new Response("Scene version mismatch", {
        status: 409,
        headers: { "Cache-Control": "no-store" },
      });
    }
    // For /selvi/* (live latest tour), if local file was intentionally modified
    // during development, serve the local file as-is.
    if (folder === "selvi" && candidate === primary) {
      bytes = raw;
      break;
    }
  }

  // 4. Fetch verified bytes from pinned GitHub commit on cache miss.
  if (!bytes) {
    try {
      bytes = await fetchPinnedFromGitHub(file, expectedSha);
    } catch {
      return new Response("Scene asset unavailable", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
  }

  const ext = path.extname(file).toLowerCase();
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
