/**
 * Session lifecycle and the post-session digest loop (`docs/execution-plan.md`
 * Phase 9; D17, D24, D26). Like `thread.ts` does for `SessionEvent`, this file
 * does not define its own DTO layer for the session/digest shapes — they are
 * already exactly what crosses the IPC boundary: plain, JSON-serializable
 * data with no revision/conflict concerns of their own.
 */
export type {
  DigestStatus,
  SessionDigestState,
  SessionSummary,
} from "@invisible-assistant/overlay-core/session-store";
export type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";

import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";

export interface CurrentSession {
  sessionId: string;
  profileSlug: string;
}

/** main -> renderer, broadcast on `session:digest-finished` — see `session.ipc.ts`. */
export interface SessionDigestFinishedPayload {
  sessionId: string;
  outcome: DigestRunOutcome;
}
