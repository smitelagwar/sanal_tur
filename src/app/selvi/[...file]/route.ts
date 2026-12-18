import type { NextRequest } from "next/server";
import { serveSceneAsset } from "@/lib/aistudio-compat/scene-assets";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ file?: string[] }> },
) {
  return serveSceneAsset("selvi", (await ctx.params).file);
}
