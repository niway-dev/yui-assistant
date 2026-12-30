import { join } from "node:path";
import {
  DIGEST_INTERRUPTED_MESSAGE,
  DIGEST_MAX_ATTEMPTS,
  runSessionDigest,
  type DigestProfileForProvider,
  type DigestRunOutcome,
} from "@invisible-assistant/overlay-core/digest";
import { readProfileDocument } from "@invisible-assistant/overlay-core/profile";
import { SCREENSHOTS_DIR_NAME } from "@invisible-assistant/overlay-core/screenshot-ref";
import type { SessionSpeakers } from "@invisible-assistant/overlay-core/speakers";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import {
  sessionParts,
  type PartEndReason,
  type SessionEvent,
} from "@invisible-assistant/overlay-core/session-context";
import {
  appendSessionEvent,
  closeSession as closeSessionOnDisk,
  continueSession as continueSessionOnDisk,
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
import { readSessionSpeakersAtDir } from "../ipc/session-speakers.ipc";
import {
  continueRefusal,
  digestAwaitsRetry,
  readSessionSettings,
  sessionAnswers,
  type AnswerPreferences,
  type ContinueSessionResult,
  type CurrentSession,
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
    answers: settings.answers,
    // Frozen like the rest: a Settings change mid-call cannot start or stop recording.
    saveCallAudio: settings.saveCallAudio,
    // No `transcriptionModelId`: the only engine ships one checkpoint
    // (ADR-0022/0025), so a new session has nothing to record. The field
    // stays on `SessionSettings` for records written before that.
  };
}

/**
 * Which answer preferences a *live Ask* should resolve against: the *current*
 * session's own frozen `answers` when one is active, the global
 * `AppSettings.answers` otherwise. `buildAskProviderResolver` below is
 * the one real caller, a pure function so the choice is unit-testable without
 * a whole `SessionManager`.
 *
 * Home promises "these are this session's settings: change them here and they
 * hold for this call only", so a session's own choice must win over a later
 * Settings change (I2, `task-5-review.md`).
 *
 * **The post-session digest never calls this function, structurally.** Its
 * resolver is built from `buildDigestProviderResolver` below, whose `deps` has
 * no `getCurrentSession` field at all: a digest for session A cannot resolve
 * against whichever session happens to be live when it runs (N1, New 1 of the
 * earlier re-reviews). It reads the digested session's own recorded answers
 * by id instead.
 */
export function resolveEffectiveAnswers(
  currentSession: CurrentSession | null,
  globalAnswers: AnswerPreferences,
): AnswerPreferences {
  return currentSession ? sessionAnswers(currentSession.settings) : globalAnswers;
}

/**
 * The preferences a recap resolves against: `answers.recap` laid over the main
 * selection when present, else `answers` itself. Options stay the main ones.
 */
export function recapAnswers(answers: AnswerPreferences): AnswerPreferences {
  return answers.recap === undefined ? answers : { ...answers, ...answers.recap };
}

/** A profile as `resolveReasoningProvider` (`reasoning-provider.ts`) needs it — duplicated here rather than imported, to keep this file free of a main-only module. */
export interface ReasoningProviderProfile {
  slug: string;
  confidential: boolean;
  model?: string | null;
  /** Whether the provider may register the `searchProfileNotes` tool. Decided by `source-policy.ts`; absent (digest) means false. */
  notesTool?: boolean;
}

/** What both resolver builders below share: the core call, taking the answer preferences as an explicit argument rather than deriving it themselves. */
export interface ReasoningProviderResolverDeps {
  getGlobalAnswers: () => AnswerPreferences;
  resolveProviderWithAnswers: (
    profile: ReasoningProviderProfile,
    answers: AnswerPreferences,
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
 * resolve against `settings.answers.recap`, never whatever session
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
 * The Ask path's own resolver: `resolveEffectiveAnswers(getCurrentSession(), …)`
 * — the live session's own choice, falling back to the global preference.
 * This is round 1's fix (I2, `task-5-review.md`) and must keep working
 * exactly as before. `index.ts`'s `bootstrap()` is the one real caller.
 */
export function buildAskProviderResolver(
  deps: ReasoningProviderResolverDeps & { getCurrentSession: () => CurrentSession | null },
): AskProviderResolver {
  return ((profile) => {
    const currentSession = deps.getCurrentSession();
    return deps.resolveProviderWithAnswers(
      profile,
      resolveEffectiveAnswers(currentSession, deps.getGlobalAnswers()),
    );
  }) as AskProviderResolver;
}

/**
 * The digest path's own resolver: the *digested session's own* recorded
 * `settings.answers` — read fresh,
 * by the explicit `sessionId` this function is called with, via
 * `deps.getSessionSettings`; falls back to `deps.getGlobalAnswers()`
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
 * un-awaited `runDigestDetached` race — see `resolveEffectiveAnswers`'s
 * own doc comment for both).
 *
 * **That round fixed N1 for real, but stopped one step short of the actual
 * bug.** "No `getCurrentSession`" only rules out the *live* session — it
 * does not by itself say which session's settings a digest *should* read,
 * and the version that shipped then read the global answers
 * alone, unconditionally. Every digest resolved against the `AppSettings`
 * default regardless of what the digested session itself ran with — so a
 * session recorded on the local model still had its digest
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
    // Whether the recorded choice can run now is the answering tree's call,
    // made when the provider is resolved.
    return deps.resolveProviderWithAnswers(
      profile,
      sessionSettings ? sessionAnswers(sessionSettings) : deps.getGlobalAnswers(),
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
 * The recap job's own resolver: `recapAnswers(deps.getGlobalAnswers())`
 * (`settings.answers.recap` over `settings.answers`), and nothing else — mirrors
 * {@link buildDigestProviderResolver} exactly, including that its own `deps`
 * parameter type has no `getCurrentSession` field to call. `index.ts`'s
 * `bootstrap()` is the one real caller.
 */
export function buildRecapProviderResolver(deps: {
  getGlobalAnswers: () => AnswerPreferences;
  resolveProviderWithAnswers: ReasoningProviderResolverDeps["resolveProviderWithAnswers"];
}): RecapProviderResolver {
  return ((profile) =>
    deps.resolveProviderWithAnswers(
      profile,
      recapAnswers(deps.getGlobalAnswers()),
    )) as RecapProviderResolver;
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
    loadSpeakers?: (sessionId: string) => Promise<SessionSpeakers | null>;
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
  /** Recorded audio of a stored call across its parts, in ms (`callAudioMs` over its manifest) — the 8 h limit on continuing (ADR-0083). Absent: 0. */
  getCallAudioMs?: (sessionId: string) => Promise<number>;
  /** Testability only — defaults to `Date.now`. */
  now?: () => number;
  /**
   * This Mac's stable Cloud Sync device id. Recorded as `ownerDeviceId` on
   * sessions it starts/closes so another Mac skips their pending digest/recap.
   */
  getOwnerDeviceId?: () => string;
  /** Fired after a close and after its digest/recap runner settles, to kick Cloud Sync. */
  onSessionFinalized?: (sessionId: string) => void;
  /**
   * The call recap (ADR-0082): marked `pending` at close, before the digest
   * fires, and run right after the digest on the same detached runner, so a
   * local model is not asked for both at once. Absent: no recaps.
   */
  callRecap?: {
    markPendingAtClose: (sessionId: string) => Promise<void>;
    runAfterDigest: (sessionId: string) => Promise<void>;
    /** Continuing a call stops its recap like its digest (ADR-0083); the next close re-marks it. */
    cancel?: (sessionId: string) => void;
  };
  /**
   * Stage B offline speaker refinement (ADR-0096): awaited after the digest
   * and before the recap, so refined labels reach the recap. Absent: no
   * refinement. Continuing a call cancels its in-flight or queued run.
   */
  diarizationRefinement?: {
    refineBeforeRecap: (sessionId: string) => Promise<void>;
    cancel?: (sessionId: string) => void;
  };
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
  /** Set while a continue writes to disk, so a start cannot slip in between the check and the write. */
  private continuing = false;
  private readonly inFlightDigests = new Set<string>();
  /** One per detached digest run, so quitting the app can stop its provider call (spec D10). */
  private readonly digestControllers = new Set<AbortController>();
  /** The same controllers by session, so continuing a call can stop the summary of its earlier part (ADR-0083). */
  private readonly digestControllersBySession = new Map<string, AbortController>();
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
    const parts = sessionParts(this.current);
    const part = parts[parts.length - 1]!;
    return {
      sessionId: this.current.sessionId,
      profileSlug: this.current.profileSlug,
      startedAt: this.current.startedAt,
      settings: readSessionSettings(this.current.settings) ?? this.deps.defaultSettings(),
      partIndex: part.index,
      partStartedAt: part.startedAt,
    };
  }

  isSessionActive(): boolean {
    return this.current !== null;
  }

  async startSession(
    profileSlug: string,
    settings?: SessionSettings,
  ): Promise<{ sessionId: string }> {
    if (this.current || this.continuing) {
      throw new Error(
        "session-manager: a session is already active; close it before starting another.",
      );
    }
    // The profile's confidential flag is recorded on the session itself, so
    // the digest honours it even if the profile is un-marked later (ADR-0019).
    // A missing or unreadable profile records nothing: the digest refuses it.
    const profile = await readProfileDocument(this.deps.profilesRoot, profileSlug).catch(
      () => null,
    );
    const ownerDeviceId = this.deps.getOwnerDeviceId?.();
    const handle = await createSession(this.deps.sessionsRoot, {
      profileSlug,
      startedAt: this.now(),
      // `{ ...settings }`, not `settings` itself: `CreateSessionInput.settings`
      // is deliberately opaque (`Record<string, unknown>`, no index signature
      // on `SessionSettings`) — spreading into a fresh literal here is what
      // makes this assignable without an unsafe cast.
      ...(settings ? { settings: { ...settings } } : {}),
      ...(profile?.confidential ? { confidential: true } : {}),
      ...(ownerDeviceId ? { ownerDeviceId } : {}),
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
  async closeSession(endReason?: PartEndReason): Promise<{ sessionId: string } | null> {
    if (!this.current) return null;
    const sessionId = this.current.sessionId;
    this.current = null;
    const speakers = await readSessionSpeakersAtDir(
      sessionDir(this.deps.sessionsRoot, sessionId),
    ).catch(() => null);
    await closeSessionOnDisk(
      this.deps.sessionsRoot,
      sessionId,
      this.now(),
      endReason,
      this.deps.getOwnerDeviceId?.(),
      speakers,
    );
    // Fast local I/O like the close itself; a failure here costs the recap, never the close.
    await this.deps.callRecap?.markPendingAtClose(sessionId).catch(() => {});
    this.deps.onSessionFinalized?.(sessionId);
    void this.runDigestDetached(sessionId);
    return { sessionId };
  }

  /**
   * Opens the next part of a closed call (ADR-0083) and makes it current. A
   * refusal is an answer, not a throw: another call is running, the call is
   * unknown or still open, its last end is past the 24 h window, it already
   * has `MAX_PARTS` parts, or its recorded audio reached `MAX_CALL_AUDIO_MS`.
   * The call keeps its profile, its frozen settings, its checklist and its
   * log (what Yui reads as context); the digest re-runs at the next close.
   */
  async continueSession(sessionId: string): Promise<ContinueSessionResult> {
    if (this.current || this.continuing) return { ok: false, reason: "another-active" };
    if (!isValidSessionId(sessionId)) return { ok: false, reason: "not-found" };
    this.continuing = true;
    try {
      const stored = await readSessionMetadata(this.deps.sessionsRoot, sessionId);
      if (!stored) return { ok: false, reason: "not-found" };
      const audioMs = (await this.deps.getCallAudioMs?.(sessionId)) ?? 0;
      const refusal = continueRefusal(stored, this.now(), audioMs);
      if (refusal) return { ok: false, reason: refusal };
      // A summary still running for the earlier part would land a partial
      // entry in the profile's history and block the next close's run; it is
      // stopped (its attempt is refunded) and the next close summarizes all.
      this.digestControllersBySession.get(sessionId)?.abort();
      this.deps.callRecap?.cancel?.(sessionId);
      this.deps.diarizationRefinement?.cancel?.(sessionId);
      this.current = await continueSessionOnDisk(this.deps.sessionsRoot, sessionId, this.now());
      return { ok: true, sessionId };
    } finally {
      this.continuing = false;
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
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
    this.digestControllersBySession.set(sessionId, controller);
    this.deps.onDigestStarted?.(sessionId);
    try {
      const run = this.deps.runDigest ?? runSessionDigest;
      const outcome = await run(sessionId, {
        sessionsRoot: this.deps.sessionsRoot,
        profilesRoot: this.deps.profilesRoot,
        resolveProvider: this.deps.resolveProvider,
        signal: controller.signal,
        loadSpeakers: (id) =>
          readSessionSpeakersAtDir(sessionDir(this.deps.sessionsRoot, id)).catch(() => null),
      });
      this.deps.onDigestFinished?.(sessionId, outcome);
      // Continuing the call (or quitting) during the digest skips both Stage B
      // refinement and the recap: the reopened call must not get the old
      // part's refinement or recap.
      if (controller.signal.aborted || this.quitting) return;
      // Stage B refinement runs after the digest and before the recap, so the
      // recap reads the refined labels. The digest stays registered as in
      // flight through this await, so continuing the call aborts this same
      // controller and skips the recap below.
      await this.deps.diarizationRefinement?.refineBeforeRecap(sessionId).catch(() => {});
      if (controller.signal.aborted || this.quitting) return;
    } finally {
      // Released only here, after Stage B, right before the recap.
      this.inFlightDigests.delete(sessionId);
      this.digestControllers.delete(controller);
      if (this.digestControllersBySession.get(sessionId) === controller) {
        this.digestControllersBySession.delete(sessionId);
      }
    }
    if (controller.signal.aborted || this.quitting) return;
    // The recap follows its digest and Stage B on this runner (a sequential
    // re-digest waits for it too). It only runs when its own mark says `pending`.
    await this.deps.callRecap?.runAfterDigest(sessionId);
    this.deps.onSessionFinalized?.(sessionId);
  }

  /** Whether this call's digest is running now; the recap's resume scan leaves such a call to `runAfterDigest`. */
  isDigestInFlight(sessionId: string): boolean {
    return this.inFlightDigests.has(sessionId);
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
    const localDeviceId = this.deps.getOwnerDeviceId?.();
    const resumed: string[] = [];
    for (const summary of sessions) {
      // Synced from another Mac: that Mac owns its digest/recap lifecycle, so
      // this Mac must not re-run a pending mark and double-charge the model.
      if (localDeviceId && summary.ownerDeviceId && summary.ownerDeviceId !== localDeviceId) {
        continue;
      }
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
  async redigestFailedSessions(
    allow?: (sessionId: string, startedAt: number) => boolean,
  ): Promise<string[]> {
    const sessions = await listSessions(this.deps.sessionsRoot);
    const localDeviceId = this.deps.getOwnerDeviceId?.();
    const queued = sessions
      .filter(
        (summary) =>
          digestAwaitsRetry(summary.digest) &&
          !(localDeviceId && summary.ownerDeviceId && summary.ownerDeviceId !== localDeviceId),
      )
      // Asked last: a session this Mac skips must not be checked against its free sessions.
      .filter((summary) => allow?.(summary.sessionId, summary.startedAt) ?? true)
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
  async resummarize(
    sessionIds: readonly string[],
    allow?: (sessionId: string, startedAt: number) => boolean,
  ): Promise<string[]> {
    const wanted = new Set(sessionIds.filter((id) => isValidSessionId(id)));
    const sessions = await listSessions(this.deps.sessionsRoot);
    const localDeviceId = this.deps.getOwnerDeviceId?.();
    const queued: string[] = [];
    for (const summary of sessions) {
      if (!wanted.has(summary.sessionId)) continue;
      if (this.inFlightDigests.has(summary.sessionId)) continue;
      // A retry belongs to the Mac that owns the session, so it is not paid for twice.
      if (localDeviceId && summary.ownerDeviceId && summary.ownerDeviceId !== localDeviceId) {
        continue;
      }
      const needsRetry = digestAwaitsRetry(summary.digest);
      const missingFile =
        summary.digest.status === "complete" &&
        (await readSessionDigest(this.deps.sessionsRoot, summary.sessionId)) === null;
      if (!needsRetry && !missingFile) continue;
      if (allow && !allow(summary.sessionId, summary.startedAt)) continue;
      queued.push(summary.sessionId);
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
  bindCurrentSession(): {
    eventLog: SessionEventLog;
    getSessionDir: () => string | null;
    session: { sessionId: string; startedAt: number } | null;
  } {
    const sessionId = this.current?.sessionId ?? null;
    const startedAt = this.current?.startedAt ?? null;
    const isStillCurrent = (): boolean =>
      sessionId !== null && this.current?.sessionId === sessionId;
    return {
      session: sessionId !== null && startedAt !== null ? { sessionId, startedAt } : null,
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
