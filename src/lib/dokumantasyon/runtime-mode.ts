import { ensureLocalPgRuntime } from "@/lib/aistudio-compat/local-pg";

export function getDatabaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (process.env.POSTGRES_URL) return process.env.POSTGRES_URL;
  if (process.env.POSTGRES_PRISMA_URL) return process.env.POSTGRES_PRISMA_URL;
  if (process.env.POSTGRES_URL_NON_POOLING)
    return process.env.POSTGRES_URL_NON_POOLING;
  if (process.env.NEON_DATABASE_URL) return process.env.NEON_DATABASE_URL;
  if (process.env.STORAGE_POSTGRES_URL) return process.env.STORAGE_POSTGRES_URL;
  if (process.env.VERCEL_POSTGRES_URL) return process.env.VERCEL_POSTGRES_URL;

  for (const [key, value] of Object.entries(process.env)) {
    if (!value || typeof value !== "string") continue;
    if (
      key.includes("DATABASE_URL") ||
      key.includes("POSTGRES_URL") ||
      key.includes("NEON_URL") ||
      (key.startsWith("POSTGRES_") && key.endsWith("_URL"))
    ) {
      return value;
    }
  }

  if (
    process.env.PGHOST &&
    process.env.PGUSER &&
    process.env.PGPASSWORD &&
    process.env.PGDATABASE
  ) {
    return `postgres://${process.env.PGUSER}:${process.env.PGPASSWORD}@${process.env.PGHOST}/${process.env.PGDATABASE}?sslmode=require`;
  }

  if (ensureLocalPgRuntime()) {
    return process.env.DATABASE_URL;
  }

  return undefined;
}

export function hasDatabaseUrl(): boolean {
  return Boolean(getDatabaseUrl());
}
