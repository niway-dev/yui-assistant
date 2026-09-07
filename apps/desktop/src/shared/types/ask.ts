/**
 * The Ask feature (`docs/execution-plan.md` Phase 8; D15: "a single entry
 * point for asking"). `ProviderStreamEvent` is re-exported unchanged from
 * the pure package — like `thread.ts` does for `SessionEvent` — since it is
 * already exactly what crosses the IPC boundary: plain, JSON-serializable
 * data with no revision/conflict concerns. `AskStreamEvent` adds exactly one
 * more case this app's own reasoning-session orchestration can produce that
 * the pure provider port itself has no concept of: a confidential-gate
 * refusal, which happens *before* any provider is even constructed.
 */
export type { ProviderStreamEvent } from "@invisible-assistant/overlay-core/provider-port";
import type { ProviderStreamEvent } from "@invisible-assistant/overlay-core/provider-port";
import type { CaptureCutoff } from "./transcription";

export interface AskRequest {
  profileSlug: string;
  question: string;
  /** A `screen` event's relative imageRef (`screenshot-ref.ts`'s own shape) — the same reference `thread:capture-screenshot` returns. `null`/omitted asks with no attached screenshot. */
  imageRef?: string | null;
  /** Frozen by the capture owner at activation (spec §7). `null`/omitted: no capture owner (main waits nothing). */
  captureCutoff?: CaptureCutoff | null;
}

/**
 * main -> the capture owner: freeze a cutoff now, from your own live rigs
 * (spec §7). `requestId` correlates the reply, because `webContents.send` has
 * no return value — the same correlation the flush protocol already uses.
 */
export interface AskCutoffRequest {
  requestId: string;
}

/**
 * The capture owner -> main: the cutoff it just froze. Deliberately not
 * nullable — a window that owns no run answers nothing at all rather than an
 * empty cutoff, so "there is no cutoff" is decided in exactly one place,
 * main's own bounded wait.
 */
export interface AskCutoffReply {
  requestId: string;
  cutoff: CaptureCutoff;
}

export type AskPendingDecision = "wait" | "proceed" | "cancel";

export type AskStreamEvent =
  | ProviderStreamEvent
  /** N6/D13: the confidential hard stop refused before any provider adapter was ever constructed. */
  | { type: "refused"; reason: string }
  /** The 3 s preparation limit expired (or pre-cutoff work was lost): the renderer must answer with `ask.resolvePending`. */
  | { type: "context-incomplete"; pendingSegments: number; reason: string }
  | { type: "cancelled" };

export interface AskStartResult {
  askId: string;
}
