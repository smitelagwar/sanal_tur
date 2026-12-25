import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { NextRequest } from "next/server";
import {
  resolveSharePreviewImage,
  resolveShareTargetRoom,
} from "@/lib/sanal-tur/share";
import { lookupTourShare } from "@/lib/sanal-tur/share-store";
import { isSafeAssetPath } from "@/lib/sanal-tur/tour-pack";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function contentTypeForImage(relSrc: string): string {
  const lower = relSrc.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "image/webp";
}

async function readLocalImage(relSrc: string): Promise<Buffer | null> {
  const clean = relSrc.replace(/^\/+/, "");
  if (
    !clean ||
    clean.includes("..") ||
    !/^[A-Za-z0-9/._-]+\.(webp|png|jpe?g)$/i.test(clean)
  ) {
    return null;
  }

  const publicRoot = path.resolve(process.cwd(), "public");
  const publicPath = path.resolve(publicRoot, clean);
  if (publicPath.startsWith(publicRoot + path.sep)) {
    try {
      return await readFile(publicPath);
    } catch {
      // Fall through to cache directories
    }
  }

  const isSelviAsset =
    clean.startsWith("selvi/") || clean.startsWith("selvi-8ee10db5/");
  if (!isSelviAsset) {
    return null;
  }

  const fileName = path.basename(clean);
  const dirs = [
    process.env.SELVI_ASSETS_DIR?.trim(),
    process.env.SELVI_CACHE_DIR?.trim(),
    path.join(os.tmpdir(), "selvi-cache-a99c10d8"),
    path.join(os.tmpdir(), "selvi-cache-c308961b"),
  ].filter((d): d is string => Boolean(d));

  for (const dir of dirs) {
    const resolvedDir = path.resolve(dir);
    const candidate = path.resolve(resolvedDir, fileName);
    if (!candidate.startsWith(resolvedDir + path.sep)) continue;
    try {
      return await readFile(candidate);
    } catch {
      // Try next directory
    }
  }

  return null;
}

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ token: string }> },
) {
  const { token } = await ctx.params;
  const lookup = await lookupTourShare(token);
  if (lookup.status !== "ok") {
    return new Response("Not Found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const { record } = lookup;
  const project = await getServerTourProjectBySlug(record.projectSlug);
  if (!project) {
    return new Response("Not Found", { status: 404 });
  }

  const room =
    record.roomId !== null
      ? (project.rooms.find((r) => r.id === record.roomId) ?? null)
      : null;
  const targetRoom = resolveShareTargetRoom(project, record.scope, room);
  const previewSrc = resolveSharePreviewImage(project, targetRoom, record.lighting);

  let bytes = await readLocalImage(previewSrc);
  if (
    !bytes &&
    isSafeAssetPath(previewSrc) &&
    (previewSrc.startsWith("/selvi/") || previewSrc.startsWith("/selvi-8ee10db5/"))
  ) {
    try {
      const upstream = await fetch(
        new URL(previewSrc, request.nextUrl.origin).toString(),
        { cache: "no-store" },
      );
      if (upstream.ok) {
        bytes = Buffer.from(await upstream.arrayBuffer());
      }
    } catch {
      bytes = null;
    }
  }

  if (!bytes) {
    return new Response("Not Found", { status: 404 });
  }

  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": contentTypeForImage(previewSrc),
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
