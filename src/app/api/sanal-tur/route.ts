import { neon } from "@neondatabase/serverless";
import type { NextRequest } from "next/server";
import {
  AccountFailure,
  readJson,
  requireSession,
} from "@/lib/belge-hesap/server/service";
import { getAccountConfig } from "@/lib/belge-hesap/server/config";
import { isLocalPgFallbackActive } from "@/lib/aistudio-compat/local-pg";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";
import {
  readUserProjectLayout,
  validateLayoutForProject,
  validateRoomIdForProject,
  writeUserProjectLayout,
} from "@/lib/sanal-tur/layout-store";

export const dynamic = "force-dynamic";

const DEFAULT_PROJECT_ID = "mustafa-selvi";

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function handle(request: NextRequest) {
  try {
    const { id } = await requireSession(request);
    const config = getAccountConfig()!;
    const sql = neon(config.databaseUrl);

    if (request.method === "GET") {
      const requestedId =
        request.nextUrl.searchParams.get("projectId")?.trim() ||
        DEFAULT_PROJECT_ID;
      const project = await getServerTourProjectBySlug(requestedId);
      if (!project) return reply({ error: "Proje bulunamadı." }, 404);

      const stored = await readUserProjectLayout(sql, config, id, project);
      return reply({
        owner: id,
        version: stored.version,
        layout: stored.layout,
        updatedAt: stored.updatedAt,
        lastRoomId: stored.lastRoomId,
        hasLayout: stored.hasLayout,
        changeCount: Object.keys(stored.layout).length,
        projectId: project.id,
        sceneVersion: project.sceneVersion,
        ephemeralStorage: isLocalPgFallbackActive(),
      });
    }

    const data = (await readJson(request, 60000)) as {
      owner: string;
      version: number;
      layout: unknown;
      lastRoomId?: unknown;
      projectId?: unknown;
    };
    if (data?.owner !== id) return reply({}, 403);

    const requestedId =
      typeof data.projectId === "string" && data.projectId.trim()
        ? data.projectId.trim()
        : request.nextUrl.searchParams.get("projectId")?.trim() ||
          DEFAULT_PROJECT_ID;
    const project = await getServerTourProjectBySlug(requestedId);
    if (!project) return reply({ error: "Proje bulunamadı." }, 404);

    const { layout, version } = data;
    const lastRoomId = validateRoomIdForProject(project, data.lastRoomId);
    if (
      !Number.isSafeInteger(version) ||
      version < 0 ||
      version >= 2147483647 ||
      !validateLayoutForProject(project, layout)
    ) {
      return reply({}, 422);
    }

    const updated = await writeUserProjectLayout(
      sql,
      config,
      id,
      project,
      version,
      layout,
      lastRoomId,
    );
    return updated
      ? reply({ version: updated.version, updatedAt: updated.updatedAt })
      : reply({}, 409);
  } catch (err) {
    return reply({}, err instanceof AccountFailure ? err.status : 503);
  }
}

export { handle as GET, handle as PUT };
