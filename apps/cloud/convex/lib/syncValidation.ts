/**
 * Server-side mirror of the sync path rules (`packages/overlay-core/src/sync-protocol.ts`).
 * The client validates first; the server validates again so a direct or buggy client can
 * never store a path that escapes a profile folder.
 */

export type SyncKind = "profile" | "checklist" | "note" | "script";
export type SyncExclusionScope = "profile" | "script";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/* eslint-disable no-control-regex -- control characters are exactly what is forbidden */
const NOTE_FILENAME_PATTERN = /^[^/\\:*?"<>|\u0000-\u001f.][^/\\:*?"<>|\u0000-\u001f]{0,120}\.md$/u;
const DOC_ID_PATTERN = /^[^\u0000-\u001f/\\]+$/u;
/* eslint-enable no-control-regex */

const KINDS = new Set<SyncKind>(["profile", "checklist", "note", "script"]);
const SCOPES = new Set<SyncExclusionScope>(["profile", "script"]);

export function isSyncKind(value: unknown): value is SyncKind {
  return typeof value === "string" && KINDS.has(value as SyncKind);
}

export function isSyncExclusionScope(value: unknown): value is SyncExclusionScope {
  return typeof value === "string" && SCOPES.has(value as SyncExclusionScope);
}

export function isValidSyncDocId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 512 &&
    value !== "." &&
    value !== ".." &&
    !value.includes("..") &&
    DOC_ID_PATTERN.test(value)
  );
}

export function isValidSyncPath(kind: SyncKind, path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0 || path.length > 1024) return false;
  if (path.startsWith("/") || path.endsWith("/") || path.includes("\\")) return false;
  const segments = path.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return false;
  }
  if (kind === "script") {
    return (
      segments.length === 2 && segments[0] === "scripts" && NOTE_FILENAME_PATTERN.test(segments[1]!)
    );
  }
  if (segments.length < 3 || segments[0] !== "profiles") return false;
  if (!SLUG_PATTERN.test(segments[1]!)) return false;
  if (kind === "profile") return segments.length === 3 && segments[2] === "profile.md";
  if (kind === "checklist") return segments.length === 3 && segments[2] === "checklist.md";
  return (
    segments.length === 4 && segments[2] === "context" && NOTE_FILENAME_PATTERN.test(segments[3]!)
  );
}

export function profileSlugOfSyncPath(kind: SyncKind, path: string): string | null {
  if (kind === "script") return null;
  const segments = path.split("/");
  return segments[0] === "profiles" && segments[1] && SLUG_PATTERN.test(segments[1])
    ? segments[1]
    : null;
}

export function syncScopeKeyOf(doc: { docId: string; kind: SyncKind; path: string }): {
  scope: SyncExclusionScope;
  key: string;
} {
  if (doc.kind === "script") return { scope: "script", key: doc.docId };
  const slug = profileSlugOfSyncPath(doc.kind, doc.path);
  return { scope: "profile", key: slug ?? doc.docId };
}

export function isValidExclusionKey(scope: SyncExclusionScope, key: unknown): key is string {
  if (typeof key !== "string" || key.length === 0 || key.length > 512) return false;
  if (scope === "profile") return SLUG_PATTERN.test(key);
  return isValidSyncDocId(key);
}
