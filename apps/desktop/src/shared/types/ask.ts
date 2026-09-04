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

export interface AskRequest {
  profileSlug: string;
  question: string;
  /** A `screen` event's relative imageRef (`screenshot-ref.ts`'s own shape) — the same reference `thread:capture-screenshot` returns. `null`/omitted asks with no attached screenshot. */
  imageRef?: string | null;
}

export type AskStreamEvent =
  | ProviderStreamEvent
  /** N6/D13: the confidential hard stop refused before any provider adapter was ever constructed. */
  | { type: "refused"; reason: string };

export interface AskStartResult {
  askId: string;
}
