import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { NextRequest } from "next/server";
import {
  AccountFailure,
  readJson,
  requireSession,
} from "@/lib/belge-hesap/server/service";
import { getAccountConfig } from "@/lib/belge-hesap/server/config";
import {
  decryptProfile,
  encryptProfile,
} from "@/lib/belge-hesap/server/crypto";
import { isLocalPgFallbackActive } from "@/lib/aistudio-compat/local-pg";
import type { Layout } from "../../../sanal-tur/layout-data";
import { computeLayoutDiff } from "@/lib/sanal-tur/layout-diff";
import { computeGenericLayoutDiff } from "@/lib/sanal-tur/glb-scene-adapter";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";
import {
  isLegacySelviProject,
  readUserProjectLayout,
  touchUserProjectRoom,
  validateLayoutForProject,
  validateRoomIdForProject,
  writeUserProjectLayout,
  type GenericTourLayout,
} from "@/lib/sanal-tur/layout-store";

export const dynamic = "force-dynamic";

const DEFAULT_PROJECT_ID = "mustafa-selvi";
const MAX_VERSIONS_PER_PROJECT = 50;

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function GET(request: NextRequest) {
  try {
    const { id: userId } = await requireSession(request);
    const config = getAccountConfig()!;
    const sql = neon(config.databaseUrl);
    const projectId =
      request.nextUrl.searchParams.get("projectId")?.trim() ||
      DEFAULT_PROJECT_ID;
    const includeDiff = request.nextUrl.searchParams.get("diff") === "1";

    const project = await getServerTourProjectBySlug(projectId);
    if (!project) {
      return reply({ error: "Proje bulunamadı." }, 404);
    }

    const stored = await readUserProjectLayout(sql, config, userId, project);
    const current = {
      hasLayout: stored.hasLayout,
      version: stored.version,
      updatedAt: stored.updatedAt,
      lastRoomId: stored.lastRoomId,
      changeCount: Object.keys(stored.layout).length,
      ...(includeDiff
        ? {
            diff: isLegacySelviProject(project)
              ? computeLayoutDiff(stored.layout as Layout)
              : computeGenericLayoutDiff(stored.layout, project.title),
          }
        : {}),
    };

    const rows = await sql`
      SELECT id, project_id, scene_version, name, kind, last_room_id, change_count, created_at
      FROM selvi_layout_versions
      WHERE user_id = ${userId} AND project_id = ${project.id}
      ORDER BY created_at DESC
      LIMIT ${MAX_VERSIONS_PER_PROJECT}
    `;

    return reply({
      owner: userId,
      projectId: project.id,
      ephemeralStorage: isLocalPgFallbackActive(),
      current,
      versions: rows.map((r) => ({
        id: String(r.id),
        projectId: String(r.project_id),
        sceneVersion: String(r.scene_version),
        name: String(r.name),
        kind: String(r.kind) as "named" | "recovery",
        lastRoomId: r.last_room_id ? Number(r.last_room_id) : null,
        changeCount: Number(r.change_count ?? 0),
        createdAt: toIso(r.created_at) ?? new Date().toISOString(),
      })),
    });
  } catch (err) {
    return reply({}, err instanceof AccountFailure ? err.status : 503);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { id: userId } = await requireSession(request);
    const config = getAccountConfig()!;
    const sql = neon(config.databaseUrl);
    const body = (await readJson(request, 65000)) as Record<string, unknown>;
    const action = typeof body?.action === "string" ? body.action : "";
    const projectId =
      typeof body?.projectId === "string" && body.projectId.trim()
        ? body.projectId.trim()
        : DEFAULT_PROJECT_ID;

    const project = await getServerTourProjectBySlug(projectId);
    if (!project) {
      return reply({ error: "Desteklenmeyen proje." }, 422);
    }

    if (action === "save") {
      const rawName = typeof body.name === "string" ? body.name.trim() : "";
      if (rawName.length < 1 || rawName.length > 80) {
        return reply({ error: "Sürüm adı 1–80 karakter olmalıdır." }, 422);
      }
      const lastRoomId = validateRoomIdForProject(project, body.lastRoomId);
      let layout: GenericTourLayout;
      if (body.layout !== undefined) {
        if (!validateLayoutForProject(project, body.layout)) {
          return reply({ error: "Geçersiz yerleşim verisi." }, 422);
        }
        layout = body.layout;
      } else {
        const stored = await readUserProjectLayout(sql, config, userId, project);
        layout = stored.layout;
      }

      const [countRow] =
        await sql`SELECT count(*)::int AS cnt FROM selvi_layout_versions WHERE user_id=${userId} AND project_id=${project.id}`;
      if (Number(countRow?.cnt ?? 0) >= MAX_VERSIONS_PER_PROJECT) {
        return reply(
          { error: "En fazla 50 kayıtlı sürüm saklanabilir." },
          422,
        );
      }

      const versionId = randomUUID();
      const encrypted = encryptProfile(
        config,
        `selvi-ver:${userId}:${versionId}`,
        JSON.stringify(layout),
      );
      const changeCount = Object.keys(layout).length;

      const [inserted] = await sql`
        INSERT INTO selvi_layout_versions
          (id, user_id, project_id, scene_version, name, kind, last_room_id, change_count, payload)
        VALUES
          (${versionId}, ${userId}, ${project.id}, ${project.sceneVersion}, ${rawName}, 'named', ${lastRoomId}, ${changeCount}, ${encrypted})
        RETURNING id, project_id, scene_version, name, kind, last_room_id, change_count, created_at
      `;

      return reply(
        {
          version: {
            id: String(inserted.id),
            projectId: String(inserted.project_id),
            sceneVersion: String(inserted.scene_version),
            name: String(inserted.name),
            kind: String(inserted.kind),
            lastRoomId: inserted.last_room_id
              ? Number(inserted.last_room_id)
              : null,
            changeCount: Number(inserted.change_count),
            createdAt: toIso(inserted.created_at) ?? new Date().toISOString(),
          },
        },
        201,
      );
    }

    if (action === "restore") {
      const expectedVersion = body.expectedVersion;
      if (
        typeof expectedVersion !== "number" ||
        !Number.isSafeInteger(expectedVersion) ||
        expectedVersion < 0
      ) {
        return reply({ error: "Geçersiz sürüm bilgisi." }, 422);
      }

      const source = body.source === "original" ? "original" : "version";
      const sourceId =
        typeof body.versionId === "string" ? body.versionId.trim() : "";

      let targetLayout: GenericTourLayout = {};
      let targetRoomId: number | null = validateRoomIdForProject(
        project,
        body.lastRoomId,
      );

      if (source === "version") {
        if (!/^[a-f0-9-]{36}$/i.test(sourceId)) {
          return reply({ error: "Geçersiz sürüm kimliği." }, 422);
        }
        const [srcRow] = await sql`
          SELECT id, payload, last_room_id
          FROM selvi_layout_versions
          WHERE id = ${sourceId} AND user_id = ${userId} AND project_id = ${project.id}
        `;
        if (!srcRow) {
          return reply({ error: "Kayıtlı sürüm bulunamadı." }, 404);
        }
        const decoded = JSON.parse(
          decryptProfile(
            config,
            `selvi-ver:${userId}:${srcRow.id}`,
            String(srcRow.payload),
          ),
        );
        if (!validateLayoutForProject(project, decoded)) {
          return reply({ error: "Kayıtlı sürüm doğrulanamadı." }, 422);
        }
        targetLayout = decoded;
        if (!targetRoomId && srcRow.last_room_id) {
          targetRoomId = validateRoomIdForProject(
            project,
            Number(srcRow.last_room_id),
          );
        }
      }

      const existing = await readUserProjectLayout(sql, config, userId, project);
      if (existing.version !== expectedVersion) {
        return reply(
          { error: "Güncel düzen başka bir yerde değişmiş. Önce yenileyin." },
          409,
        );
      }

      let recoveryId: string | null = null;
      if (existing.hasLayout) {
        const prevCount = Object.keys(existing.layout).length;
        if (prevCount > 0) {
          recoveryId = randomUUID();
          const recoveryName = `Kurtarma kopyası · ${new Date().toLocaleDateString("tr-TR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })}`;
          const recPayload = encryptProfile(
            config,
            `selvi-ver:${userId}:${recoveryId}`,
            JSON.stringify(existing.layout),
          );
          await sql`
            INSERT INTO selvi_layout_versions
              (id, user_id, project_id, scene_version, name, kind, last_room_id, change_count, payload)
            VALUES
              (${recoveryId}, ${userId}, ${project.id}, ${project.sceneVersion}, ${recoveryName}, 'recovery', ${existing.lastRoomId}, ${prevCount}, ${recPayload})
          `;
        }
      }

      const updated = await writeUserProjectLayout(
        sql,
        config,
        userId,
        project,
        existing.version,
        targetLayout,
        targetRoomId,
      );

      if (!updated) {
        return reply({ error: "Sürüm çakışması oluştu." }, 409);
      }

      return reply({
        version: updated.version,
        updatedAt: updated.updatedAt,
        recoveryId,
      });
    }

    if (action === "touch-room") {
      const roomId = validateRoomIdForProject(project, body.lastRoomId);
      if (!roomId) return reply({ ok: false }, 422);
      await touchUserProjectRoom(sql, userId, project, roomId);
      return reply({ ok: true });
    }

    return reply({ error: "Geçersiz işlem." }, 400);
  } catch (err) {
    return reply({}, err instanceof AccountFailure ? err.status : 503);
  }
}
