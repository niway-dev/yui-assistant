import {
  canonicalVoiceId,
  voiceChannel,
  type SpeakerLabelEntry,
  type SessionSpeakers,
} from "@invisible-assistant/overlay-core/speakers";
import {
  isVoiceId,
  type Speaker,
  type VoiceId,
} from "@invisible-assistant/overlay-core/session-context";
import type { DownloadProgress } from "./models";

/** Longest display name a person may give a speaker. */
export const SPEAKER_NAME_MAX_LENGTH = 60;

// eslint-disable-next-line no-control-regex -- control characters are exactly what is forbidden
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SPEECH_SEGMENT_KEY = /^\d+:(me|them)$/;

/**
 * One change to a call's `speakers.json` sidecar (ADR-0096). A distributive
 * union: each operation carries only the fields it actually uses, so callers
 * narrow on `op` and handlers validate the exact variant instead of a bag of
 * optional fields.
 */
export type SessionSpeakersPatchBody =
  | { op: "rename"; voiceId: VoiceId; name: string | null }
  | { op: "override"; key: string; voiceId: VoiceId | null }
  | { op: "merge"; from: VoiceId; into: VoiceId }
  | { op: "unmerge"; voiceId: VoiceId };

/** A patch sent over `session:speakers-patch`: the operation plus its call id. */
export type SessionSpeakersPatch = SessionSpeakersPatchBody & { sessionId: string };

/** What name suggestions to read: recent calls in the same Thread and/or Profile. */
export interface SpeakerSuggestionsRequest {
  profileSlug: string;
  meetingSlug?: string | null;
}

/** The diarization model bundle's on-disk and download state. */
export interface DiarizationModelState {
  /** Both pinned model files are on disk. */
  installed: boolean;
  /** The offline sherpa-onnx diarization binary is present (Stage B). */
  binaryReady: boolean;
  /** Present only while the bundle is downloading. */
  progress: DownloadProgress | null;
}

/** Request a Stage B speaker re-detection for one stored call. */
export interface DiarizationRedetectRequest {
  sessionId: string;
  /** Optional speaker count hint, `1..12`; omitted or `null` lets the engine decide. */
  numSpeakersHint?: number | null;
}

function invalid(message: string): never {
  throw new Error(`speakers: ${message}`);
}

function assertVoiceId(value: unknown, field: string): asserts value is VoiceId {
  if (!isVoiceId(value)) invalid(`${field} must be a valid VoiceId`);
}

function assertNoControlChars(value: string, field: string): void {
  if (CONTROL_CHARS.test(value)) invalid(`${field} must not contain control characters`);
}

function cloneSpeakers(speakers: SessionSpeakers): SessionSpeakers {
  return {
    version: 1,
    refined: { ...speakers.refined },
    overrides: { ...speakers.overrides },
    merges: { ...speakers.merges },
    labels: Object.fromEntries(
      Object.entries(speakers.labels).map(([voiceId, entry]) => [voiceId, { ...entry }]),
    ),
    refinement: {
      ...speakers.refinement,
      coversParts: [...speakers.refinement.coversParts],
      ...(speakers.refinement.numSpeakersHint
        ? { numSpeakersHint: { ...speakers.refinement.numSpeakersHint } }
        : {}),
    },
  };
}

function applyRename(next: SessionSpeakers, voiceId: unknown, name: unknown): void {
  assertVoiceId(voiceId, "voiceId");
  if (name !== null && typeof name !== "string") invalid("name must be a string or null");
  if (name === null) {
    delete next.labels[voiceId];
    return;
  }
  assertNoControlChars(name, "name");
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    delete next.labels[voiceId];
    return;
  }
  if (trimmed.length > SPEAKER_NAME_MAX_LENGTH) {
    invalid(`name must be at most ${SPEAKER_NAME_MAX_LENGTH} characters`);
  }
  const existing: SpeakerLabelEntry | undefined = next.labels[voiceId];
  next.labels[voiceId] = {
    name: trimmed,
    ...(existing?.colorIndex !== undefined ? { colorIndex: existing.colorIndex } : {}),
  };
}

function applyOverride(next: SessionSpeakers, key: unknown, voiceId: unknown): void {
  if (typeof key !== "string" || !SPEECH_SEGMENT_KEY.test(key)) {
    invalid("override key must match <time>:<me|them>");
  }
  if (voiceId === null) {
    delete next.overrides[key];
    return;
  }
  assertVoiceId(voiceId, "voiceId");
  const channel = key.slice(key.indexOf(":") + 1) as Speaker;
  if (voiceChannel(voiceId) !== channel) {
    invalid("override voiceId must belong to the key's channel");
  }
  next.overrides[key] = voiceId;
}

function applyMerge(next: SessionSpeakers, from: unknown, into: unknown): void {
  assertVoiceId(from, "from");
  assertVoiceId(into, "into");
  if (from === into) invalid("merge requires two different voices");
  if (voiceChannel(from) !== voiceChannel(into)) {
    invalid("merge must stay on the same channel");
  }
  const target = canonicalVoiceId(into, next.merges);
  if (target === from) invalid("merge would create a cycle");
  next.merges[from] = target;
}

/**
 * Pure patch application for the `speakers.json` sidecar: validates the
 * operation's rules and returns a new `SessionSpeakers`, never mutating the
 * input. Has no Node or Electron import so it also runs in the renderer.
 */
export function applySpeakerPatch(
  speakers: SessionSpeakers,
  patch: SessionSpeakersPatchBody,
): SessionSpeakers {
  if (typeof patch !== "object" || patch === null) invalid("patch must be an object");
  const next = cloneSpeakers(speakers);
  const body = patch as Record<string, unknown>;
  switch (body.op) {
    case "rename":
      applyRename(next, body.voiceId, body.name);
      break;
    case "override":
      applyOverride(next, body.key, body.voiceId);
      break;
    case "merge":
      applyMerge(next, body.from, body.into);
      break;
    case "unmerge":
      assertVoiceId(body.voiceId, "voiceId");
      delete next.merges[body.voiceId];
      break;
    default:
      invalid("unknown patch operation");
  }
  return next;
}
