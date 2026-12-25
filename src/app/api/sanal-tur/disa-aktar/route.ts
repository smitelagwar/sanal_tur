import { neon } from "@neondatabase/serverless";
import type { NextRequest } from "next/server";
import {
  AccountFailure,
  requireSession,
} from "@/lib/belge-hesap/server/service";
import { getAccountConfig } from "@/lib/belge-hesap/server/config";
import { decryptProfile } from "@/lib/belge-hesap/server/crypto";
import { grounded } from "../../../sanal-tur/contact";
import {
  deleted,
  dimensions,
  isCopy,
  lookup,
  origin,
  parked,
  sourceId,
  type Layout,
} from "../../../sanal-tur/layout-data";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";
import { tourExportFilename } from "@/lib/sanal-tur/tour-pack";
import {
  isLegacySelviProject,
  readUserProjectLayout,
  validateLayoutForProject,
  type GenericTourLayout,
} from "@/lib/sanal-tur/layout-store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { id: userId } = await requireSession(request);
    const config = getAccountConfig()!;
    const sql = neon(config.databaseUrl);
    const versionId = request.nextUrl.searchParams.get("versionId")?.trim();
    const requestedProjectId =
      request.nextUrl.searchParams.get("projectId")?.trim() || "mustafa-selvi";

    let projectId = requestedProjectId;
    let layout: GenericTourLayout = {};

    if (versionId) {
      if (!/^[a-f0-9-]{36}$/i.test(versionId)) {
        return Response.json({}, { status: 404 });
      }
      const [row] = await sql`
        SELECT id, project_id, payload
        FROM selvi_layout_versions
        WHERE id = ${versionId} AND user_id = ${userId}
      `;
      if (!row) return Response.json({}, { status: 404 });
      projectId = String(row.project_id);
      layout = JSON.parse(
        decryptProfile(
          config,
          `selvi-ver:${userId}:${row.id}`,
          String(row.payload),
        ),
      ) as GenericTourLayout;
    }

    const project = await getServerTourProjectBySlug(projectId);
    if (!project) {
      return Response.json({}, { status: 404 });
    }

    if (!versionId) {
      const stored = await readUserProjectLayout(sql, config, userId, project);
      layout = stored.layout;
    }

    if (!validateLayoutForProject(project, layout)) {
      return Response.json({}, { status: 422 });
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = tourExportFilename(project.slug, stamp, "json");

    if (isLegacySelviProject(project)) {
      const selviLayout = layout as Layout;
      const changes = Object.entries(selviLayout).flatMap(([id, after]) => {
        const p = lookup(id);
        if (!p) return [];
        return [
          {
            id,
            unit: p.unit,
            label: p.label,
            operation: deleted(after) ? "delete" : isCopy(p) ? "add" : "move",
            template: sourceId(p),
            surface: parked(p, after) ? "floor" : p.mode,
            before: origin(p),
            after,
            size: dimensions(p, after),
            renderedCenter: deleted(after)
              ? null
              : grounded(p, after, selviLayout).slice(0, 3),
          },
        ];
      });

      const data = {
        schema: "selvi-layout-v1",
        projectId: project.id,
        model: "ca18f928",
        axes: ["x_m", "y_m", "z_m", "rotation_delta_deg"],
        changes,
      };
      return new Response(JSON.stringify(data, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    const genericData = {
      schema: "tour-pack-layout-v1",
      projectId: project.id,
      driver: project.driver,
      sceneVersion: project.sceneVersion,
      exportedAt: new Date().toISOString(),
      layout,
    };

    return new Response(JSON.stringify(genericData, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return Response.json(
      {},
      {
        status: err instanceof AccountFailure ? err.status : 503,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
}
