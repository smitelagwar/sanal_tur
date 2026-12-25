import type { NextRequest } from "next/server";
import { isSafeTourSlug } from "@/lib/sanal-tur/tour-pack";
import { getServerTourProjectBySlug } from "@/lib/sanal-tur/tour-pack-server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ slug: string }> },
) {
  const { slug } = await ctx.params;
  if (!isSafeTourSlug(slug)) {
    return Response.json({ error: "Geçersiz paket adresi." }, { status: 400 });
  }
  const pack = await getServerTourProjectBySlug(slug);
  if (!pack) {
    return Response.json({ error: "Tur paketi bulunamadı." }, { status: 404 });
  }
  return Response.json(
    { pack },
    {
      status: 200,
      headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" },
    },
  );
}
