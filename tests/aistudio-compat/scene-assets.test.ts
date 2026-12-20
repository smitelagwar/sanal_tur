import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  getSceneCacheDir,
  resolveSceneAssetBytes,
  sha256Hex,
} from "../../src/lib/aistudio-compat/scene-cache.mjs";

const realRoomsPath = path.resolve("public/selvi/rooms.json");
const realRoomsBytes = readFileSync(realRoomsPath);
const realRoomsSha = sha256Hex(realRoomsBytes);

function makeTempProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "selvi-asset-test-"));
  mkdirSync(path.join(dir, "public/selvi"), { recursive: true });
  mkdirSync(path.join(dir, "public/selvi-8ee10db5"), { recursive: true });
  mkdirSync(path.join(dir, "src/lib/canli-tur"), { recursive: true });
  writeFileSync(
    path.join(dir, "src/lib/canli-tur/selvi-8ee10db5.json"),
    JSON.stringify({ "public/selvi/rooms.json": realRoomsSha }),
  );
  return dir;
}

test("selvi-8ee10db5 loads verified cache/offline bytes even when public/selvi/ updated to a new version", async () => {
  const root = makeTempProject();
  const cacheDir = path.join(root, "cache");
  mkdirSync(cacheDir, { recursive: true });
  try {
    // Simulate a future v2 model in public/selvi/ (different bytes & hash)
    writeFileSync(path.join(root, "public/selvi/rooms.json"), Buffer.from('{"v":2}'));
    // Put the verified v1 bytes in the OS cache
    writeFileSync(path.join(cacheDir, "rooms.json"), realRoomsBytes);

    // 1. Versioned archived meeting MUST still get v1 bytes (200), NOT premature 409!
    const archived = await resolveSceneAssetBytes("selvi-8ee10db5", "rooms.json", {
      root,
      env: { SELVI_CACHE_DIR: cacheDir },
      fetchImpl: async () => {
        throw new Error("network should not be called when cache has verified copy");
      },
    });
    assert.equal(archived.ok, true);
    assert.equal(archived.status, 200);
    assert.deepEqual(archived.bytes, realRoomsBytes);

    // 2. Live /selvi/ tour still serves the updated local public/selvi/ file directly
    const live = await resolveSceneAssetBytes("selvi", "rooms.json", {
      root,
      env: { SELVI_CACHE_DIR: cacheDir },
    });
    assert.equal(live.ok, true);
    assert.equal(live.bytes?.toString("utf8"), '{"v":2}');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("selvi-8ee10db5 fails closed with 409 when local file mismatches and no verified source exists", async () => {
  const root = makeTempProject();
  const cacheDir = path.join(root, "empty-cache");
  try {
    writeFileSync(path.join(root, "public/selvi/rooms.json"), Buffer.from('{"v":2}'));
    const res = await resolveSceneAssetBytes("selvi-8ee10db5", "rooms.json", {
      root,
      env: { SELVI_CACHE_DIR: cacheDir },
      fetchImpl: async () => new Response("offline", { status: 503 }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SELVI_ASSETS_DIR supports completely offline verified asset bundle and rejects unsafe filenames", async () => {
  const root = makeTempProject();
  const offlineDir = path.join(root, "offline-bundle");
  const cacheDir = path.join(root, "empty-cache");
  mkdirSync(offlineDir, { recursive: true });
  try {
    writeFileSync(path.join(offlineDir, "rooms.json"), realRoomsBytes);
    const res = await resolveSceneAssetBytes("selvi-8ee10db5", "rooms.json", {
      root,
      env: { SELVI_ASSETS_DIR: offlineDir, SELVI_CACHE_DIR: cacheDir },
      fetchImpl: async () => {
        throw new Error("should stay offline");
      },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(res.bytes, realRoomsBytes);

    const traversal = await resolveSceneAssetBytes("selvi-8ee10db5", "../package.json", { root });
    assert.equal(traversal.status, 404);

    const unknown = await resolveSceneAssetBytes("selvi-8ee10db5", "MODELS.txt", { root });
    assert.equal(unknown.status, 404);

    assert.equal(getSceneCacheDir({ SELVI_CACHE_DIR: cacheDir }), path.resolve(cacheDir));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("live /selvi/ override and archived /selvi-8ee10db5/ coexist in isolated caches", async () => {
  const root = makeTempProject();
  const cacheDir = path.join(root, "shared-cache");
  const liveBytes = Buffer.from('{"v":"a99c10d8-beams"}');
  const liveSha = sha256Hex(liveBytes);
  mkdirSync(path.join(root, "src/lib/aistudio-compat"), { recursive: true });
  writeFileSync(
    path.join(root, "src/lib/aistudio-compat/selvi-live-a99c10d8.json"),
    JSON.stringify({ "public/selvi/rooms.json": liveSha }),
  );
  try {
    const fetchedUrls: string[] = [];
    const fakeFetch = async (url: string) => {
      fetchedUrls.push(url);
      if (url.includes("a99c10d8")) return new Response(liveBytes, { status: 200 });
      return new Response(realRoomsBytes, { status: 200 });
    };

    const liveRes = await resolveSceneAssetBytes("selvi", "rooms.json", {
      root,
      env: { SELVI_CACHE_DIR: cacheDir },
      fetchImpl: fakeFetch,
    });
    assert.equal(liveRes.ok, true);
    assert.deepEqual(liveRes.bytes, liveBytes);
    assert.equal(liveRes.immutable, false);

    const archivedRes = await resolveSceneAssetBytes("selvi-8ee10db5", "rooms.json", {
      root,
      env: { SELVI_CACHE_DIR: cacheDir },
      fetchImpl: fakeFetch,
    });
    assert.equal(archivedRes.ok, true);
    assert.deepEqual(archivedRes.bytes, realRoomsBytes);
    assert.equal(archivedRes.immutable, true);
    assert.equal(fetchedUrls.length, 2);

    // Second read should hit isolated caches with zero network fetches
    const liveCached = await resolveSceneAssetBytes("selvi", "rooms.json", {
      root,
      env: { SELVI_CACHE_DIR: cacheDir },
      fetchImpl: async () => {
        throw new Error("expected live cache hit");
      },
    });
    assert.deepEqual(liveCached.bytes, liveBytes);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
