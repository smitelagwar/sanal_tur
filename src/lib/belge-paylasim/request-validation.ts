import { effectiveRequestOrigin } from "@/lib/aistudio-compat/request-context";

export class RequestValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = "RequestValidationError";
  }
}

function validationError(
  code: string,
  message: string,
  statusCode = 400,
): RequestValidationError {
  return new RequestValidationError(code, message, statusCode);
}

/**
 * Browser API mutation requests must match Origin against either the direct
 * Request URL/Host or the reverse-proxied X-Forwarded-Host/Proto origin.
 */
export function validateSameOrigin(
  request: Request,
  options: { allowMissingOrigin?: boolean } = {},
): void {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    throw validationError(
      "CROSS_SITE_FORBIDDEN",
      "Farklı kaynaklardan gelen istekler güvenlik nedeniyle reddedildi.",
      403,
    );
  }

  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!host) {
    throw validationError(
      "INVALID_ORIGIN",
      "Origin ve Host başlıkları zorunludur.",
      403,
    );
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    throw validationError("INVALID_ORIGIN", "İstek kaynağı doğrulanamadı.", 403);
  }

  const effective = effectiveRequestOrigin(request);
  const hostMatches =
    host.toLowerCase() === requestUrl.host.toLowerCase() ||
    Boolean(effective && host.toLowerCase() === effective.host);

  if (!origin && options.allowMissingOrigin && hostMatches) {
    return;
  }

  if (!origin || origin === "null") {
    throw validationError(
      "INVALID_ORIGIN",
      "Origin ve Host başlıkları zorunludur.",
      403,
    );
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    throw validationError("INVALID_ORIGIN", "İstek kaynağı doğrulanamadı.", 403);
  }

  const originMatchesDirect =
    originUrl.origin.toLowerCase() === requestUrl.origin.toLowerCase() &&
    host.toLowerCase() === requestUrl.host.toLowerCase();
  const originMatchesForwarded = Boolean(
    effective && originUrl.origin.toLowerCase() === effective.origin,
  );

  if (
    originUrl.username ||
    originUrl.password ||
    originUrl.pathname !== "/" ||
    originUrl.search ||
    originUrl.hash ||
    origin !== originUrl.origin ||
    (!originMatchesDirect && !originMatchesForwarded)
  ) {
    throw validationError(
      "INVALID_ORIGIN",
      "İstek kaynağı ile hedef sunucu uyuşmuyor.",
      403,
    );
  }
}
