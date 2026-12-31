/**
 * Session = folder (D26 / `docs/execution-plan.md` Phase 9): each session
 * lives in its own directory, holding `session.json` (metadata, written
 * atomically and rarely — {@link closeSession}/{@link updateSessionMetadata}
 * are the only writers, mirroring `atomic-file.ts`'s own write-then-rename
 * discipline via `writeAtomicRevisioned`), `events.jsonl` (the thread,
 * append-only — `event-log.ts`'s existing writer/reader, unchanged, just
 * rooted under this session's own folder instead of Phase 7's single
 * placeholder file), and `transcript.md` (derived, readable, regenerated on
 * every close — see `transcript-md.ts`'s own doc comment: nothing ever reads
 * it back as a source of truth for anything).
 *
 * This module replaces Phase 7's placeholder single fixed-path event log
 * (`apps/desktop/src/main/thread/session-event-log.ts`'s own doc comment
 * named this exact module as its Phase 9 successor) with the real,
 * per-session layout D26 describes. `apps/desktop`'s `SessionManager`
 * (`src/main/session/session-manager.ts`) is the one caller that composes
 * this together with a live session lifecycle; this module itself is pure
 * filesystem plumbing with no Electron dependency and no notion of "the
 * current session" — that concept belongs one layer up.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { readRevisioned, RevisionMismatchError, writeAtomicRevisioned } from "./atomic-file";
import { isValidMeetingSlug, meetingDocumentPath } from "./meeting-slug";
import { createEventLogWriter, readEventLog } from "./event-log";
import {
  sessionParts,
  type PartEndReason,
  type SessionEvent,
  type SessionPart,
} from "./session-context";
import type { CallRecapState } from "./call-recap";
import type { SessionSpeakers } from "./speakers";
import { renderTranscriptMarkdown } from "./transcript-md";

export const SESSION_METADATA_FILENAME = "session.json";
export const SESSION_EVENTS_FILENAME = "events.jsonl";
export const SESSION_TRANSCRIPT_FILENAME = "transcript.md";
/** The call's own summary, kept whole beside its events (the profile's `history.md` is trimmed for the prompt; this copy is the call's record). Named as in `docs/specs/2026-10-16-meeting-threads-design.md` §5. */
export const SESSION_DIGEST_FILENAME = "digest.md";

/**
 * `not-started`: the session is still open (never closed) — never eligible
 * for a digest attempt. `pending`: marked explicitly at close, before any
 * model call starts (D24) — this is the mark a crash mid-digest leaves
 * behind, and exactly what `bootstrap()`'s resume-on-launch scan looks for.
 * `complete`: a real summary was appended to the profile's `history.md`.
 * `refused`: the confidential hard stop (N6/D13, reused via
 * `reasoning-session.ts`) refused this profile's digest — terminal, and
 * deliberately *not* folded into `failed`'s attempt-cap accounting, since it
 * is an instant, no-cost, no-network decision that will refuse identically
 * on every retry until Phase 11 exists; see `digest.ts`'s own doc comment
 * and the Phase 9 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) for the full reasoning. `failed`:
 * the attempt cap (D24: 3) was reached on a genuine (non-refusal) error —
 * terminal for the automatic resume path, but not for a manual retry
 * (`SessionManager.generateDigest`, D24's own "Generate summary" button).
 */
export const DIGEST_STATUSES = ["not-started", "pending", "complete", "refused", "failed"] as const;
export type DigestStatus = (typeof DIGEST_STATUSES)[number];

export interface SessionDigestState {
  status: DigestStatus;
  /** How many real digest attempts have actually started (an instant `refused` decision still counts as one attempt at the mark, but never re-runs — see `DigestStatus`'s own doc). */
  attempts: number;
  lastError?: string;
  completedAt?: number;
}

export {
  DEFAULT_SESSION_KIND,
  SESSION_KINDS,
  isSessionKind,
  sessionKindOf,
  type SessionKind,
} from "./session-kind";

export interface SessionMetadata {
  sessionId: string;
  /** The profile this session's digest is appended to on close (D17's own post-session loop) — every session belongs to exactly one profile. */
  profileSlug: string;
  startedAt: number;
  /** `null` while the session is still open. */
  endedAt: number | null;
  /** Opaque per-session settings; the app validates them on read. Absent on sessions written before this field existed. */
  settings?: Record<string, unknown>;
  /** The thread (meeting folder slug) this call belongs to; absent or `null` = "Not in a thread". The single source of membership (ADR-0050). Absent on sessions written before this field existed. */
  meetingSlug?: string | null;
  /**
   * `true` when the profile was confidential at session start. The digest
   * reads it alongside the profile's current flag, so un-marking the profile
   * later never sends this session's transcript to a cloud vendor (ADR-0019).
   * Absent on sessions written before this field existed, and when false.
   */
  confidential?: boolean;
  /**
   * The call's parts (ADR-0083), written from the first resume on. Absent =
   * one part spanning `startedAt`..`endedAt`; read through `sessionParts`.
   */
  parts?: SessionPart[];
  digest: SessionDigestState;
  /**
   * The structured call recap (ADR-0082, `call-recap.ts`): its state and the
   * newest version under `recaps/`. Absent on sessions written before
   * recaps existed, which reads as `not-started`.
   */
  recap?: CallRecapState;
  /**
   * The Cloud Sync device that owns this session's digest/recap lifecycle.
   * Stamped at close by that Mac; another Mac syncing this session must not
   * resume its pending digest or recap (invariant: no duplicate model runs).
   */
  ownerDeviceId?: string;
}

export type SessionSummary = SessionMetadata;

function initialDigestState(): SessionDigestState {
  return { status: "not-started", attempts: 0 };
}

export function sessionDir(sessionsRoot: string, sessionId: string): string {
  return join(sessionsRoot, sessionId);
}

function metadataPath(sessionsRoot: string, sessionId: string): string {
  return join(sessionDir(sessionsRoot, sessionId), SESSION_METADATA_FILENAME);
}

function eventsPath(sessionsRoot: string, sessionId: string): string {
  return join(sessionDir(sessionsRoot, sessionId), SESSION_EVENTS_FILENAME);
}

function digestPath(sessionsRoot: string, sessionId: string): string {
  return join(sessionDir(sessionsRoot, sessionId), SESSION_DIGEST_FILENAME);
}

function transcriptPath(sessionsRoot: string, sessionId: string): string {
  return join(sessionDir(sessionsRoot, sessionId), SESSION_TRANSCRIPT_FILENAME);
}

/**
 * A sortable, filesystem-safe, collision-resistant id: the session's own
 * start time (ISO 8601, `:`/`.` replaced with `-` so it is a valid path
 * segment on every supported OS) plus a random token — mirrors
 * `screenshot-ref.ts`'s own `buildScreenshotFilename` reasoning (timestamp
 * plus caller-supplied randomness keeps this module dependency-free and
 * deterministic for tests; the caller owns `node:crypto`).
 */
export function generateSessionId(startedAt: number, randomToken?: string): string {
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, "-");
  const token = randomToken ?? randomBytes(4).toString("hex");
  return `${stamp}-${token}`;
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "ENOENT"
  );
}

export interface CreateSessionInput {
  profileSlug: string;
  startedAt?: number;
  /** Injectable for deterministic tests; a real caller always omits this and gets a fresh {@link generateSessionId}. */
  sessionId?: string;
  /** Opaque per-session settings; the app validates them on read. Absent on sessions written before this field existed. */
  settings?: Record<string, unknown>;
  /** Recorded as `true` only; see {@link SessionMetadata.confidential}. */
  confidential?: boolean;
  /** The Mac that created this session; see {@link SessionMetadata.ownerDeviceId}. */
  ownerDeviceId?: string;
}

export interface SessionHandle {
  sessionId: string;
  metadata: SessionMetadata;
}

/** Creates a new session folder and writes its initial metadata (write-then-rename via `writeAtomicRevisioned`, expectedRevision `null` — the create case). `events.jsonl` is created lazily by the first append, matching `event-log.ts`'s own established behaviour. */
export async function createSession(
  sessionsRoot: string,
  input: CreateSessionInput,
): Promise<SessionHandle> {
  const startedAt = input.startedAt ?? Date.now();
  const sessionId = input.sessionId ?? generateSessionId(startedAt);
  const metadata: SessionMetadata = {
    sessionId,
    profileSlug: input.profileSlug,
    startedAt,
    endedAt: null,
    ...(input.settings ? { settings: input.settings } : {}),
    ...(input.confidential === true ? { confidential: true } : {}),
    ...(input.ownerDeviceId ? { ownerDeviceId: input.ownerDeviceId } : {}),
    digest: initialDigestState(),
  };

  await mkdir(sessionDir(sessionsRoot, sessionId), { recursive: true });
  await writeAtomicRevisioned(
    metadataPath(sessionsRoot, sessionId),
    `${JSON.stringify(metadata, null, 2)}\n`,
    null,
  );

  return { sessionId, metadata };
}

export async function appendSessionEvent(
  sessionsRoot: string,
  sessionId: string,
  event: SessionEvent,
): Promise<void> {
  await createEventLogWriter(eventsPath(sessionsRoot, sessionId)).append(event);
}

export async function readSessionEvents(
  sessionsRoot: string,
  sessionId: string,
): Promise<SessionEvent[]> {
  return (await readEventLog(eventsPath(sessionsRoot, sessionId))).events;
}

export async function readSessionMetadata(
  sessionsRoot: string,
  sessionId: string,
): Promise<SessionMetadata | null> {
  const revisioned = await readRevisioned(metadataPath(sessionsRoot, sessionId));
  if (!revisioned) return null;
  return JSON.parse(revisioned.content) as SessionMetadata;
}

async function readMetadataRevisioned(
  sessionsRoot: string,
  sessionId: string,
): Promise<{ metadata: SessionMetadata; revision: string } | null> {
  const revisioned = await readRevisioned(metadataPath(sessionsRoot, sessionId));
  if (!revisioned) return null;
  return {
    metadata: JSON.parse(revisioned.content) as SessionMetadata,
    revision: revisioned.revision,
  };
}

const MAX_METADATA_WRITE_RETRIES = 3;

/**
 * Read-modify-write with a small retry loop against a revision conflict.
 * `atomic-file.ts` documents its optimistic-concurrency model as expecting a
 * single local writer besides the user's own editor; `session.json` has no
 * user-facing editor at all, so in practice this app is the only writer —
 * the retry loop is defensive robustness, not a real concurrency
 * requirement, matching the same "accepted, not overlooked" discipline
 * `profile.ts`'s own revisioned writes use. `mutate` may throw to reject an
 * update outright (e.g. {@link closeSession}'s "already closed" guard) — the
 * throw propagates immediately, before the retryable write is attempted.
 */
export async function updateSessionMetadata(
  sessionsRoot: string,
  sessionId: string,
  mutate: (current: SessionMetadata) => SessionMetadata,
): Promise<SessionMetadata> {
  for (let attempt = 0; attempt < MAX_METADATA_WRITE_RETRIES; attempt += 1) {
    const current = await readMetadataRevisioned(sessionsRoot, sessionId);
    if (!current) {
      throw new Error(`session-store: no session found at ${JSON.stringify(sessionId)}`);
    }
    const next = mutate(current.metadata);
    try {
      await writeAtomicRevisioned(
        metadataPath(sessionsRoot, sessionId),
        `${JSON.stringify(next, null, 2)}\n`,
        current.revision,
      );
      return next;
    } catch (error) {
      if (error instanceof RevisionMismatchError && attempt < MAX_METADATA_WRITE_RETRIES - 1) {
        continue;
      }
      throw error;
    }
  }
  /* c8 ignore next -- unreachable: the loop above always returns or throws */
  throw new Error("session-store: unreachable");
}

async function writeTranscriptFile(
  sessionsRoot: string,
  sessionId: string,
  transcript: string,
): Promise<void> {
  const filePath = transcriptPath(sessionsRoot, sessionId);
  await mkdir(dirname(filePath), { recursive: true });
  // Write-then-rename, matching every other durable write in this codebase
  // (`atomic-file.ts`) — even though transcript.md is a purely derived
  // convenience artifact nothing ever reads back, there is no reason to
  // leave a torn copy on disk if a crash lands mid-write.
  const tmpPath = `${filePath}.tmp-${randomBytes(6).toString("hex")}`;
  await writeFile(tmpPath, transcript, "utf8");
  await rename(tmpPath, filePath);
}

export interface CloseSessionResult {
  metadata: SessionMetadata;
  transcript: string;
}

/**
 * Ends a session (D26/D24): stamps `endedAt`, marks the digest `pending`
 * (before any model call ever starts — the mark a crash mid-digest leaves
 * behind for `bootstrap()`'s resume scan to find), and regenerates+writes
 * `transcript.md` from the real event log — always derived, never read back
 * (`transcript-md.ts`). All of this is real, fast, local I/O; it never waits
 * on a model call. The caller (`SessionManager.closeSession`) is what fires
 * the actual digest detached, after this resolves.
 *
 * Guards against closing an already-closed session — closing twice would
 * otherwise silently reset a completed digest's status back to `pending`.
 */
export async function closeSession(
  sessionsRoot: string,
  sessionId: string,
  endedAt: number = Date.now(),
  endReason?: PartEndReason,
  ownerDeviceId?: string,
  speakers?: SessionSpeakers | null,
): Promise<CloseSessionResult> {
  const metadata = await updateSessionMetadata(sessionsRoot, sessionId, (current) => {
    if (current.endedAt !== null) {
      throw new Error(`session-store: session ${JSON.stringify(sessionId)} is already closed`);
    }
    // A resumed call (ADR-0083) stamps its open part too, and its digest
    // starts a fresh cycle: the summary is rewritten over every part, so the
    // earlier part's attempts say nothing about this one.
    const resumed = current.parts !== undefined && current.parts.length > 1;
    return {
      ...current,
      endedAt,
      ...(ownerDeviceId ? { ownerDeviceId } : {}),
      ...(current.parts
        ? {
            parts: current.parts.map((part) =>
              part.endedAt === null
                ? { ...part, endedAt, ...(endReason ? { endReason } : {}) }
                : part,
            ),
          }
        : {}),
      digest: resumed
        ? { status: "pending", attempts: 0 }
        : { ...current.digest, status: "pending" },
    };
  });

  const events = await readSessionEvents(sessionsRoot, sessionId);
  const transcript = renderTranscriptMarkdown(metadata, events, speakers);
  await writeTranscriptFile(sessionsRoot, sessionId, transcript);

  return { metadata, transcript };
}

/**
 * Opens the next part of a closed call (ADR-0083): `endedAt` back to `null`,
 * a new open part appended, and a `part` event in the log at `now` so every
 * projection can mark where it begins. The digest state is left as it is;
 * the next {@link closeSession} re-runs it over the whole call. The limits
 * (how long after, how many parts, how much audio) are the caller's to
 * check: this module knows nothing about audio.
 */
export async function continueSession(
  sessionsRoot: string,
  sessionId: string,
  now: number = Date.now(),
): Promise<SessionMetadata> {
  let partIndex = 0;
  const metadata = await updateSessionMetadata(sessionsRoot, sessionId, (current) => {
    if (current.endedAt === null) {
      throw new Error(`session-store: session ${JSON.stringify(sessionId)} is still open`);
    }
    const parts = sessionParts(current);
    partIndex = parts.length;
    return {
      ...current,
      endedAt: null,
      parts: [...parts, { index: partIndex, startedAt: now, endedAt: null }],
    };
  });
  await appendSessionEvent(sessionsRoot, sessionId, { kind: "part", t: now, index: partIndex });
  return metadata;
}

/** D24's own "Generate summary" manual retry: resets a terminal (`failed`/`refused`) digest back to a fresh `pending` cycle (attempts reset to 0) — a deliberate user action, never done automatically by the resume scan. */
export async function resetSessionDigestForRetry(
  sessionsRoot: string,
  sessionId: string,
): Promise<SessionMetadata> {
  return updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
    ...current,
    digest: { status: "pending", attempts: 0 },
  }));
}

/** Every stored session's metadata, newest first — the History view's own list, and `bootstrap()`'s resume-scan source. A directory with no readable `session.json` is skipped, not thrown on (mirrors `profile.ts`'s `listProfiles`). */
export async function listSessions(sessionsRoot: string): Promise<SessionSummary[]> {
  let entries;
  try {
    entries = await readdir(sessionsRoot, { withFileTypes: true });
  } catch (error) {
    if (isEnoent(error)) return [];
    throw error;
  }

  const summaries: SessionSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidSessionId(entry.name)) continue;
    const metadata = await readSessionMetadata(sessionsRoot, entry.name);
    if (!metadata) continue;
    summaries.push(metadata);
  }

  summaries.sort((a, b) => b.startedAt - a.startedAt);
  return summaries;
}

/** Regenerates `transcript.md` on demand from the real event log — exposed directly so a caller (e.g. a "re-render transcript" action) never has to duplicate `closeSession`'s own derivation logic. Safe to call on an open or closed session alike. */
export async function regenerateTranscript(
  sessionsRoot: string,
  sessionId: string,
  speakers?: SessionSpeakers | null,
): Promise<string> {
  const metadata = await readSessionMetadata(sessionsRoot, sessionId);
  if (!metadata) {
    throw new Error(`session-store: no session found at ${JSON.stringify(sessionId)}`);
  }
  const events = await readSessionEvents(sessionsRoot, sessionId);
  const transcript = renderTranscriptMarkdown(metadata, events, speakers);
  await writeTranscriptFile(sessionsRoot, sessionId, transcript);
  return transcript;
}

/** Reads the regenerated `transcript.md` back for display (e.g. a "raw transcript" export/preview) — `null` if the session or the file does not exist. Never treated as a source of truth for anything the app decides on; see the module doc. */
export async function readTranscript(
  sessionsRoot: string,
  sessionId: string,
): Promise<string | null> {
  try {
    return await readFile(transcriptPath(sessionsRoot, sessionId), "utf8");
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
  }
}

/** Writes the call's summary to its own folder, write-then-rename like every durable write here. */
export async function writeSessionDigest(
  sessionsRoot: string,
  sessionId: string,
  text: string,
): Promise<void> {
  const filePath = digestPath(sessionsRoot, sessionId);
  await mkdir(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${randomBytes(6).toString("hex")}`;
  await writeFile(tmpPath, text, "utf8");
  await rename(tmpPath, filePath);
}

/** The call's own summary, or `null` when none was written (no digest yet, a failed or refused one, or a call summarized before this file existed). */
export async function readSessionDigest(
  sessionsRoot: string,
  sessionId: string,
): Promise<string | null> {
  try {
    return await readFile(digestPath(sessionsRoot, sessionId), "utf8");
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
  }
}

/** Guarded delete of a whole session folder — mirrors `profile.ts`'s `deleteProfile` guard exactly (no bare call can bypass confirmation). Not part of this phase's own deliverables, but a session folder is real, user-owned data on disk and this codebase's established convention never leaves that unguarded once a delete path exists at all. */
export async function deleteSession(
  sessionsRoot: string,
  sessionId: string,
  options: { confirmed: boolean },
): Promise<void> {
  if (!options.confirmed) {
    throw new Error(
      "session-store: deleteSession requires explicit confirmation (confirmed: true)",
    );
  }
  await rm(sessionDir(sessionsRoot, sessionId), { recursive: true, force: false });
}

// Session ids are generated (ISO stamp + hex token) or test-injected; accept one
// plain path segment and reject anything that could leave `sessionsRoot`.
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function isValidSessionId(value: unknown): value is string {
  return typeof value === "string" && SESSION_ID_PATTERN.test(value);
}

/**
 * Sets `meetingSlug` on each session (`null` = not in a thread). One field on
 * the session means one session can never be in two threads. Everything is
 * validated before the first write: every id is a plain segment and an
 * existing session, and a non-null target must be an existing meeting — so a
 * bad id never leaves the batch half applied for a validation reason.
 */
export async function assignSessionsToMeeting(
  sessionsRoot: string,
  meetingsRoot: string,
  sessionIds: readonly string[],
  meetingSlug: string | null,
): Promise<SessionMetadata[]> {
  if (meetingSlug !== null) {
    if (!isValidMeetingSlug(meetingSlug)) {
      throw new Error(`session-store: invalid meeting slug: ${JSON.stringify(meetingSlug)}`);
    }
    if (!(await readRevisioned(meetingDocumentPath(meetingsRoot, meetingSlug)))) {
      throw new Error(`session-store: no meeting found at slug ${JSON.stringify(meetingSlug)}`);
    }
  }
  const unique = [...new Set(sessionIds)];
  for (const sessionId of unique) {
    if (!isValidSessionId(sessionId)) {
      throw new Error(`session-store: invalid session id: ${JSON.stringify(sessionId)}`);
    }
    if (!(await readRevisioned(metadataPath(sessionsRoot, sessionId)))) {
      throw new Error(`session-store: no session found at ${JSON.stringify(sessionId)}`);
    }
  }
  const updated: SessionMetadata[] = [];
  for (const sessionId of unique) {
    updated.push(
      await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
        ...current,
        meetingSlug,
      })),
    );
  }
  return updated;
}
