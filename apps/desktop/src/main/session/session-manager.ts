import { join } from "node:path";
import {
  DIGEST_MAX_ATTEMPTS,
  runSessionDigest,
  type DigestProfileForProvider,
  type DigestRunOutcome,
} from "@invisible-assistant/overlay-core/digest";
import { SCREENSHOTS_DIR_NAME } from "@invisible-assistant/overlay-core/screenshot-ref";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import {
  appendSessionEvent,
  closeSession as closeSessionOnDisk,
  createSession,
  listSessions,
  readSessionEvents,
  resetSessionDigestForRetry,
  sessionDir,
  type SessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import {
  isSessionSettings,
  type CurrentSession,
  type ReasoningMode,
  type SessionSettings,
} from "@shared/types";
import type { AppSettings } from "@shared/types/settings";

/**
 * `AppSettings` -> `SessionSettings`: the four capture/engine fields a
 * session freezes at start time (spec "Per-session settings versus
 * defaults"). Exported so `index.ts`'s `defaultSettings` dep and Home
 * (Block 2 — seeding the start dialog) share one definition of "which
 * global settings a session cares about."
 */
export function sessionSettingsFrom(settings: AppSettings): SessionSettings {
  return {
    audioMode: settings.audioMode,
    captureDisplayId: settings.captureDisplayId,
    transcriptionMode: settings.transcriptionMode,
    reasoningMode: settings.reasoningMode,
  };
}

/**
 * Which reasoning-mode preference a *live Ask* should resolve against: the
 * *current* session's own frozen `SessionSettings.reasoningMode` when one
 * is active, `globalMode` (`AppSettings.reasoningMode`) otherwise.
 * `index.ts`'s `resolveProviderForAsk` is the one real caller — pulled out
 * as a pure function so the choice itself is unit-testable without
 * standing up a whole `SessionManager`/Electron composition.
 *
 * Closes I2 (`.superpowers/sdd/2026-09-08-local-reasoning/task-5-review.md`):
 * Home's own copy promises "these are this session's settings — change
 * them here and they hold for this call only," and before this, reasoning
 * mode was the one exception — the session's own choice was persisted
 * (`sessionSettingsFrom` above, `session-manager.ts`'s `startSession`) but
 * never read back, so picking "Local model" on Home changed nothing about
 * what actually answered.
 *
 * **The post-session digest never calls this function.** An earlier
 * version of this fix had `index.ts` hand *one* shared closure to both the
 * Ask path and the digest, this function's `currentSession` read at call
 * time inside it — which meant a digest resolved against whatever session
 * happened to be live *when the digest itself ran*, not the digested
 * session's own choice and not the global preference either (N1,
 * `task-5-rereview.md`: reachable through History's manual "Generate
 * summary" retry, or the `closeSession` → un-awaited `runDigestDetached`
 * race). `index.ts`'s `resolveProviderForDigest` now passes the global
 * preference directly, explicitly, without going through this function or
 * consulting `getCurrentSession()` at all — see that closure's own
 * comment. Threading each session's *own* stored settings through the
 * digest plumbing instead (so a digest could honour the mode the digested
 * session itself was started with) remains a materially larger change,
 * out of this fix task's contained scope; the global preference is the
 * fallback this function documents, not a placeholder for that.
 */
export function resolveEffectiveReasoningMode(
  currentSession: CurrentSession | null,
  globalMode: ReasoningMode,
): ReasoningMode {
  return currentSession?.settings.reasoningMode ?? globalMode;
}

/** A profile as `resolveReasoningProvider` (`reasoning-provider.ts`) needs it — duplicated here rather than imported, to keep this file free of a main-only module. */
export interface ReasoningProviderProfile {
  slug: string;
  confidential: boolean;
  model?: string | null;
}

/**
 * Builds the Ask path's and the digest path's own resolvers from one shared
 * `resolveProviderWithMode` core — each passing it a genuinely different
 * `reasoningMode`, as an explicit argument, rather than a single closure
 * reaching out and grabbing ambient session state at call time (N1,
 * `task-5-rereview.md`). `index.ts`'s `bootstrap()` is the one real caller;
 * pulled out as a pure factory over injected dependencies so the *wiring
 * itself* — which resolver reads the session, which one never does — is
 * unit-testable without standing up a whole Electron composition, which is
 * exactly the gap that let the original bug (one shared closure) ship
 * untested.
 *
 * - `resolveProviderForAsk`: `resolveEffectiveReasoningMode(getCurrentSession(), …)`
 *   — the live session's own choice, falling back to the global preference.
 *   This is round 1's fix and must keep working exactly as before.
 * - `resolveProviderForDigest`: `getGlobalReasoningMode()` directly. Never
 *   calls `getCurrentSession()` at all — not "falls back to it when no
 *   session is active," genuinely never reads it, so a digest for session A
 *   cannot resolve against whatever session happens to be live when that
 *   digest actually runs (a manual "Generate summary" retry during another
 *   session, or the `closeSession` → un-awaited `runDigestDetached` race —
 *   see `resolveEffectiveReasoningMode`'s own doc comment for both).
 */
export function buildReasoningProviderResolvers(deps: {
  getCurrentSession: () => CurrentSession | null;
  getGlobalReasoningMode: () => ReasoningMode;
  resolveProviderWithMode: (
    profile: ReasoningProviderProfile,
    reasoningMode: ReasoningMode,
  ) => Promise<ReasoningSessionResult>;
}): {
  resolveProviderForAsk: (profile: ReasoningProviderProfile) => Promise<ReasoningSessionResult>;
  resolveProviderForDigest: (profile: ReasoningProviderProfile) => Promise<ReasoningSessionResult>;
} {
  return {
    resolveProviderForAsk: (profile) =>
      deps.resolveProviderWithMode(
        profile,
        resolveEffectiveReasoningMode(deps.getCurrentSession(), deps.getGlobalReasoningMode()),
      ),
    resolveProviderForDigest: (profile) =>
      deps.resolveProviderWithMode(profile, deps.getGlobalReasoningMode()),
  };
}

export interface SessionEventLog {
  append(event: SessionEvent): Promise<void>;
  readAll(): Promise<SessionEvent[]>;
}

type RunDigestFn = (
  sessionId: string,
  deps: {
    sessionsRoot: string;
    profilesRoot: string;
    resolveProvider: (profile: DigestProfileForProvider) => Promise<ReasoningSessionResult>;
  },
) => Promise<DigestRunOutcome>;

export interface SessionManagerDeps {
  sessionsRoot: string;
  profilesRoot: string;
  /** Reuses Phase 8's own gate — see `digest.ts`'s module doc. Wired to `resolveReasoningProvider` in `bootstrap()`, exactly what `ask-session.ts` already uses. */
  resolveProvider: (profile: DigestProfileForProvider) => Promise<ReasoningSessionResult>;
  /** D24's own "digest-started/digest-finished" shape — `session.ipc.ts` broadcasts these over IPC. */
  onDigestStarted?: (sessionId: string) => void;
  onDigestFinished?: (sessionId: string, outcome: DigestRunOutcome) => void;
  /** Injectable so tests can control digest timing without a real provider call — defaults to the real `runSessionDigest`. This is exactly what makes "close is instant regardless of digest latency" independently, isolatedly testable: inject a never-resolving promise and prove `closeSession()`'s own returned promise still resolves. */
  runDigest?: RunDigestFn;
  /** The current global settings, projected to `SessionSettings` — `getCurrentSession()`'s fallback for a session started without its own settings (an older caller, or one that omitted them). */
  defaultSettings: () => SessionSettings;
}

/**
 * The one composition point for a session's lifecycle in this build
 * (`docs/execution-plan.md` Phase 9). There is still no real
 * live-capture-driven session lifecycle (that is Phase 4/5/8/11 territory,
 * genuinely out of this phase's scope — see `docs/progress.md`'s Phase 9
 * entry) — `startSession`/`closeSession` are the explicit, honest triggers
 * this build has today: a UI action (Home's Start button, the session
 * widget's Stop). Everything downstream (event
 * appends, screenshot storage, the digest loop) is wired through *this*
 * object precisely so a future phase that adds a real capture-driven
 * lifecycle only has to change what calls `startSession`/`closeSession`,
 * never `thread.ipc.ts`/`ask-session.ts`'s own logic.
 */
export class SessionManager {
  private current: SessionMetadata | null = null;
  private readonly inFlightDigests = new Set<string>();

  constructor(private readonly deps: SessionManagerDeps) {}

  getCurrentSessionId(): string | null {
    return this.current?.sessionId ?? null;
  }

  getCurrentProfileSlug(): string | null {
    return this.current?.profileSlug ?? null;
  }

  /**
   * The full current session for the renderer — settings resolved: the
   * session's own (validated with `isSessionSettings`, in case an older
   * stored session's opaque `settings` field doesn't parse) or, absent
   * that, the injected defaults. `null` when no session is active.
   */
  getCurrentSession(): CurrentSession | null {
    if (!this.current) return null;
    return {
      sessionId: this.current.sessionId,
      profileSlug: this.current.profileSlug,
      startedAt: this.current.startedAt,
      settings: isSessionSettings(this.current.settings)
        ? this.current.settings
        : this.deps.defaultSettings(),
    };
  }

  isSessionActive(): boolean {
    return this.current !== null;
  }

  async startSession(
    profileSlug: string,
    settings?: SessionSettings,
  ): Promise<{ sessionId: string }> {
    if (this.current) {
      throw new Error(
        "session-manager: a session is already active; close it before starting another.",
      );
    }
    const handle = await createSession(this.deps.sessionsRoot, {
      profileSlug,
      // `{ ...settings }`, not `settings` itself: `CreateSessionInput.settings`
      // is deliberately opaque (`Record<string, unknown>`, no index signature
      // on `SessionSettings`) — spreading into a fresh literal here is what
      // makes this assignable without an unsafe cast.
      ...(settings ? { settings: { ...settings } } : {}),
    });
    this.current = handle.metadata;
    return { sessionId: handle.sessionId };
  }

  /**
   * Returns instantly, regardless of digest latency (D24 / this phase's own
   * exit criterion): the real disk work here (stamping `endedAt`,
   * regenerating `transcript.md`) is fast, local I/O, never a model call —
   * the digest itself is fired via {@link runDigestDetached} and
   * deliberately never awaited by this method. `null` when no session is
   * currently active (nothing to close).
   */
  async closeSession(): Promise<{ sessionId: string } | null> {
    if (!this.current) return null;
    const sessionId = this.current.sessionId;
    this.current = null;
    await closeSessionOnDisk(this.deps.sessionsRoot, sessionId);
    void this.runDigestDetached(sessionId);
    return { sessionId };
  }

  private async runDigestDetached(sessionId: string): Promise<void> {
    // Guards against ever firing two overlapping digest calls for the same
    // session within one process run (e.g. a resume-scan racing a close for
    // the same id, or a manual retry racing the automatic resume) — "never
    // double-charges" holds within a run, not only across the pending-mark
    // that protects it across relaunches.
    if (this.inFlightDigests.has(sessionId)) return;
    this.inFlightDigests.add(sessionId);
    this.deps.onDigestStarted?.(sessionId);
    try {
      const run = this.deps.runDigest ?? runSessionDigest;
      const outcome = await run(sessionId, {
        sessionsRoot: this.deps.sessionsRoot,
        profilesRoot: this.deps.profilesRoot,
        resolveProvider: this.deps.resolveProvider,
      });
      this.deps.onDigestFinished?.(sessionId, outcome);
    } finally {
      this.inFlightDigests.delete(sessionId);
    }
  }

  /**
   * `bootstrap()`'s resume-on-launch (docs/execution-plan.md Phase 9): scans
   * every stored session for a `pending` digest mark below the attempt cap
   * and resumes each — real, testable startup behaviour, not just
   * documented intent. Returns the ids it resumed, for the caller/tests to
   * assert against without depending on timing.
   */
  async resumePendingDigests(): Promise<string[]> {
    const sessions = await listSessions(this.deps.sessionsRoot);
    const resumed: string[] = [];
    for (const summary of sessions) {
      if (summary.digest.status === "pending" && summary.digest.attempts < DIGEST_MAX_ATTEMPTS) {
        resumed.push(summary.sessionId);
        void this.runDigestDetached(summary.sessionId);
      }
    }
    return resumed;
  }

  /** D24's own "Generate summary" manual retry — any stored session, terminal or not, is eligible; a terminal (`failed`/`refused`) digest is reset to a fresh attempt cycle first. Outcome is delivered via `onDigestFinished`, matching every other async path in this app. */
  async generateDigest(sessionId: string): Promise<void> {
    const sessions = await listSessions(this.deps.sessionsRoot);
    const summary = sessions.find((s) => s.sessionId === sessionId);
    if (!summary) return;
    if (summary.digest.status === "failed" || summary.digest.status === "refused") {
      await resetSessionDigestForRetry(this.deps.sessionsRoot, sessionId);
    }
    void this.runDigestDetached(sessionId);
  }

  /** The live event log for whatever session is current right now — a stable object reference `thread.ipc.ts`/`ask-session.ts` hold onto unchanged; each method re-resolves `this.current` at call time. */
  readonly eventLog: SessionEventLog = {
    // Deliberately `async` (not a plain function returning a promise) so
    // the "no session active" guard always surfaces as a *rejected*
    // promise, matching this method's own `Promise<void>` contract exactly
    // — a synchronous throw here would instead throw out of the caller's
    // own call expression, before any `.catch`/`await` had a chance to see it.
    append: async (event: SessionEvent): Promise<void> => {
      if (!this.current) {
        throw new Error("session-manager: no session is active — start one before capturing.");
      }
      await appendSessionEvent(this.deps.sessionsRoot, this.current.sessionId, event);
    },
    readAll: (): Promise<SessionEvent[]> => {
      if (!this.current) return Promise.resolve([]);
      return readSessionEvents(this.deps.sessionsRoot, this.current.sessionId);
    },
  };

  /** `null` when no session is active — screenshots live inside the current session's own folder, re-rooted from Phase 7's single fixed placeholder directory (see `docs/progress.md`'s Phase 7 "Phase 9 caveat" and this phase's own entry). */
  getScreenshotsRoot(): string | null {
    if (!this.current) return null;
    return join(sessionDir(this.deps.sessionsRoot, this.current.sessionId), SCREENSHOTS_DIR_NAME);
  }
}
