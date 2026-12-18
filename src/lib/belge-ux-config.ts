// Standalone compatibility shim for src/lib/belge-hesap/account-draft-cleanup.ts.
// PDF document builders live only in the main engineering portal; keeping this
// minimal contract lets account-draft-cleanup.ts stay identical to upstream.

export type BelgeDocumentId = string;

export type BelgeDraftScope =
  | { kind: "guest" }
  | { kind: "account"; accountId: string };

export const ALL_BELGE_DOCUMENT_IDS: readonly BelgeDocumentId[] = [];

export function getKeyForMode(
  mode: "device" | "session",
  documentId: BelgeDocumentId,
  scope: BelgeDraftScope,
): string {
  const prefix = scope.kind === "account" ? `acct:${scope.accountId}` : "guest";
  return `belge-draft:${mode}:${prefix}:${documentId}`;
}

export function getScopedRecoveryKey(
  documentId: BelgeDocumentId,
  scope: BelgeDraftScope,
): string {
  const prefix = scope.kind === "account" ? `acct:${scope.accountId}` : "guest";
  return `belge-recovery:${prefix}:${documentId}`;
}
