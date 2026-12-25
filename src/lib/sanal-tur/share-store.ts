import "server-only";

import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { getDatabaseUrl } from "@/lib/dokumantasyon/runtime-mode";
import type { ShareLighting, ShareScope } from "./share";

export type TourShareRecord = {
  token: string;
  projectSlug: string;
  scope: ShareScope;
  roomId: number | null;
  lighting: ShareLighting;
  note: string;
  createdBy: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
};

export type TourShareLookupResult =
  | { status: "ok"; record: TourShareRecord }
  | { status: "not_found" }
  | { status: "revoked"; record: TourShareRecord }
  | { status: "expired"; record: TourShareRecord };

const TOKEN_RE = /^[A-Za-z0-9_-]{12,32}$/;

let schemaReadyPromise: Promise<void> | null = null;

export function isValidTourShareToken(raw: string | null | undefined): boolean {
  return typeof raw === "string" && TOKEN_RE.test(raw.trim());
}

export function generateTourShareToken(): string {
  // 12 random bytes -> 16 URL-safe base64url chars (96 bits entropy, super-compact for QR codes)
  return randomBytes(12)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function getSql() {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) return null;
  return neon(databaseUrl);
}

type SqlClient = NonNullable<ReturnType<typeof getSql>>;

async function ensureShareTable(sql: SqlClient): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS sanal_tur_paylasimlar (
          token TEXT PRIMARY KEY,
          project_slug TEXT NOT NULL,
          scope TEXT NOT NULL CHECK (scope IN ('room', 'unit', 'project')),
          room_id INTEGER,
          lighting TEXT NOT NULL DEFAULT 'day' CHECK (lighting IN ('day', 'night')),
          note TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          expires_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ,
          view_count INTEGER NOT NULL DEFAULT 0,
          last_viewed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

function toIso(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  const str = String(val).trim();
  if (!str) return null;
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}

function mapRow(row: Record<string, unknown>): TourShareRecord {
  const scopeRaw = String(row.scope ?? "room");
  const scope: ShareScope =
    scopeRaw === "unit" || scopeRaw === "project" ? scopeRaw : "room";
  const lightingRaw = String(row.lighting ?? "day");
  const lighting: ShareLighting = lightingRaw === "night" ? "night" : "day";
  const roomNum =
    row.room_id === null || row.room_id === undefined
      ? null
      : Number(row.room_id);

  return {
    token: String(row.token),
    projectSlug: String(row.project_slug),
    scope,
    roomId: roomNum !== null && Number.isInteger(roomNum) ? roomNum : null,
    lighting,
    note: typeof row.note === "string" ? row.note : "",
    createdBy: typeof row.created_by === "string" ? row.created_by : null,
    expiresAt: toIso(row.expires_at),
    revokedAt: toIso(row.revoked_at),
    viewCount: Number(row.view_count ?? 0) || 0,
    lastViewedAt: toIso(row.last_viewed_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

export async function createOrReuseTourShare(input: {
  projectSlug: string;
  scope: ShareScope;
  roomId: number | null;
  lighting: ShareLighting;
  note?: string;
  expiresInDays?: number | null;
  createdBy?: string | null;
  forceNew?: boolean;
}): Promise<TourShareRecord | null> {
  const sql = getSql();
  if (!sql) return null;
  await ensureShareTable(sql);

  const cleanNote = (input.note ?? "").trim().slice(0, 160);
  const expiresDays =
    typeof input.expiresInDays === "number" &&
    Number.isFinite(input.expiresInDays) &&
    input.expiresInDays > 0 &&
    input.expiresInDays <= 365
      ? Math.round(input.expiresInDays)
      : null;

  const expiresAtIso =
    expiresDays !== null
      ? new Date(Date.now() + expiresDays * 86400 * 1000).toISOString()
      : null;

  // Reuse an existing default active link for the exact same view when no custom note/expiry/forceNew is requested
  if (!input.forceNew && cleanNote === "" && expiresAtIso === null) {
    const existing =
      input.roomId === null
        ? await sql`
            SELECT * FROM sanal_tur_paylasimlar
            WHERE project_slug = ${input.projectSlug}
              AND scope = ${input.scope}
              AND room_id IS NULL
              AND lighting = ${input.lighting}
              AND note = ''
              AND expires_at IS NULL
              AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1
          `
        : await sql`
            SELECT * FROM sanal_tur_paylasimlar
            WHERE project_slug = ${input.projectSlug}
              AND scope = ${input.scope}
              AND room_id = ${input.roomId}
              AND lighting = ${input.lighting}
              AND note = ''
              AND expires_at IS NULL
              AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1
          `;
    if (existing.length > 0) {
      return mapRow(existing[0] as Record<string, unknown>);
    }
  }

  const token = generateTourShareToken();
  const inserted = await sql`
    INSERT INTO sanal_tur_paylasimlar (
      token, project_slug, scope, room_id, lighting, note, created_by, expires_at
    )
    VALUES (
      ${token},
      ${input.projectSlug},
      ${input.scope},
      ${input.roomId},
      ${input.lighting},
      ${cleanNote},
      ${input.createdBy ?? null},
      ${expiresAtIso}
    )
    RETURNING *
  `;
  if (inserted.length === 0) return null;
  return mapRow(inserted[0] as Record<string, unknown>);
}

export async function lookupTourShare(
  token: string,
  options?: { recordView?: boolean },
): Promise<TourShareLookupResult> {
  const trimmed = token.trim();
  if (!isValidTourShareToken(trimmed)) {
    return { status: "not_found" };
  }
  const sql = getSql();
  if (!sql) return { status: "not_found" };
  await ensureShareTable(sql);

  const rows = await sql`
    SELECT * FROM sanal_tur_paylasimlar
    WHERE token = ${trimmed}
    LIMIT 1
  `;
  if (rows.length === 0) {
    return { status: "not_found" };
  }
  const record = mapRow(rows[0] as Record<string, unknown>);
  if (record.revokedAt) {
    return { status: "revoked", record };
  }
  if (record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) {
    return { status: "expired", record };
  }

  if (options?.recordView) {
    try {
      const updated = await sql`
        UPDATE sanal_tur_paylasimlar
        SET view_count = view_count + 1,
            last_viewed_at = NOW()
        WHERE token = ${trimmed}
          AND revoked_at IS NULL
        RETURNING view_count, last_viewed_at
      `;
      if (updated.length > 0) {
        const u = updated[0] as Record<string, unknown>;
        record.viewCount = Number(u.view_count ?? record.viewCount + 1);
        record.lastViewedAt = toIso(u.last_viewed_at);
      }
    } catch {
      // Non-fatal view counter failure
    }
  }

  return { status: "ok", record };
}

export async function listTourShares(
  projectSlug: string,
  limit = 25,
): Promise<TourShareRecord[]> {
  const sql = getSql();
  if (!sql) return [];
  await ensureShareTable(sql);

  const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
  const rows = await sql`
    SELECT * FROM sanal_tur_paylasimlar
    WHERE project_slug = ${projectSlug}
      AND revoked_at IS NULL
    ORDER BY created_at DESC
    LIMIT ${safeLimit}
  `;
  return rows.map((r) => mapRow(r as Record<string, unknown>));
}

export async function revokeTourShare(token: string): Promise<boolean> {
  const trimmed = token.trim();
  if (!isValidTourShareToken(trimmed)) return false;
  const sql = getSql();
  if (!sql) return false;
  await ensureShareTable(sql);

  const updated = await sql`
    UPDATE sanal_tur_paylasimlar
    SET revoked_at = NOW()
    WHERE token = ${trimmed}
      AND revoked_at IS NULL
    RETURNING token
  `;
  return updated.length > 0;
}
