import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const COMMIT = "c308961b9d062b8c9453272ed9ab9508417145cc";
const UPSTREAM = `https://raw.githubusercontent.com/smitelagwar/muhendislik-site/${COMMIT}/public/selvi/`;
const CACHE_DIR = "/tmp/selvi-cache-c308961b";
const manifest = JSON.parse(
  readFileSync(path.resolve("src/lib/canli-tur/selvi-8ee10db5.json"), "utf8"),
);

mkdirSync(CACHE_DIR, { recursive: true });

const entries = Object.entries(manifest).filter(([k]) =>
  k.startsWith("public/selvi/"),
);

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

let downloaded = 0;
let reused = 0;

for (const [key, expected] of entries) {
  const file = key.slice("public/selvi/".length);
  const local = path.resolve("public/selvi", file);
  const cached = path.resolve(CACHE_DIR, file);

  if (existsSync(local) && sha256(readFileSync(local)) === expected) {
    reused++;
    continue;
  }
  if (existsSync(cached) && sha256(readFileSync(cached)) === expected) {
    reused++;
    continue;
  }

  const res = await fetch(UPSTREAM + encodeURIComponent(file));
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${file}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${file}: ${actual} !== ${expected}`);
  }
  writeFileSync(cached, buf);
  downloaded++;
}

console.log(
  `Verified ${entries.length} selvi assets (${reused} cached/local, ${downloaded} fetched) in ${CACHE_DIR}`,
);
