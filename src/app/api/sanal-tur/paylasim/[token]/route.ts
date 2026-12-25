import type { NextRequest } from "next/server";
import {
  isValidTourShareToken,
  lookupTourShare,
  revokeTourShare,
} from "@/lib/sanal-tur/share-store";

export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ token: string }> },
) {
  const { token } = await ctx.params;
  if (!isValidTourShareToken(token)) {
    return reply({ status: "not_found" }, 404);
  }
  const result = await lookupTourShare(token);
  if (result.status !== "ok") {
    return reply({ status: result.status }, result.status === "not_found" ? 404 : 410);
  }
  return reply({ status: "ok", share: result.record });
}

export async function DELETE(
  _request: NextRequest,
  ctx: { params: Promise<{ token: string }> },
) {
  const { token } = await ctx.params;
  if (!isValidTourShareToken(token)) {
    return reply({ error: "Geçersiz paylaşım anahtarı." }, 400);
  }
  const revoked = await revokeTourShare(token);
  if (!revoked) {
    return reply({ error: "Paylaşım bulunamadı veya zaten iptal edilmiş." }, 404);
  }
  return reply({ revoked: true, token });
}
