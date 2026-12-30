import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  readRevisioned,
  RevisionMismatchError,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import {
  isValidSessionId,
  listSessions,
  sessionDir,
} from "@invisible-assistant/overlay-core/session-store";
import {
  emptySessionSpeakers,
  voiceChannel,
  type DiarizationStatus,
  type SessionSpeakers,
  type SpeakerLabelEntry,
} from "@invisible-assistant/overlay-core/speakers";
import {
  isVoiceId,
  type Speaker,
  type VoiceId,
} from "@invisible-assistant/overlay-core/session-context";
import { ipcMain } from "electron";
import {
  applySpeakerPatch,
  IPC_CHANNELS,
  SPEAKER_NAME_MAX_LENGTH,
  type SessionSpeakersPatch,
  type SpeakerSuggestionsRequest,
} from "@shared/types";

/** `sessions/<id>/speakers.json` (ADR-0096). */
export const SESSION_SPEAKERS_FILENAME = "speakers.json";

// eslint-disable-next-line no-control-regex -- control characters are exactly what is forbidden
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SPEECH_SEGMENT_KEY = /^\d+:(me|them)$/;
const DIARIZATION_STATUSES: readonly DiarizationStatus[] = [
  "not-started",
  "running",
  "complete",
  "failed",
  "skipped",
];
const MAX_SUGGESTION_SESSIONS = 30;
const MAX_SUGGESTIONS = 20;
const MAX_WRITE_RETRIES = 3;

// Module-level so an IPC patch and a Stage B refinement write on the same
// session directory share one queue and never race each other.
const sessionWriteQueues = new Map<string, Promise<unknown>>();

function serializeSessionWrite<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const previous = sessionWriteQueues.get(dir) ?? Promise.resolve();
  const next = previous.then(work, work);
  const settled = next.then(
    () => {},
    () => {},
  );
  sessionWriteQueues.set(dir, settled);
  void settled.then(() => {
    if (sessionWriteQueues.get(dir) === settled) sessionWriteQueues.delete(dir);
  });
  return next;
}

async function directoryExists(dir: string): Promise<boolean> {
  return stat(dir).then(
    (info) => info.isDirectory(),
    () => false,
  );
}

export interface RegisterSessionSpeakersIpcOptions {
  sessionsRoot: string;
  broadcast: (channel: string, payload: unknown) => void;
}

/**
 * Per-call speaker labels, overrides, merges and Stage B refinement state,
 * stored in `sessions/<id>/speakers.json` beside `events.jsonl` (ADR-0096).
 * Writes are atomic and serialized per call; reads fall back to an empty
 * sidecar when the file is missing, corrupt or has corrupt entries.
 */
export function registerSessionSpeakersIpc(options: RegisterSessionSpeakersIpcOptions): void {
  const { sessionsRoot, broadcast } = options;

  ipcMain.handle(IPC_CHANNELS.sessionSpeakersGet, async (_event, rawId: unknown) => {
    const sessionId = validateSessionId(rawId, IPC_CHANNELS.sessionSpeakersGet);
    return readSessionSpeakers(sessionsRoot, sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.sessionSpeakersPatch, async (_event, raw: unknown) => {
    const patch = validatePatch(raw);
    const dir = sessionDir(sessionsRoot, patch.sessionId);
    return serializeSessionWrite(dir, async () => {
      if (!(await directoryExists(dir))) {
        throw new Error(`session:speakers-patch: no stored session ${patch.sessionId}`);
      }
      const filePath = join(dir, SESSION_SPEAKERS_FILENAME);
      for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt += 1) {
        const read = await readRevisioned(filePath);
        const current = read ? parseSessionSpeakers(read.content) : emptySessionSpeakers();
        const next = applySpeakerPatch(current, patch);
        try {
          await writeAtomicRevisioned(
            filePath,
            `${JSON.stringify(next, null, 2)}\n`,
            read?.revision ?? null,
          );
          broadcast(IPC_CHANNELS.sessionSpeakersChanged, patch.sessionId);
          return next;
        } catch (error) {
          if (error instanceof RevisionMismatchError && attempt < MAX_WRITE_RETRIES - 1) {
            continue;
          }
          throw error;
        }
      }
      /* c8 ignore next -- unreachable: the loop above always returns or throws */
      throw new Error("session:speakers-patch: unreachable");
    });
  });

  ipcMain.handle(IPC_CHANNELS.sessionSpeakerSuggestions, async (_event, raw: unknown) => {
    const request = validateSuggestionsRequest(raw);
    return collectSpeakerSuggestions(sessionsRoot, request);
  });
}

/** A stored call's speaker sidecar, or the empty one when it has none. */
export async function readSessionSpeakers(
  sessionsRoot: string,
  sessionId: string,
): Promise<SessionSpeakers> {
  return readSessionSpeakersAtDir(sessionDir(sessionsRoot, sessionId));
}

/** Reads and sanitizes `speakers.json` from a known session directory. */
export async function readSessionSpeakersAtDir(dir: string): Promise<SessionSpeakers> {
  const read = await readRevisioned(join(dir, SESSION_SPEAKERS_FILENAME));
  if (!read) return emptySessionSpeakers();
  return parseSessionSpeakers(read.content);
}

/**
 * Writes only `refined` and `refinement` from a Stage B run, preserving every
 * human label, merge and override and never touching `events.jsonl`.
 */
export async function writeSessionSpeakersRefinement(
  sessionsRoot: string,
  sessionId: string,
  update: Pick<SessionSpeakers, "refined" | "refinement">,
): Promise<SessionSpeakers> {
  if (!isValidSessionId(sessionId)) {
    throw new Error(`session speakers: invalid session id ${JSON.stringify(sessionId)}`);
  }
  const dir = sessionDir(sessionsRoot, sessionId);
  return serializeSessionWrite(dir, async () => {
    const filePath = join(dir, SESSION_SPEAKERS_FILENAME);
    // A deleted call must not be resurrected by a late Stage B write.
    if (!(await directoryExists(dir))) {
      return refinementView(emptySessionSpeakers(), update);
    }
    for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt += 1) {
      const read = await readRevisioned(filePath);
      const current = read ? parseSessionSpeakers(read.content) : emptySessionSpeakers();
      const next = refinementView(current, update);
      try {
        await writeAtomicRevisioned(
          filePath,
          `${JSON.stringify(next, null, 2)}\n`,
          read?.revision ?? null,
        );
        return next;
      } catch (error) {
        if (error instanceof RevisionMismatchError && attempt < MAX_WRITE_RETRIES - 1) {
          continue;
        }
        throw error;
      }
    }
    /* c8 ignore next -- unreachable: the loop above always returns or throws */
    throw new Error("session speakers: unreachable");
  });
}

function refinementView(
  current: SessionSpeakers,
  update: Pick<SessionSpeakers, "refined" | "refinement">,
): SessionSpeakers {
  return {
    ...current,
    refined: { ...update.refined },
    refinement: {
      ...update.refinement,
      coversParts: [...update.refinement.coversParts],
      ...(update.refinement.numSpeakersHint
        ? { numSpeakersHint: { ...update.refinement.numSpeakersHint } }
        : {}),
    },
  };
}

/**
 * Recent speaker names from calls in the same Thread (ranked first) and
 * Profile, newest first per group, deduplicated case-insensitively and capped.
 */
export async function collectSpeakerSuggestions(
  sessionsRoot: string,
  request: SpeakerSuggestionsRequest,
): Promise<string[]> {
  if (typeof request !== "object" || request === null) {
    throw new Error("session:speaker-suggestions: request is required");
  }
  const rawProfile = request.profileSlug;
  if (typeof rawProfile !== "string" || rawProfile.trim().length === 0) {
    throw new Error("session:speaker-suggestions: profileSlug is required");
  }
  const profileSlug = rawProfile.trim();
  const meetingSlug =
    typeof request.meetingSlug === "string" && request.meetingSlug.trim().length > 0
      ? request.meetingSlug.trim()
      : null;

  const sessions = await listSessions(sessionsRoot);
  const matching = sessions
    .filter(
      (session) =>
        (meetingSlug !== null && session.meetingSlug === meetingSlug) ||
        session.profileSlug === profileSlug,
    )
    .slice(0, MAX_SUGGESTION_SESSIONS);
  const meetingMatches = matching.filter(
    (session) => meetingSlug !== null && session.meetingSlug === meetingSlug,
  );
  const profileMatches = matching.filter(
    (session) => !(meetingSlug !== null && session.meetingSlug === meetingSlug),
  );

  const names: string[] = [];
  const seen = new Set<string>();
  for (const session of [...meetingMatches, ...profileMatches]) {
    const speakers = await readSessionSpeakersAtDir(
      sessionDir(sessionsRoot, session.sessionId),
    ).catch(() => emptySessionSpeakers());
    for (const entry of Object.values(speakers.labels)) {
      if (names.length >= MAX_SUGGESTIONS) return names;
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      if (name.length === 0) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
  }
  return names;
}

/** A hand-edited or truncated file reads as empty; corrupt entries drop per map. */
function parseSessionSpeakers(content: string): SessionSpeakers {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return emptySessionSpeakers();
  }
  if (typeof parsed !== "object" || parsed === null) return emptySessionSpeakers();
  const value = parsed as Record<string, unknown>;
  const speakers = emptySessionSpeakers();

  const refined = asRecord(value.refined);
  for (const [key, entry] of Object.entries(refined)) {
    if (!SPEECH_SEGMENT_KEY.test(key)) continue;
    if (!isVoiceOnKeyChannel(key, entry)) continue;
    speakers.refined[key] = entry;
  }

  const overrides = asRecord(value.overrides);
  for (const [key, entry] of Object.entries(overrides)) {
    if (!SPEECH_SEGMENT_KEY.test(key)) continue;
    if (!isVoiceOnKeyChannel(key, entry)) continue;
    speakers.overrides[key] = entry;
  }

  const merges = asRecord(value.merges);
  for (const [from, into] of Object.entries(merges)) {
    if (!isVoiceId(from) || !isVoiceId(into)) continue;
    if (from === into || voiceChannel(from) !== voiceChannel(into)) continue;
    speakers.merges[from] = into;
  }

  const labels = asRecord(value.labels);
  for (const [voiceId, rawEntry] of Object.entries(labels)) {
    if (!isVoiceId(voiceId)) continue;
    const entry = parseLabelEntry(rawEntry);
    if (entry) speakers.labels[voiceId] = entry;
  }

  const refinement = asRecord(value.refinement);
  const status = refinement.status;
  if (typeof status === "string" && (DIARIZATION_STATUSES as readonly string[]).includes(status)) {
    speakers.refinement.status = status as DiarizationStatus;
  }
  if (Array.isArray(refinement.coversParts)) {
    speakers.refinement.coversParts = refinement.coversParts.filter(
      (part): part is number => typeof part === "number" && Number.isInteger(part) && part >= 0,
    );
  }
  if (
    typeof refinement.attempts === "number" &&
    Number.isInteger(refinement.attempts) &&
    refinement.attempts >= 0
  ) {
    speakers.refinement.attempts = refinement.attempts;
  }
  if (typeof refinement.lastError === "string") {
    speakers.refinement.lastError = refinement.lastError;
  }
  if (typeof refinement.completedAt === "number" && Number.isFinite(refinement.completedAt)) {
    speakers.refinement.completedAt = refinement.completedAt;
  }
  const hint = asRecord(refinement.numSpeakersHint);
  const meHint = parseSpeakerHint(hint.me);
  const themHint = parseSpeakerHint(hint.them);
  if (meHint !== undefined || themHint !== undefined) {
    speakers.refinement.numSpeakersHint = {
      ...(meHint !== undefined ? { me: meHint } : {}),
      ...(themHint !== undefined ? { them: themHint } : {}),
    };
  }

  return speakers;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isVoiceOnKeyChannel(key: string, value: unknown): value is VoiceId {
  if (!isVoiceId(value)) return false;
  const channel = key.slice(key.indexOf(":") + 1) as Speaker;
  return voiceChannel(value) === channel;
}

function parseLabelEntry(raw: unknown): SpeakerLabelEntry | null {
  const entry = asRecord(raw);
  if (typeof entry.name !== "string") return null;
  const name = entry.name.trim();
  if (name.length === 0 || name.length > SPEAKER_NAME_MAX_LENGTH) return null;
  if (CONTROL_CHARS.test(entry.name)) return null;
  if (entry.colorIndex === undefined) return { name };
  if (typeof entry.colorIndex !== "number" || !Number.isFinite(entry.colorIndex)) return { name };
  return { name, colorIndex: entry.colorIndex };
}

function parseSpeakerHint(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  return undefined;
}

function validateSessionId(raw: unknown, channel: string): string {
  if (!isValidSessionId(raw)) throw new Error(`${channel} expects a valid session id`);
  return raw;
}

function validatePatch(raw: unknown): SessionSpeakersPatch {
  const channel = IPC_CHANNELS.sessionSpeakersPatch;
  if (typeof raw !== "object" || raw === null) throw new Error(`${channel} expects a patch`);
  const value = raw as Record<string, unknown>;
  const sessionId = validateSessionId(value.sessionId, channel);
  switch (value.op) {
    case "rename":
      return {
        sessionId,
        op: "rename",
        voiceId: value.voiceId as VoiceId,
        name: value.name as string | null,
      };
    case "override":
      return {
        sessionId,
        op: "override",
        key: value.key as string,
        voiceId: value.voiceId as VoiceId | null,
      };
    case "merge":
      return {
        sessionId,
        op: "merge",
        from: value.from as VoiceId,
        into: value.into as VoiceId,
      };
    case "unmerge":
      return { sessionId, op: "unmerge", voiceId: value.voiceId as VoiceId };
    default:
      throw new Error(`${channel}: unknown patch operation`);
  }
}

function validateSuggestionsRequest(raw: unknown): SpeakerSuggestionsRequest {
  const channel = IPC_CHANNELS.sessionSpeakerSuggestions;
  if (typeof raw !== "object" || raw === null) {
    throw new Error(`${channel} expects a request`);
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.profileSlug !== "string" || value.profileSlug.trim().length === 0) {
    throw new Error(`${channel}: profileSlug is required`);
  }
  if (
    value.meetingSlug !== undefined &&
    value.meetingSlug !== null &&
    typeof value.meetingSlug !== "string"
  ) {
    throw new Error(`${channel}: meetingSlug must be a string or null`);
  }
  return {
    profileSlug: value.profileSlug,
    ...(value.meetingSlug !== undefined ? { meetingSlug: value.meetingSlug as string | null } : {}),
  };
}
