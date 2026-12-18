import type { NextRequest } from "next/server";

export function isHttpsRequest(request: Request | NextRequest): boolean {
  const forwarded = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded === "https") return true;
  if (forwarded === "http") return false;
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function effectiveRequestOrigin(request: Request): {
  origin: string;
  host: string;
} | null {
  try {
    const requestUrl = new URL(request.url);
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim();
    const host = (forwardedHost || request.headers.get("host") || "").trim();
    if (!host) return null;
    const proto = isHttpsRequest(request) ? "https:" : requestUrl.protocol;
    return {
      origin: `${proto}//${host}`.toLowerCase(),
      host: host.toLowerCase(),
    };
  } catch {
    return null;
  }
}

/**
 * Cookie attributes compatible with both plain localhost HTTP testing and
 * HTTPS cross-site embedded preview iframes (AI Studio / Cloud Run).
 */
export function authCookieAttributes(
  request: Request | NextRequest,
  maxAge: number,
) {
  const secure = isHttpsRequest(request);
  return {
    httpOnly: true,
    secure,
    sameSite: (secure ? "none" : "lax") as "none" | "lax",
    ...(secure ? { partitioned: true } : {}),
    path: "/",
    maxAge,
  };
}
