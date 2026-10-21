import { join } from "node:path";
import {
  DIGEST_INTERRUPTED_MESSAGE,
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
  isValidSessionId,
  listSessions,
  readSessionDigest,
  readSessionEvents,
  readSessionMetadata,
  resetSessionDigestForRetry,
  sessionDir,
  type SessionMetadata,
  updateSessionMetadata,
} from "@invisible-assistant/overlay-core/session-store";
import {
  digestAwaitsRetry,
  migrateReasoningMode,
  readSessionSettings,
  type CurrentSession,
  type ReasoningMode,
  type SessionSettings,
} from "@shared/types";
import type { AppSettings } from "@shared/types/settings";

/**
 * `AppSettings` -> `SessionSettings`: the capture/engine fields a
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
    localReasoningModelId: settings.localReasoningModelId,
    // No `transcriptionModelId`: the only engine ships one checkpoint
    // (ADR-0022/0025), so a new session has nothing to record. The field
    // stays on `SessionSettings` for records written before that.
  };
}

/**
 * Which reasoning-mode preference a *live Ask* should resolve against: the
 * *current* session's own frozen `SessionSettings.reasoningMode` when one
 * is active, `globalMode` (`AppSettings.reasoningMode`) otherwise.
 * `buildAskProviderResolver` below is the one real caller — pulled out as a
 * pure function so the choice itself is unit-testable without standing up
 * a whole `SessionManager`/Electron composition.
 *
 * Closes I2 (`task-5-review.md`):
 * Home's own copy promises "these are this session's settings — change
 * them here and they hold for this call only," and before this, reasoning
 * mode was the one exception — the session's own choice was persisted
 * (`sessionSettingsFrom` above, `session-manager.ts`'s `startSession`) but
 * never read back, so picking "Local model" on Home changed nothing about
 * what actually answered.
 *
 * **The post-session digest never calls this function — it cannot,
 * structurally.** An earlier version of this fix had `index.ts` hand *one*
 * shared closure to both the Ask path and the digest, this function's
 * `currentSession` read at call time inside it — which meant a digest
 * resolved against whatever session happened to be live *when the digest
 * itself ran*, not the digested session's own choice and not the global
 * preference either (N1, `task-5-rereview.md`: reachable through History's
 * manual "Generate summary" retry, or the `closeSession` → un-awaited
 * `runDigestDetached` race). A later round found that splitting the
 * *behaviour* into `resolveProviderForAsk`/`resolveProviderForDigest`
 * still left both closing over one shared `deps` object — `getCurrentSession`
 * stayed in the digest builder's lexical scope even though its body never
 * called it, so a one-line edit inside that builder could silently
 * reintroduce N1 (`task-5-rereview-2.md`, New 1). `buildDigestProviderResolver`
 * below takes a `deps` type with no `getCurrentSession` field on it at
 * all — not omitted from what its body happens to call, omitted from what
 * it could type-check calling. See that function's own comment.
 *
 * That round stopped one step short, though: "no `getCurrentSession`" rules
 * out the *live* session, but the version that shipped then resolved every
 * digest against `deps.getGlobalReasoningMode()` alone regardless of what
 * the digested session itself ran with — so a session recorded
 * `reasoningMode: "local-llama"` still had its digest fail for a missing
 * Gemini key on a machine with no cloud credentials configured at all. See
 * `buildDigestProviderResolver`'s own updated comment for the actual fix:
 * the digested session's own recorded settings, read by id, not the live
 * session and not the global default either.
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
  /** Whether the provider may register the `searchProfileNotes` tool. Decided by `source-policy.ts`; absent (digest) means false. */
  notesTool?: boolean;
}

/** What both resolver builders below share: the core call, taking `reasoningMode` as an explicit argument rather than deriving it themselves. */
interface ReasoningProviderResolverDeps {
  getGlobalReasoningMode: () => ReasoningMode;
  resolveProviderWithMode: (
    profile: ReasoningProviderProfile,
    reasoningMode: ReasoningMode,
    /** The session's own local model; the Settings default when absent. */
    localReasoningModelId?: string,
  ) => Promise<ReasoningSessionResult>;
}

/**
 * I1 (`final-review.md`): at the time this was written, `buildAskProviderResolver`
 * and `buildDigestProviderResolver` below both returned the *structurally
 * identical* type `(profile) => Promise<ReasoningSessionResult>` — nothing
 * stopped `index.ts`'s composition root from handing the digest's resolver
 * to `SessionManager` and the Ask resolver to `registerAskIpc` (or vice
 * versa), silently reintroducing N1 with `tsc` clean and every test green,
 * since nothing imports `index.ts` from a test. These two brands close that
 * hole the same way the dependency-type split above closes the
 * `getCurrentSession` one: not by documenting which resolver goes where,
 * but by making the wrong assignment fail to compile. Each is the plain
 * function type intersected with a phantom, `unique symbol`-keyed tag that
 * no real value carries at runtime (erased entirely on build, and never
 * read by any code) — only the builder for that brand may produce it, and
 * only the dependency slot typed for that brand (`AskSessionDeps.resolveProvider`
 * in `ask-session.ts`; `SessionManagerDeps.resolveProvider` below) may
 * accept it. Swapping which resolver `index.ts` hands to which slot is a
 * compile error, not a promise.
 *
 * The digest-own-settings fix below (`buildDigestProviderResolver`'s own
 * comment) also changed `DigestProviderResolver`'s *arity* — it now takes
 * `(sessionId, profile)`, not `(profile)` alone — so an Ask/Digest swap
 * would now also be caught by a plain structural mismatch, belt-and-braces
 * on top of the brand. `RecapProviderResolver` stays the original
 * `(profile) => ...` shape, structurally identical to `AskProviderResolver`
 * once more, so the brand is still the *only* thing stopping an Ask/Recap
 * swap — the reasoning above still holds for that pair exactly as written.
 */
declare const ASK_PROVIDER_RESOLVER_BRAND: unique symbol;
declare const DIGEST_PROVIDER_RESOLVER_BRAND: unique symbol;
declare const RECAP_PROVIDER_RESOLVER_BRAND: unique symbol;

export type AskProviderResolver = ((
  profile: ReasoningProviderProfile,
) => Promise<ReasoningSessionResult>) & {
  readonly [ASK_PROVIDER_RESOLVER_BRAND]: true;
};

/**
 * `sessionId` is an explicit, required first argument — not optional, not
 * folded into `profile` — precisely so a call site cannot resolve a digest
 * without naming *which* session it is digesting. See
 * `buildDigestProviderResolver`'s own comment for why that is the actual
 * fix, not just a brand exercise.
 */
export type DigestProviderResolver = ((
  sessionId: string,
  profile: ReasoningProviderProfile,
) => Promise<ReasoningSessionResult>) & {
  readonly [DIGEST_PROVIDER_RESOLVER_BRAND]: true;
};

/**
 * The recap job's own brand, built the same way as
 * {@link DigestProviderResolver}: `buildRecapProviderResolver`'s `deps` type
 * below has no `getCurrentSession` field either, for the exact same reason
 * `buildDigestProviderResolver`'s doc comment gives — a recap run must
 * resolve against `settings.recapReasoningMode`, never whatever session
 * happens to be live when the run executes.
 */
export type RecapProviderResolver = ((
  profile: ReasoningProviderProfile,
) => Promise<ReasoningSessionResult>) & {
  readonly [RECAP_PROVIDER_RESOLVER_BRAND]: true;
};

/**
 * Test-only escape hatches: a fake standing in for the real resolver in a
 * unit test is never built by `buildAskProviderResolver`/
 * `buildDigestProviderResolver` above, so it does not structurally carry
 * either brand — these two exist so a test can say *which* seam its fake
 * fills without weakening `AskSessionDeps.resolveProvider`/
 * `SessionManagerDeps.resolveProvider`'s own types back to the unbranded
 * shape the brand exists to rule out. Not a loophole in the guarantee I1
 * protects: the guarantee is about `index.ts`'s composition root handing
 * the *real* resolver from the *wrong* builder to the *wrong* slot, and a
 * test calling `fakeAskProviderResolver` still has to say, in the test
 * itself, which slot its fake is for.
 */
export function fakeAskProviderResolver(
  fn: (profile: ReasoningProviderProfile) => Promise<ReasoningSessionResult>,
): AskProviderResolver {
  return fn as AskProviderResolver;
}

export function fakeDigestProviderResolver(
  fn: (sessionId: string, profile: ReasoningProviderProfile) => Promise<ReasoningSessionResult>,
): DigestProviderResolver {
  return fn as DigestProviderResolver;
}

export function fakeRecapProviderResolver(
  fn: (profile: ReasoningProviderProfile) => Promise<ReasoningSessionResult>,
): RecapProviderResolver {
  return fn as RecapProviderResolver;
}

/**
 * The Ask path's own resolver: `resolveEffectiveReasoningMode(getCurrentSession(), …)`
 * — the live session's own choice, falling back to the global preference.
 * This is round 1's fix (I2, `task-5-review.md`) and must keep working
 * exactly as before. `index.ts`'s `bootstrap()` is the one real caller.
 */
export function buildAskProviderResolver(
  deps: ReasoningProviderResolverDeps & { getCurrentSession: () => CurrentSession | null },
): AskProviderResolver {
  return ((profile) => {
    const currentSession = deps.getCurrentSession();
    return deps.resolveProviderWithMode(
      profile,
      resolveEffectiveReasoningMode(currentSession, deps.getGlobalReasoningMode()),
      currentSession?.settings.localReasoningModelId,
    );
  }) as AskProviderResolver;
}

/**
 * The digest path's own resolver: the *digested session's own* recorded
 * `settings.reasoningMode`/`settings.localReasoningModelId` — read fresh,
 * by the explicit `sessionId` this function is called with, via
 * `deps.getSessionSettings`; falls back to `deps.getGlobalReasoningMode()`
 * only when that session has no recorded settings at all (a session
 * written before the field existed, or a corrupt record `isSessionSettings`
 * rejects). This function's own `deps` parameter still has no
 * `getCurrentSession` field to call, unlike {@link buildAskProviderResolver}'s
 * — that structural absence is the fix for N1 (`task-5-rereview.md`) *and*
 * for New 1 (`task-5-rereview-2.md`): an earlier round split the two
 * resolvers' *behaviour* but still built both from one shared `deps`
 * object, so `getCurrentSession` stayed reachable from inside this
 * function even though its body never called it — a one-line edit inside
 * the function body was enough to reintroduce N1's exact bug, with no
 * signature change and nothing a type-checker would object to. Splitting
 * the *dependency type*, not only the function bodies, is what makes that
 * edit fail to compile instead: there is no `deps.getCurrentSession` to
 * write, so a digest for session A cannot resolve against whatever session
 * happens to be live when that digest actually runs (a manual "Generate
 * summary" retry during another session, or the `closeSession` →
 * un-awaited `runDigestDetached` race — see `resolveEffectiveReasoningMode`'s
 * own doc comment for both).
 *
 * **That round fixed N1 for real, but stopped one step short of the actual
 * bug.** "No `getCurrentSession`" only rules out the *live* session — it
 * does not by itself say which session's settings a digest *should* read,
 * and the version that shipped then read `deps.getGlobalReasoningMode()`
 * alone, unconditionally. Every digest resolved against the `AppSettings`
 * default regardless of what the digested session itself ran with — so a
 * session recorded `reasoningMode: "local-llama"` still had its digest
 * fail for a missing Gemini key on a machine with no cloud credentials
 * configured at all (proven from real `session.json` files on disk: 15 of
 * 15 stored sessions failed exactly this way). The right source was never
 * the live session *or* the global default — it is this session's own
 * recorded settings, already sitting in its `session.json` the whole time.
 * `getCurrentSession()` above already reads exactly that file, validated
 * with `isSessionSettings`, for the *live* session; `deps.getSessionSettings`
 * here is the identical read (`readStoredSessionSettings` below wires it to
 * `readSessionMetadata`, `session-store.ts`), keyed by an explicit
 * `sessionId` argument instead of "whichever session is current" — so a
 * digest for session A can name A without this function ever gaining a way
 * to ask "and what's live right now?" That is also why `DigestProviderResolver`'s
 * *signature* had to change, not just this function's body: it now takes
 * `(sessionId, profile)` rather than `(profile)` alone, so a call site
 * cannot resolve a digest without naming *which* session it is digesting —
 * resolving with no session id in scope is not a discipline callers have to
 * maintain, it is a call that does not type-check. `index.ts`'s
 * `bootstrap()` is the one real caller; `digest.ts`'s `runSessionDigest` is
 * what actually calls this at runtime, always with the exact `sessionId` it
 * was asked to digest — never the live session's.
 */
export function buildDigestProviderResolver(
  deps: ReasoningProviderResolverDeps & {
    /** {@link readStoredSessionSettings} in the real app — injectable so a test can fake the disk read without a real `sessionsRoot`. */
    getSessionSettings: (sessionId: string) => Promise<SessionSettings | null>;
  },
): DigestProviderResolver {
  return (async (sessionId, profile) => {
    const sessionSettings = await deps.getSessionSettings(sessionId);
    const globalMode = deps.getGlobalReasoningMode();
    // A session recorded on a cloud provider before cloud answers became
    // "Coming soon" (ADR-0068) is summarised on this Mac: the provider
    // resolver refuses every cloud mode, so keeping the recorded one would
    // make "Summarize again" fail for every such session.
    return deps.resolveProviderWithMode(
      profile,
      migrateReasoningMode(sessionSettings?.reasoningMode ?? globalMode, globalMode).mode,
      sessionSettings?.localReasoningModelId,
    );
  }) as DigestProviderResolver;
}

/**
 * The disk read {@link buildDigestProviderResolver} above is built on: a
 * *named* session's own recorded `SessionSettings`, `null` when that
 * session has none recorded (an older session written before the field
 * existed) or an unreadable/nonexistent/corrupt record `isSessionSettings`
 * rejects — the exact same validation `SessionManager.getCurrentSession()`
 * applies to the *live* session's record, applied here to a session named
 * by id instead of "whichever one is current." `index.ts`'s `bootstrap()`
 * wires this in as `buildDigestProviderResolver`'s `getSessionSettings`
 * dependency.
 */
export async function readStoredSessionSettings(
  sessionsRoot: string,
  sessionId: string,
): Promise<SessionSettings | null> {
  const metadata = await readSessionMetadata(sessionsRoot, sessionId);
  if (!metadata) return null;
  return readSessionSettings(metadata.settings);
}

/**
 * The recap job's own resolver: `deps.getRecapReasoningMode()`
 * (`settings.recapReasoningMode`), and nothing else — mirrors
 * {@link buildDigestProviderResolver} exactly, including that its own `deps`
 * parameter type has no `getCurrentSession` field to call. `index.ts`'s
 * `bootstrap()` is the one real caller.
 */
export function buildRecapProviderResolver(deps: {
  getRecapReasoningMode: () => ReasoningMode;
  resolveProviderWithMode: ReasoningProviderResolverDeps["resolveProviderWithMode"];
}): RecapProviderResolver {
  return ((profile) =>
    deps.resolveProviderWithMode(profile, deps.getRecapReasoningMode())) as RecapProviderResolver;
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
    resolveProvider: (
      sessionId: string,
      profile: DigestProfileForProvider,
    ) => Promise<ReasoningSessionResult>;
    signal?: AbortSignal;
  },
) => Promise<DigestRunOutcome>;

export interface SessionManagerDeps {
  sessionsRoot: string;
  profilesRoot: string;
  /**
   * Reuses Phase 8's own gate — see `digest.ts`'s module doc. Wired to
   * `buildDigestProviderResolver`'s output in `bootstrap()`, never
   * `buildAskProviderResolver`'s — typed `DigestProviderResolver` (I1,
   * `final-review.md`) rather than the plain function shape so handing this
   * field the Ask resolver instead is a compile error, not a promise. Still
   * assignable to `RunDigestFn`'s own plain `resolveProvider` parameter
   * below and to `digest.ts`'s `RunDigestDeps.resolveProvider` — the brand
   * only narrows what may be *assigned in*, not what a branded value may be
   * *passed to*.
   */
  resolveProvider: DigestProviderResolver;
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
 * genuinely out of this phase's scope — see the Phase 9
 * entry, https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) — `startSession`/`closeSession` are the explicit, honest triggers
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
  /** One per detached digest run, so quitting the app can stop its provider call (spec D10). */
  private readonly digestControllers = new Set<AbortController>();
  /** Set once the app is quitting; a queued bulk re-digest stops instead of starting its next session. */
  private quitting = false;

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
      settings: readSessionSettings(this.current.settings) ?? this.deps.defaultSettings(),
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
    // Quit began after this run was queued: leave the mark as it is (spec D10).
    if (this.quitting) return;
    this.inFlightDigests.add(sessionId);
    const controller = new AbortController();
    this.digestControllers.add(controller);
    this.deps.onDigestStarted?.(sessionId);
    try {
      const run = this.deps.runDigest ?? runSessionDigest;
      const outcome = await run(sessionId, {
        sessionsRoot: this.deps.sessionsRoot,
        profilesRoot: this.deps.profilesRoot,
        resolveProvider: this.deps.resolveProvider,
        signal: controller.signal,
      });
      this.deps.onDigestFinished?.(sessionId, outcome);
    } finally {
      this.inFlightDigests.delete(sessionId);
      this.digestControllers.delete(controller);
    }
  }

  /** Stops every in-flight digest's provider call — app quit is the caller (spec D10). A cancelled attempt is refunded (ADR-0019 amendment, 2026-10-13): the mark stays `pending` with its attempts unchanged, so the next launch resumes it. Also stops a bulk re-digest from starting its next session. */
  abortDigests(): void {
    this.quitting = true;
    for (const controller of this.digestControllers) controller.abort();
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
      // A `pending` mark at the cap with no run in flight is a last attempt
      // a quit or crash cut short. It would badge "Summarizing…" for ever and
      // `runSessionDigest` refuses it, so settle it as `failed`: History's
      // Retry and Retry-all then cover it.
      if (
        summary.digest.status === "pending" &&
        summary.digest.attempts >= DIGEST_MAX_ATTEMPTS &&
        !this.inFlightDigests.has(summary.sessionId)
      ) {
        await updateSessionMetadata(this.deps.sessionsRoot, summary.sessionId, (current) =>
          current.digest.status === "pending" && current.digest.attempts >= DIGEST_MAX_ATTEMPTS
            ? {
                ...current,
                digest: {
                  ...current.digest,
                  status: "failed",
                  lastError: current.digest.lastError ?? DIGEST_INTERRUPTED_MESSAGE,
                },
              }
            : current,
        );
        continue;
      }
      if (summary.digest.status === "pending" && summary.digest.attempts < DIGEST_MAX_ATTEMPTS) {
        resumed.push(summary.sessionId);
        void this.runDigestDetached(summary.sessionId);
      }
    }
    return resumed;
  }

  /**
   * D24's own "Generate summary" manual retry — any stored session,
   * terminal or not, is eligible. Outcome is delivered via
   * `onDigestFinished`, matching every other async path in this app.
   *
   * The attempt cap is respected, not bypassed: a digest `runSessionDigest`
   * would otherwise refuse to touch — terminal `failed`/`refused`, or a
   * `pending` mark already at the cap (a crash mid-third-attempt leaves
   * exactly that) — is reset to a fresh cycle first, because the explicit
   * click *is* D24's "way back". A `pending`-with-error digest still below
   * the cap (History's "Retry summary") is **not** reset: the retry spends
   * one of the attempts D24 already allows it, and if that one fails at the
   * cap the mark goes terminal `failed` like any automatic attempt would.
   */
  async generateDigest(sessionId: string): Promise<void> {
    // Before any reset: a mark `{pending, attempts: cap}` can be a genuinely
    // running last attempt, and resetting it would hand out fresh attempts.
    if (this.inFlightDigests.has(sessionId)) return;
    const sessions = await listSessions(this.deps.sessionsRoot);
    const summary = sessions.find((s) => s.sessionId === sessionId);
    if (!summary) return;
    await this.resetIfNotRunnable(summary.digest.status, summary.digest.attempts, sessionId);
    void this.runDigestDetached(sessionId);
  }

  private async resetIfNotRunnable(
    status: SessionMetadata["digest"]["status"],
    attempts: number,
    sessionId: string,
  ): Promise<void> {
    const terminal = status === "failed" || status === "refused";
    const stuckAtCap = status === "pending" && attempts >= DIGEST_MAX_ATTEMPTS;
    if (terminal || stuckAtCap) {
      await resetSessionDigestForRetry(this.deps.sessionsRoot, sessionId);
    }
  }

  /**
   * The bulk "way back" for the back catalogue: every stored session whose
   * digest awaits a retry (`digestAwaitsRetry` — terminal `failed`, or
   * `pending` with a recorded error; never `refused`, which would refuse
   * identically) is re-digested. Returns instantly with the ids queued, in
   * run order; the digests themselves run **one after another**, detached
   * from this call, so a dozen stuck sessions never fire a dozen concurrent
   * model calls at a local model or a rate-limited cloud one. Each one's
   * reset happens right before its own run, so a session still waiting its
   * turn keeps telling the truth about itself (`failed`, not "Summarizing…")
   * and an app quit mid-way leaves the rest exactly as they were, eligible
   * for another click. Each outcome arrives via `onDigestFinished`.
   */
  async redigestFailedSessions(): Promise<string[]> {
    const sessions = await listSessions(this.deps.sessionsRoot);
    const queued = sessions
      .filter((summary) => digestAwaitsRetry(summary.digest))
      .map((summary) => summary.sessionId);
    void this.runQueuedDigestsSequentially(queued);
    return queued;
  }

  private async runQueuedDigestsSequentially(sessionIds: readonly string[]): Promise<void> {
    for (const sessionId of sessionIds) {
      if (this.quitting) return;
      // Its own run reports back; resetting a running last attempt would
      // grant it fresh attempts (see generateDigest).
      if (this.inFlightDigests.has(sessionId)) continue;
      const metadata = await readSessionMetadata(this.deps.sessionsRoot, sessionId);
      if (!metadata) {
        // Report back so a renderer waiting on this id never waits for ever.
        this.deps.onDigestFinished?.(sessionId, { kind: "skipped", reason: "not-found" });
        continue;
      }
      if (this.inFlightDigests.has(sessionId)) continue;
      await this.resetIfNotRunnable(metadata.digest.status, metadata.digest.attempts, sessionId);
      // A `complete` digest with no `digest.md` (summarized before per-call
      // summaries were kept) is reset to a fresh cycle so it runs again.
      // One that has its file is never touched.
      if (metadata.digest.status === "complete") {
        if ((await readSessionDigest(this.deps.sessionsRoot, sessionId)) !== null) continue;
        if (this.inFlightDigests.has(sessionId)) continue;
        await resetSessionDigestForRetry(this.deps.sessionsRoot, sessionId);
      }
      await this.runDigestDetached(sessionId);
    }
  }

  /**
   * "Summarize again" / "Summarize missing": re-summarizes the named calls
   * that need it — a digest awaiting a retry (`digestAwaitsRetry`) or
   * `complete` with no `digest.md` — on the same sequential runner as
   * `redigestFailedSessions`, so there is never more than one model call in
   * flight. Ids that are invalid, unknown, already running, or fine as they
   * are (including a complete digest that has its file) are dropped. Returns
   * the queued ids instantly; outcomes arrive via `onDigestFinished`.
   */
  async resummarize(sessionIds: readonly string[]): Promise<string[]> {
    const wanted = new Set(sessionIds.filter((id) => isValidSessionId(id)));
    const sessions = await listSessions(this.deps.sessionsRoot);
    const queued: string[] = [];
    for (const summary of sessions) {
      if (!wanted.has(summary.sessionId)) continue;
      if (this.inFlightDigests.has(summary.sessionId)) continue;
      const needsRetry = digestAwaitsRetry(summary.digest);
      const missingFile =
        summary.digest.status === "complete" &&
        (await readSessionDigest(this.deps.sessionsRoot, summary.sessionId)) === null;
      if (needsRetry || missingFile) queued.push(summary.sessionId);
    }
    void this.runQueuedDigestsSequentially(queued);
    return queued;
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

  /**
   * The log and folder of the session current right now, bound to it for
   * good (ADR-0033 D5): an Ask resolves this once, when it starts. A write
   * after that session stopped being current fails instead of landing in no
   * session or in the next one; reads return nothing.
   */
  bindCurrentSession(): { eventLog: SessionEventLog; getSessionDir: () => string | null } {
    const sessionId = this.current?.sessionId ?? null;
    const isStillCurrent = (): boolean =>
      sessionId !== null && this.current?.sessionId === sessionId;
    return {
      eventLog: {
        append: async (event: SessionEvent): Promise<void> => {
          if (!isStillCurrent() || sessionId === null) {
            throw new Error(
              "session-manager: the session this write belongs to is no longer active.",
            );
          }
          await appendSessionEvent(this.deps.sessionsRoot, sessionId, event);
        },
        readAll: (): Promise<SessionEvent[]> => {
          if (!isStillCurrent() || sessionId === null) return Promise.resolve([]);
          return readSessionEvents(this.deps.sessionsRoot, sessionId);
        },
      },
      getSessionDir: () =>
        isStillCurrent() && sessionId !== null
          ? sessionDir(this.deps.sessionsRoot, sessionId)
          : null,
    };
  }

  /** `null` when no session is active — screenshots live inside the current session's own folder, re-rooted from Phase 7's single fixed placeholder directory (see the Phase 7 "Phase 9 caveat", https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-screenshot-storage-path-and-the-phase-9-caveat, and the Phase 9 entry, https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop). */
  getScreenshotsRoot(): string | null {
    if (!this.current) return null;
    return join(sessionDir(this.deps.sessionsRoot, this.current.sessionId), SCREENSHOTS_DIR_NAME);
  }

  /** The current session's folder, or `null` with no session — the same shape as `getScreenshotsRoot()`. */
  getSessionDir(): string | null {
    if (!this.current) return null;
    return sessionDir(this.deps.sessionsRoot, this.current.sessionId);
  }
}
