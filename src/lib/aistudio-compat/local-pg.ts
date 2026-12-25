import { PGlite } from "@electric-sql/pglite";
import { neonConfig } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const LOCAL_DB_URL = "postgresql://user:local@ep-test.invalid/local";
const LOCAL_FETCH_HOSTS = new Set(["api.invalid", "ep-test.invalid"]);

type LocalPgState = {
  ready: Promise<PGlite> | null;
  profileKey: string;
  rateSalt: string;
  fetchInstalled: boolean;
  localFetch?: typeof fetch;
};

declare global {
  var __aistudioLocalPg: LocalPgState | undefined;
}

function hasExternalDatabaseEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.VERCEL) return true;
  const candidates = [
    env.DATABASE_URL,
    env.POSTGRES_URL,
    env.POSTGRES_PRISMA_URL,
    env.POSTGRES_URL_NON_POOLING,
    env.NEON_DATABASE_URL,
    env.STORAGE_POSTGRES_URL,
    env.VERCEL_POSTGRES_URL,
  ];
  for (const value of candidates) {
    if (value && !value.includes("@ep-test.invalid/")) return true;
  }
  if (env.PGHOST && env.PGUSER && env.PGPASSWORD && env.PGDATABASE) {
    return true;
  }
  return false;
}

function resolveMigrationPath(rel: string): string {
  const candidates = [
    path.resolve(process.cwd(), rel),
    path.resolve(process.cwd(), ".next", "standalone", rel),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Missing SQL migration file for local PGlite runtime: ${rel}`);
}

async function bootPGlite(): Promise<PGlite> {
  const db = new PGlite();
  const readSql = (rel: string) =>
    readFileSync(resolveMigrationPath(rel), "utf8");

  await db.exec(readSql("db/migrations/010_belge_hesap.sql"));
  await db.exec(readSql("db/migrations/012_selvi_layout.sql"));
  await db.exec(readSql("db/migrations/013_canli_tur.sql"));
  await db.exec(readSql("db/migrations/014_selvi_layout_versions.sql"));
  await db.exec(readSql("db/migrations/015_sanal_tur_paylasim.sql"));
  await db.exec(readSql("db/migrations/016_tour_pack_layouts.sql"));
  return db;
}

function getReadyDb(state: LocalPgState): Promise<PGlite> {
  if (!state.ready) {
    state.ready = bootPGlite();
  }
  return state.ready;
}

function formatPgValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return value.toISOString().replace("T", " ").replace("Z", "+00");
  }
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "t" : "f";
  return String(value);
}

function installNeonLocalFetch(state: LocalPgState): void {
  if (state.localFetch) {
    neonConfig.fetchFunction = state.localFetch;
    if (globalThis.fetch !== state.localFetch) {
      globalThis.fetch = state.localFetch;
    }
    return;
  }
  const nativeFetch = globalThis.fetch.bind(globalThis);

  const localFetch: typeof fetch = async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    let hostname = "";
    try {
      hostname = new URL(rawUrl, "http://localhost").hostname;
    } catch {
      return nativeFetch(input, init);
    }

    if (!LOCAL_FETCH_HOSTS.has(hostname)) {
      return nativeFetch(input, init);
    }

    const bodyText =
      typeof init?.body === "string"
        ? init.body
        : input instanceof Request
          ? await input.text()
          : "";
    const { query, params } = JSON.parse(bodyText) as {
      query: string;
      params?: unknown[];
    };

    try {
      const db = await getReadyDb(state);
      const { fields, rows, affectedRows } = await db.query(query, params, {
        rowMode: "array",
      });
      return Response.json({
        fields,
        rows: rows.map((row) => (row as unknown[]).map(formatPgValue)),
        rowCount: affectedRows ?? rows.length,
      });
    } catch (error) {
      const pgCode =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code ?? "")
          : undefined;
      return Response.json(
        { message: "Query failed", code: pgCode },
        { status: 400 },
      );
    }
  };

  state.localFetch = localFetch;
  state.fetchInstalled = true;
  neonConfig.fetchFunction = localFetch;
  globalThis.fetch = localFetch;
}

export function isLocalPgFallbackActive(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return !hasExternalDatabaseEnv(env);
}

/**
 * Bootstraps an isolated, in-memory PGlite PostgreSQL instance running the
 * exact 010 / 012 / 013 SQL migrations whenever no external DATABASE_URL is
 * configured (standalone AI Studio preview / local development).
 *
 * When DATABASE_URL (or Vercel env) is configured, this function is a no-op so
 * re-integration into the main portal uses production Neon untouched.
 */
export function ensureLocalPgRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.NEXT_PHASE === "phase-production-build") return false;
  if (hasExternalDatabaseEnv(env)) return false;

  let state = globalThis.__aistudioLocalPg;
  if (!state) {
    state = {
      ready: null,
      profileKey: randomBytes(32).toString("base64"),
      rateSalt: randomBytes(32).toString("hex"),
      fetchInstalled: false,
    };
    globalThis.__aistudioLocalPg = state;
  }

  installNeonLocalFetch(state);

  if (!env.DATABASE_URL) env.DATABASE_URL = LOCAL_DB_URL;
  if (!env.BELGE_ACCOUNT_ENABLED) env.BELGE_ACCOUNT_ENABLED = "true";
  if (!env.CANLI_TUR_ENABLED) env.CANLI_TUR_ENABLED = "true";
  if (!env.BELGE_ACCOUNT_PROFILE_KEY) {
    env.BELGE_ACCOUNT_PROFILE_KEY = state.profileKey;
  }
  if (!env.BELGE_ACCOUNT_RATE_SALT) {
    env.BELGE_ACCOUNT_RATE_SALT = state.rateSalt;
  }

  return true;
}
