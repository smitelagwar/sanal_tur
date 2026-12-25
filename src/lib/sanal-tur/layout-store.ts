import type { NeonQueryFunction } from "@neondatabase/serverless";
import {
  decryptProfile,
  encryptProfile,
} from "@/lib/belge-hesap/server/crypto";
import type { AccountConfig } from "@/lib/belge-hesap/server/config";
import { validLayout } from "@/app/sanal-tur/layout-data";
import type { TourProject } from "./catalog";

export type GenericTourLayout = Record<string, unknown>;

export type StoredProjectLayout = {
  hasLayout: boolean;
  version: number;
  layout: GenericTourLayout;
  updatedAt: string | null;
  lastRoomId: number | null;
};

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function isLegacySelviProject(project: Pick<TourProject, "id" | "driver">): boolean {
  return project.id === "mustafa-selvi" && project.driver === "selvi-kat-bin-v1";
}

export function validateRoomIdForProject(
  project: Pick<TourProject, "rooms">,
  value: unknown,
): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  return project.rooms.some((r) => r.id === value) ? value : null;
}

/**
 * Validates generic JSON layouts for glb-scene-v1 TourPacks (bounded size,
 * plain object mapping piece IDs to numeric transform/deleted patches).
 */
export function isValidGenericTourLayout(value: unknown): value is GenericTourLayout {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 500) return false;
  for (const [k, v] of entries) {
    if (!k || k.length > 120) return false;
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    const rec = v as Record<string, unknown>;
    if ("deleted" in rec && typeof rec.deleted !== "boolean") return false;
    for (const numField of ["dx", "dy", "dz", "ryDeg"]) {
      if (numField in rec) {
        const n = rec[numField];
        if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 1000) {
          return false;
        }
      }
    }
  }
  return true;
}

export function validateLayoutForProject(
  project: Pick<TourProject, "id" | "driver">,
  layout: unknown,
): layout is GenericTourLayout {
  if (isLegacySelviProject(project)) {
    return validLayout(layout);
  }
  return isValidGenericTourLayout(layout);
}

function encryptionKeyFor(
  project: Pick<TourProject, "id" | "driver">,
  userId: string,
): string {
  return isLegacySelviProject(project)
    ? `selvi:${userId}`
    : `tour:${project.id}:${userId}`;
}

export async function readUserProjectLayout(
  sql: NeonQueryFunction<false, false>,
  config: AccountConfig,
  userId: string,
  project: Pick<TourProject, "id" | "driver">,
): Promise<StoredProjectLayout> {
  const key = encryptionKeyFor(project, userId);

  if (isLegacySelviProject(project)) {
    const [row] =
      await sql`SELECT version, payload, updated_at, last_room_id FROM selvi_layouts WHERE user_id=${userId}`;
    if (!row) {
      return { hasLayout: false, version: 0, layout: {}, updatedAt: null, lastRoomId: null };
    }
    const layout = JSON.parse(
      decryptProfile(config, key, String(row.payload)),
    ) as GenericTourLayout;
    return {
      hasLayout: true,
      version: Number(row.version),
      layout,
      updatedAt: toIso(row.updated_at),
      lastRoomId: row.last_room_id ? Number(row.last_room_id) : null,
    };
  }

  const [row] = await sql`
    SELECT version, payload, updated_at, last_room_id
    FROM tour_layouts
    WHERE user_id = ${userId} AND project_id = ${project.id}
  `;
  if (!row) {
    return { hasLayout: false, version: 0, layout: {}, updatedAt: null, lastRoomId: null };
  }
  const layout = JSON.parse(
    decryptProfile(config, key, String(row.payload)),
  ) as GenericTourLayout;
  return {
    hasLayout: true,
    version: Number(row.version),
    layout,
    updatedAt: toIso(row.updated_at),
    lastRoomId: row.last_room_id ? Number(row.last_room_id) : null,
  };
}

export async function writeUserProjectLayout(
  sql: NeonQueryFunction<false, false>,
  config: AccountConfig,
  userId: string,
  project: Pick<TourProject, "id" | "driver" | "sceneVersion">,
  expectedVersion: number,
  layout: GenericTourLayout,
  lastRoomId: number | null,
): Promise<{ version: number; updatedAt: string | null } | null> {
  const key = encryptionKeyFor(project, userId);
  const payload = encryptProfile(config, key, JSON.stringify(layout));

  if (isLegacySelviProject(project)) {
    const [row] =
      expectedVersion === 0
        ? await sql`
            INSERT INTO selvi_layouts(user_id, version, payload, last_room_id)
            VALUES(${userId}, 1, ${payload}, ${lastRoomId})
            ON CONFLICT DO NOTHING
            RETURNING version, updated_at
          `
        : await sql`
            UPDATE selvi_layouts
            SET payload = ${payload}, version = version + 1, updated_at = now(), last_room_id = COALESCE(${lastRoomId}, last_room_id)
            WHERE user_id = ${userId} AND version = ${expectedVersion}
            RETURNING version, updated_at
          `;
    return row
      ? { version: Number(row.version), updatedAt: toIso(row.updated_at) }
      : null;
  }

  const [row] =
    expectedVersion === 0
      ? await sql`
          INSERT INTO tour_layouts(user_id, project_id, scene_version, version, payload, last_room_id)
          VALUES(${userId}, ${project.id}, ${project.sceneVersion}, 1, ${payload}, ${lastRoomId})
          ON CONFLICT DO NOTHING
          RETURNING version, updated_at
        `
      : await sql`
          UPDATE tour_layouts
          SET payload = ${payload}, scene_version = ${project.sceneVersion}, version = version + 1, updated_at = now(), last_room_id = COALESCE(${lastRoomId}, last_room_id)
          WHERE user_id = ${userId} AND project_id = ${project.id} AND version = ${expectedVersion}
          RETURNING version, updated_at
        `;
  return row
    ? { version: Number(row.version), updatedAt: toIso(row.updated_at) }
    : null;
}

export async function touchUserProjectRoom(
  sql: NeonQueryFunction<false, false>,
  userId: string,
  project: Pick<TourProject, "id" | "driver">,
  roomId: number,
): Promise<void> {
  if (isLegacySelviProject(project)) {
    await sql`UPDATE selvi_layouts SET last_room_id = ${roomId} WHERE user_id = ${userId}`;
    return;
  }
  await sql`
    UPDATE tour_layouts
    SET last_room_id = ${roomId}
    WHERE user_id = ${userId} AND project_id = ${project.id}
  `;
}
