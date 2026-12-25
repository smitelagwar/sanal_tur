import { getServerTourPackSummaries } from "@/lib/sanal-tur/tour-pack-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const packs = await getServerTourPackSummaries();
  return Response.json(
    {
      schema: "tour-pack-v1",
      count: packs.length,
      packs,
    },
    {
      status: 200,
      headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" },
    },
  );
}
