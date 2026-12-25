import type { NextRequest } from "next/server";
import { z } from "zod";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";
import { resolveShareTargetRoom } from "@/lib/sanal-tur/share";
import {
  createOrReuseTourShare,
  listTourShares,
} from "@/lib/sanal-tur/share-store";

export const dynamic = "force-dynamic";

const CreateShareSchema = z.object({
  projectSlug: z.string().min(1).max(80),
  scope: z.enum(["room", "unit", "project"]).default("room"),
  roomId: z.number().int().min(1).max(9999).nullable().optional(),
  lighting: z.enum(["day", "night"]).default("day"),
  note: z.string().max(160).optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  forceNew: z.boolean().optional(),
});

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

export async function GET(request: NextRequest) {
  try {
    const projectSlug =
      request.nextUrl.searchParams.get("project")?.trim() || "mustafa-selvi";
    const project = await getServerTourProjectBySlug(projectSlug);
    if (!project) {
      return reply({ error: "Proje bulunamadı." }, 404);
    }
    const items = await listTourShares(project.slug, 30);
    return reply({ items });
  } catch {
    return reply({ items: [], unavailable: true }, 200);
  }
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = CreateShareSchema.safeParse(raw);
    if (!parsed.success) {
      return reply({ error: "Geçersiz paylaşım isteği." }, 400);
    }

    const { projectSlug, scope, roomId, lighting, note, expiresInDays, forceNew } =
      parsed.data;
    const project = await getServerTourProjectBySlug(projectSlug);
    if (!project) {
      return reply({ error: "Proje bulunamadı." }, 404);
    }

    const requestedRoom =
      typeof roomId === "number"
        ? (project.rooms.find((r) => r.id === roomId) ?? null)
        : null;
    const targetRoom = resolveShareTargetRoom(project, scope, requestedRoom);

    const record = await createOrReuseTourShare({
      projectSlug: project.slug,
      scope,
      roomId: targetRoom?.id ?? null,
      lighting,
      note,
      expiresInDays: expiresInDays ?? null,
      forceNew: Boolean(forceNew),
    });

    if (!record) {
      return reply(
        { error: "Paylaşım depolaması geçici olarak kullanılamıyor." },
        503,
      );
    }

    return reply({ share: record }, 201);
  } catch {
    return reply({ error: "Paylaşım bağlantısı oluşturulamadı." }, 500);
  }
}
