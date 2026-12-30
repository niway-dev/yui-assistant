/**
 * Cloud Sync status and conflict shapes crossing the preload bridge
 * (docs/features/cloud-sync.md). Sync is opt-in and filesystem-first: the renderer only ever
 * receives status and conflict previews, never a filesystem path or content
 * outside a conflict preview.
 */

export type SyncConflictChoice = "local" | "remote";

export interface SyncConflictDto {
  id: string;
  docId: string;
  kind: "profile" | "checklist" | "note" | "script" | "meeting" | "session";
  /** The affected document's sync path (e.g. `profiles/interview/profile.md`). */
  path: string;
  /** Name of the conflict copy under `<userData>/sync-conflicts/`, never inside `context/`. */
  conflictFile: string;
  createdAt: number;
  remoteContentHash: string;
  remoteDeleted: boolean;
  /** Short truncated previews for the conflict resolver. */
  localPreview: string | null;
  remotePreview: string | null;
}

export interface SyncStatusDto {
  /** Signed in on this Mac and this deployment, so sync can run if enabled. */
  available: boolean;
  /** Whether this Mac's files are currently opted in to Cloud Sync. */
  enabled: boolean;
  /** Whether the local sync state is bound to this account and deployment origin. */
  bound: boolean;
  syncing: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
  cursor: number;
  conflicts: SyncConflictDto[];
  excludedProfiles: string[];
}
