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
import type { FreeSessionsRefusal } from "./free-sessions";
import type { CaptureCutoff } from "./transcription";

/** The source boundary a person chose for this Ask. It is explicit rather
 * than inferred from wording: a live assistant must never guess whether a
 * question may expose meeting context. */
export type AskMode = "context" | "general";

export const ASK_ACTIONS = ["ask", "assist-me", "analyze-screen", "explain"] as const;
/** The named action a request runs (spec 2026-09-11 §4). `ask` is the typed composer request and the only action `mode` applies to. */
export type AskAction = (typeof ASK_ACTIONS)[number];

export interface AskRequest {
  profileSlug: string;
  /** Absent means `ask`, except that a legacy `question: null` with no action is treated as `assist-me` (`source-policy.ts`'s `effectiveAction`). */
  action?: AskAction;
  /** `null` when nobody typed one: main supplies the instruction (the `askAboutTheCall` shortcut's own flow — `docs/specs/2026-09-07-ask-about-the-call-design.md`). Never an empty string standing in for "no question" — that would be a typed, blank question, a different thing than none at all. */
  question: string | null;
  /** Defaults to `context` for IPC callers from older renderer builds. */
  mode?: AskMode;
  /** A `screen` event's relative imageRef (`screenshot-ref.ts`'s own shape) — the same reference `thread:capture-screenshot` returns. `null`/omitted asks with no attached screenshot. Required for `analyze-screen`; forbidden for `assist-me` and `explain`. */
  imageRef?: string | null;
  /** Frozen by the capture owner at activation (spec §7). `null`/omitted: no capture owner (main waits nothing). */
  captureCutoff?: CaptureCutoff | null;
  /** Required for `explain`: the `askId` of the completed answer being explained. */
  parentAskId?: string;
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
 * The terminal an Ask ends with when its completed row could not be written
 * (ADR-0033). Shared so the panel can keep the answer on screen marked as not
 * saved, since no durable row will ever replace it (spec open question 7).
 */
export const ASK_SAVE_FAILED_MESSAGE = "This answer could not be saved.";

/**
 * The capture owner -> main: the cutoff it just froze, or `null` because it
 * has no run to freeze one from.
 *
 * Nullable on purpose. A mounted capture owner that is not capturing — paused,
 * or an acquisition that failed — is an ordinary state with a definite answer,
 * and it answers immediately. Only a window that is gone or wedged leaves the
 * question genuinely unknown, and that is the one thing main's deadline is
 * there to cover. Never an empty cutoff standing in for either.
 */
export interface AskCutoffReply {
  requestId: string;
  cutoff: CaptureCutoff | null;
}

export type AskPendingDecision = "wait" | "proceed" | "cancel";

export type AskStreamEvent =
  | ProviderStreamEvent
  /** N6/D13: the confidential hard stop refused before any provider adapter was ever constructed; `code` is set when the free-sessions policy refused. */
  | { type: "refused"; reason: string; code?: FreeSessionsRefusal }
  /** The 3 s preparation limit expired (or pre-cutoff work was lost): the renderer must answer with `ask.resolvePending`. */
  | { type: "context-incomplete"; pendingSegments: number; reason: string }
  | { type: "cancelled" };

export interface AskStartResult {
  askId: string;
}
