/**
 * The post-session summary loop (D17, D24; `docs/execution-plan.md` Phase
 * 9). `09-reimplementation-reference.md` §7, verbatim:
 *
 * ```
 * session ends -> transcript on disk -> digest (10-15 lines) -> appended to the profile's history.md
 *             -> the next session with that profile loads it as one more note
 * ```
 *
 * {@link runSessionDigest} is the whole loop: read a closed session's
 * events, send a summarisation prompt through Phase 8's provider port
 * (`provider-port.ts` — the exact same seam an Ask uses), and append the
 * result to the profile's `history.md` (`profile.ts`), trimmed to the last N
 * entries (D17: N=20 by default) so the cached stable prefix
 * (`payload.ts`'s `assembleStablePrefix`) cannot grow without bound.
 *
 * **The confidential hard stop is reused, not re-derived.** `resolveProvider`'s
 * *core* — `resolveProviderWithMode`, one layer down in
 * `apps/desktop/src/main/index.ts` — is deliberately the exact same core
 * `apps/desktop/src/main/ai/ask-session.ts` already calls, and in the real
 * app it is wired to the exact same `resolveReasoningProvider` an Ask
 * uses — so a confidential profile's digest is refused by the identical
 * `resolveReasoningAccess` gate (`confidential-policy.ts`), for the
 * identical reason, with zero new confidential-checking logic in this file.
 * See the Phase 9 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) for the isolated test proving this.
 * `resolveProvider`'s own outer shape is *not* identical to Ask's, on
 * purpose: it takes this call's `sessionId` as an explicit first argument
 * (see the field's own doc below) so it can resolve the reasoning mode a
 * confidential check even runs against from the digested session's own
 * recorded settings, never the live session's and never the global default
 * alone — `apps/desktop`'s `buildDigestProviderResolver`
 * (`session-manager.ts`) has the full account of why.
 *
 * **The pending-mark / attempt-cap mechanism (D24)** lives in
 * `session-store.ts`'s `SessionDigestState` — this module only ever
 * transitions it via `updateSessionMetadata`, never invents a second
 * "still owes a summary" signal. D24's own reasoning, verbatim: "deducing it
 * would sweep up the entire back catalogue... spend a model call on each one
 * without being asked." A session's digest is only ever attempted because
 * its `session.json` explicitly says so.
 */

import { RevisionMismatchError } from "./atomic-file";
import { scrubApiKeys } from "./api-key-scrub";
import { readHistory, readProfileDocument, writeHistory } from "./profile";
import { collectProviderResponse, ProviderCancelledError } from "./provider-port";
import { withDeadlines, type DeadlineKind } from "./stream-deadlines";
import type { ReasoningSessionResult } from "./reasoning-session";
import { formatSpeakerPromptLabel, resolveSessionSpeakers, type SessionSpeakers } from "./speakers";
import {
  gapSeconds,
  gapSpeaker,
  isGapEvent,
  isPartEvent,
  isSpeechEvent,
  type SessionEvent,
} from "./session-context";
import {
  DIGEST_STATUSES,
  type SessionDigestState,
  readSessionEvents,
  readSessionMetadata,
  updateSessionMetadata,
  writeSessionDigest,
} from "./session-store";

/**
 * How long a digest may wait for its first word and for the whole summary
 * (spec D10). Provisional — equal to Explain's (`apps/desktop`'s
 * `EXPLAIN_FIRST_CHUNK_TIMEOUT_MS` / `ASK_OVERALL_TIMEOUT_MS`) — until the
 * thinking-models spec sets the digest's own budget.
 */
export const DIGEST_FIRST_CHUNK_TIMEOUT_MS = 60_000;
export const DIGEST_OVERALL_TIMEOUT_MS = 120_000;
/** The recorded failure for a digest the model never finished in time. */
export const DIGEST_TIMEOUT_MESSAGE = "digest: the model did not respond in time.";
/** The recorded failure for a digest stopped by its caller (app quit). */
export const DIGEST_CANCELLED_MESSAGE = "digest: cancelled before the model finished.";

/** The recorded failure for an at-cap digest a previous run left `pending` with nothing running (quit or crash mid last attempt). */
export const DIGEST_INTERRUPTED_MESSAGE = "digest: interrupted before it finished.";

/** D24: "After three failed attempts it stops retrying, so one broken session cannot retry on every launch for ever." */
export const DIGEST_MAX_ATTEMPTS = 3;
/** D17: "`history.md` is trimmed to the last N entries (N=20) so the cached prefix cannot grow without bound." Configurable — see {@link RunDigestDeps.historyTrimEntries}. */
export const DEFAULT_HISTORY_TRIM_ENTRIES = 20;

export const DIGEST_INSTRUCTIONS = `You are producing a short post-session summary for a memory-assistant profile's history.

Write only what was actually said in the transcript below. Use these sections, in this order, and omit any section that has nothing to report:

## Agreements
## Open items
## Names and roles
## Figures and dates

Do not invent or infer anything the transcript does not say. Keep the whole summary to 10-15 lines.`;

/**
 * Speech, echo-excluded, plus one line per transcript gap (ADR-0037) — the
 * model's own input for the digest. Deliberately separate from
 * `transcript-md.ts`'s full, human-facing rendering (which includes
 * screenshots/asks/checklist entries the digest prompt has no use for). A gap
 * is in it so the summary does not read across a hole as if nobody spoke.
 */
export function buildDigestTranscript(
  events: readonly SessionEvent[],
  speakers?: SessionSpeakers | null,
): string {
  const resolved = resolveSessionSpeakers(events, speakers);
  const lines = [...events]
    .sort((a, b) => a.t - b.t)
    .flatMap((event) => {
      if (isGapEvent(event)) {
        return [`[gap: ${gapSeconds(event)} s of ${gapSpeaker(event)} not transcribed]`];
      }
      // A resumed call (ADR-0083): the model reads where the next part begins.
      if (isPartEvent(event)) return [`[part ${event.index + 1}: the call resumed]`];
      if (isSpeechEvent(event) && !event.echo) {
        return [`${formatSpeakerPromptLabel(resolved.voiceOf(event))}: ${event.text}`];
      }
      return [];
    });
  return lines.length > 0 ? lines.join("\n") : "(no speech was captured in this session)";
}

export interface DigestProfileForProvider {
  slug: string;
  confidential: boolean;
  model?: string | null;
}

export interface RunDigestDeps {
  sessionsRoot: string;
  profilesRoot: string;
  /**
   * Reuses Phase 8's own gate — see the module doc. `apps/desktop` wires
   * this to `resolveReasoningProvider`; tests inject a fake, or the real
   * `createReasoningProvider` directly to prove genuine reuse.
   *
   * Takes the `sessionId` being digested as its own first argument — this
   * function always passes the exact same `sessionId` it was called with
   * (never a different, currently-live one) so the resolver on the other
   * end (`apps/desktop`'s `buildDigestProviderResolver`) can look up *this*
   * session's own recorded reasoning mode instead of resolving against the
   * global default regardless of what the session actually ran with.
   */
  resolveProvider: (
    sessionId: string,
    profile: DigestProfileForProvider,
  ) => Promise<ReasoningSessionResult>;
  /** D17's N — defaults to {@link DEFAULT_HISTORY_TRIM_ENTRIES}. */
  historyTrimEntries?: number;
  /** Testability only — defaults to `Date.now`. */
  now?: () => number;
  /** Aborted when the app quits; ends the provider call at once (spec D10). */
  signal?: AbortSignal;
  /** Defaults to {@link DIGEST_FIRST_CHUNK_TIMEOUT_MS} / {@link DIGEST_OVERALL_TIMEOUT_MS}; tests inject milliseconds. */
  deadlines?: { firstChunkMs: number; overallMs: number };
  /** Reads the session's `speakers.json` sidecar; a failure falls back to no speaker metadata. */
  loadSpeakers?: (sessionId: string) => Promise<SessionSpeakers | null>;
}

export type DigestRunOutcome =
  | { kind: "complete"; summary: string }
  | { kind: "refused"; reason: string }
  | { kind: "error"; message: string }
  | {
      kind: "skipped";
      reason: "not-found" | "already-complete" | "already-refused" | "cap-reached";
    };

/**
 * Runs one digest attempt for a closed session. Safe to call repeatedly:
 * a session already `complete` or `refused` is skipped outright (no wasted
 * call), and one at/over the attempt cap is skipped too — see
 * `DigestRunOutcome`'s `skipped` cases. The attempt counter and `pending`
 * mark are updated *before* the provider call starts (D24) so a crash
 * mid-call leaves exactly the state `SessionManager.resumePendingDigests`
 * (`apps/desktop`) knows how to pick back up, and a completed digest is
 * never re-submitted (no double charge).
 */
export async function runSessionDigest(
  sessionId: string,
  deps: RunDigestDeps,
): Promise<DigestRunOutcome> {
  const metadata = await readSessionMetadata(deps.sessionsRoot, sessionId);
  if (!metadata) return { kind: "skipped", reason: "not-found" };
  if (metadata.digest.status === "complete") return { kind: "skipped", reason: "already-complete" };
  if (metadata.digest.status === "refused") return { kind: "skipped", reason: "already-refused" };
  if (metadata.digest.attempts >= DIGEST_MAX_ATTEMPTS) {
    return { kind: "skipped", reason: "cap-reached" };
  }

  // The attempt mark drops any `lastError` a previous attempt recorded: while
  // this attempt runs, `pending` with no error is the honest state (History
  // badges it "Summarizing…"), and `pending` *with* an error means exactly
  // "a previous attempt failed and nothing is running" — the one
  // distinction the History badge and its retry button are built on.
  // `recordAttemptFailure` below writes this attempt's own error if it fails.
  await updateSessionMetadata(deps.sessionsRoot, sessionId, (current) => ({
    ...current,
    digest: { status: "pending", attempts: current.digest.attempts + 1 },
  }));

  const profileDoc = await readProfileDocument(deps.profilesRoot, metadata.profileSlug);
  if (!profileDoc) {
    const message = `digest: no profile found at slug ${JSON.stringify(metadata.profileSlug)}.`;
    await recordAttemptFailure(deps, sessionId, message);
    return { kind: "error", message };
  }

  let result: ReasoningSessionResult;
  try {
    // The session's own recorded mark counts as much as the profile's current
    // flag: a profile un-marked after the call must not send a transcript
    // recorded as confidential to a cloud vendor.
    result = await deps.resolveProvider(sessionId, {
      slug: metadata.profileSlug,
      confidential: profileDoc.confidential || metadata.confidential === true,
      model: profileDoc.model,
    });
  } catch (error) {
    // A resolver that throws is a genuine failure of this attempt: record it
    // rather than leaving `pending` with no error behind.
    const message = scrubApiKeys(error instanceof Error ? error.message : String(error));
    await recordAttemptFailure(deps, sessionId, message);
    return { kind: "error", message };
  }

  if (!result.ok) {
    // The exact same refusal Ask would get for this profile, right now, for
    // the same reason (N6/D13) — see the module doc. Terminal: `refused`
    // never auto-retries (it would refuse identically every time until
    // Phase 11 exists), unlike `failed`'s attempt-cap accounting above.
    await updateSessionMetadata(deps.sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { ...current.digest, status: "refused", lastError: result.reason },
    }));
    return { kind: "refused", reason: result.reason };
  }

  let summary: string;
  // A run of its own, aborted by the caller's signal or by a deadline, so the
  // provider call can neither hang nor outlive the app (spec D10).
  const run = new AbortController();
  const onCallerAbort = (): void => run.abort();
  if (deps.signal?.aborted) run.abort();
  else deps.signal?.addEventListener("abort", onCallerAbort, { once: true });
  let timedOut: DeadlineKind | null = null;
  try {
    const events = await readSessionEvents(deps.sessionsRoot, sessionId);
    const speakers = deps.loadSpeakers
      ? await deps.loadSpeakers(sessionId).catch(() => null)
      : null;
    const transcript = buildDigestTranscript(events, speakers);
    const deadlines = deps.deadlines ?? {
      firstChunkMs: DIGEST_FIRST_CHUNK_TIMEOUT_MS,
      overallMs: DIGEST_OVERALL_TIMEOUT_MS,
    };
    const collected = await collectProviderResponse(
      withDeadlines(
        result.port.sendToProvider(
          {
            model: result.modelId,
            systemPrompt: DIGEST_INSTRUCTIONS,
            messages: [{ role: "user", content: `## Transcript\n${transcript}` }],
            reasoningEffort: result.effortFor?.("digest"),
            traceId: sessionId,
          },
          run.signal,
        ),
        {
          ...deadlines,
          signal: run.signal,
          onTimeout: (kind) => {
            timedOut = kind;
            run.abort();
          },
        },
      ),
      { signal: run.signal },
    );
    summary = collected.text.trim();
    if (summary.length === 0) {
      throw new Error("digest: the model returned an empty summary.");
    }
  } catch (error) {
    // A vendor's text can echo part of a rejected key; it is recorded on
    // `session.json` and shown in History, so it is scrubbed first.
    const message =
      error instanceof ProviderCancelledError
        ? timedOut !== null
          ? DIGEST_TIMEOUT_MESSAGE
          : DIGEST_CANCELLED_MESSAGE
        : scrubApiKeys(error instanceof Error ? error.message : String(error));
    // A caller's abort (app quit) is not a failure of the digest: give the
    // attempt back instead of spending one of D24's three.
    if (error instanceof ProviderCancelledError && timedOut === null) {
      await refundCancelledAttempt(deps, sessionId, metadata.digest);
    } else {
      await recordAttemptFailure(deps, sessionId, message);
    }
    return { kind: "error", message };
  } finally {
    deps.signal?.removeEventListener("abort", onCallerAbort);
    run.abort();
  }

  // The call's own copy first: `history.md` is trimmed to the last few
  // entries for the prompt, so it cannot be where History reads one call's
  // summary back from.
  await writeSessionDigest(deps.sessionsRoot, sessionId, summary);

  await appendDigestToHistory(
    deps.profilesRoot,
    metadata.profileSlug,
    summary,
    deps.historyTrimEntries ?? DEFAULT_HISTORY_TRIM_ENTRIES,
    deps.now?.() ?? Date.now(),
  );

  await updateSessionMetadata(deps.sessionsRoot, sessionId, (current) => ({
    ...current,
    digest: {
      status: "complete",
      attempts: current.digest.attempts,
      completedAt: deps.now?.() ?? Date.now(),
    },
  }));

  return { kind: "complete", summary };
}

/** After incrementing above, this attempt's own failure either leaves the mark `pending` (eligible for another resume) or flips it to the terminal `failed` once the cap is reached — D24's own "after three failed attempts it stops retrying." */
async function recordAttemptFailure(
  deps: RunDigestDeps,
  sessionId: string,
  message: string,
): Promise<void> {
  await updateSessionMetadata(deps.sessionsRoot, sessionId, (current) => ({
    ...current,
    digest: {
      ...current.digest,
      status: current.digest.attempts >= DIGEST_MAX_ATTEMPTS ? "failed" : "pending",
      lastError: message,
    },
  }));
}

/**
 * Owner decision (ADR-0019 amendment, 2026-10-13): cancelling an attempt —
 * the app quitting, never a deadline — must not consume one of D24's
 * attempts. The mark goes back to exactly what it was before the attempt
 * began (status, error and all), so the next launch or a manual retry sees
 * the digest as if this attempt never started. The counter is decremented
 * from the live value rather than overwritten, so it can never go below the
 * attempts that really happened.
 */
async function refundCancelledAttempt(
  deps: RunDigestDeps,
  sessionId: string,
  before: SessionDigestState,
): Promise<void> {
  await updateSessionMetadata(deps.sessionsRoot, sessionId, (current) => ({
    ...current,
    digest: {
      status: before.status,
      attempts: Math.max(0, current.digest.attempts - 1),
      ...(before.lastError !== undefined ? { lastError: before.lastError } : {}),
    },
  }));
}

// ---- history.md entry format --------------------------------------------
// A minimal, deterministic, round-trippable shape: one `## <ISO timestamp>`
// heading per digest, its body underneath. Parsing/serializing are pure and
// tested directly (`digest.test.ts`) so trimming (D17) is a plain array
// slice, never string surgery on the raw markdown.

export interface HistoryEntry {
  at: number;
  text: string;
}

// Deliberately strict — an ISO-8601 instant only, never "any '## ' line" —
// because a real digest's own body legitimately contains its own "## "
// sub-headings (`DIGEST_INSTRUCTIONS` above asks for "## Agreements",
// "## Open items", etc.). A loose heading match would misparse the digest's
// own content as a second entry boundary; requiring the exact timestamp
// shape this module itself always writes rules that out structurally.
const HISTORY_ENTRY_HEADING = /^## (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/;

export function parseHistoryEntries(content: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  let current: { at: number; lines: string[] } | null = null;

  const flush = (): void => {
    if (current) {
      const text = current.lines.join("\n").trim();
      if (text.length > 0) entries.push({ at: current.at, text });
    }
    current = null;
  };

  for (const rawLine of content.split("\n")) {
    const match = HISTORY_ENTRY_HEADING.exec(rawLine);
    if (match) {
      flush();
      const parsed = Date.parse(match[1]!);
      current = { at: Number.isFinite(parsed) ? parsed : 0, lines: [] };
    } else if (current) {
      current.lines.push(rawLine);
    }
    // Content before the first heading (e.g. a hand-written preamble) is
    // deliberately dropped by this parser — history.md's only managed shape
    // is a sequence of digest entries; see the module doc.
  }
  flush();

  return entries;
}

export function serializeHistoryEntries(entries: readonly HistoryEntry[]): string {
  if (entries.length === 0) return "";
  return `${entries
    .map((entry) => `## ${new Date(entry.at).toISOString()}\n\n${entry.text}\n`)
    .join("\n")}\n`;
}

const MAX_HISTORY_WRITE_RETRIES = 3;

/**
 * Appends one digest entry to `history.md` and trims to the last `maxEntries`
 * (D17) — a plain read-modify-write through `profile.ts`'s own revisioned
 * primitives, retried a few times against a genuine concurrent writer (the
 * profile editor's own autosave, unlike `session.json`'s single-writer
 * assumption — see `session-store.ts`'s `updateSessionMetadata` doc for the
 * contrast).
 */
export async function appendDigestToHistory(
  profilesRoot: string,
  slug: string,
  digestText: string,
  maxEntries: number,
  at: number = Date.now(),
): Promise<void> {
  for (let attempt = 0; attempt < MAX_HISTORY_WRITE_RETRIES; attempt += 1) {
    const current = await readHistory(profilesRoot, slug);
    const entries = parseHistoryEntries(current.content);
    entries.push({ at, text: digestText });
    const trimmed = entries.slice(-maxEntries);
    const serialized = serializeHistoryEntries(trimmed);
    try {
      await writeHistory(profilesRoot, slug, serialized, current.revision);
      return;
    } catch (error) {
      if (error instanceof RevisionMismatchError && attempt < MAX_HISTORY_WRITE_RETRIES - 1) {
        continue;
      }
      throw error;
    }
  }
}

// Re-exported so a caller that only imports from "digest" can still name
// every possible status (e.g. a UI badge's switch) without a second import.
export { DIGEST_STATUSES };
export type { DigestStatus, SessionDigestState } from "./session-store";
