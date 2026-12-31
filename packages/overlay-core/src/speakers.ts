/**
 * Per-call speaker voices, labels and pure resolution (ADR-0096).
 *
 * `events.jsonl` stays immutable: a `SpeechEvent` carries only the live
 * channel-scoped `voiceId` Stage A assigned at append time. Everything a
 * person or post-call refinement changes lives in the `speakers.json` sidecar
 * modelled by {@link SessionSpeakers}, and every surface resolves through the
 * same pure functions here so two projections can never disagree.
 *
 * Unknown-voice safety: once a channel has two or more distinct voices, a
 * segment with no valid attribution resolves to `voiceId: null` and renders
 * as plain `Me` / `Them` — never as `:1` (which may be a renamed person).
 * Live captions with no `voiceId` never fall back to `:1` either.
 *
 * No Node or Electron import: this module is pure and ships to the renderer.
 */

import {
  isVoiceId,
  type SessionEvent,
  type SpeechEvent,
  type Speaker,
  type VoiceId,
} from "./session-context";

export type DiarizationStatus = "not-started" | "running" | "complete" | "failed" | "skipped";

export interface SpeakerLabelEntry {
  /** User-assigned display name (trimmed, 1..60 chars, no control characters). */
  name: string;
  /** Optional palette slot so a speaker keeps a stable accent dot. */
  colorIndex?: number;
}

/** The `sessions/<id>/speakers.json` sidecar (ADR-0096). */
export interface SessionSpeakers {
  version: 1;
  /** Stage B offline diarization output: maps `speechSpeakerKey` to a channel-scoped `VoiceId`. */
  refined: Record<string, VoiceId>;
  /** Manual per-segment reassignments by key; wins over `refined` and `event.voiceId`. */
  overrides: Record<string, VoiceId>;
  /** Cluster merges: `{ "them:3": "them:1" }` folds a voice into another on the same channel. */
  merges: Record<VoiceId, VoiceId>;
  /** User-assigned names keyed by canonical `VoiceId`. */
  labels: Record<VoiceId, SpeakerLabelEntry>;
  /** Status of post-call Stage B refinement. */
  refinement: {
    status: DiarizationStatus;
    coversParts: number[];
    attempts: number;
    lastError?: string;
    completedAt?: number;
    numSpeakersHint?: { me?: number | null; them?: number | null };
  };
}

export interface ResolvedVoice {
  /** Canonical `VoiceId`, or `null` when the segment is unattributed on a multi-voice channel (unknown speaker). */
  voiceId: VoiceId | null;
  channel: Speaker;
  customName: string | null;
  /** 1-based call-wide unique number for unnamed voices on a multi-voice channel; `null` if named, unknown, or channel has <= 1 voice. */
  speakerNumber: number | null;
  /** 0-based palette slot: `labels[voiceId].colorIndex ?? (voiceNumber(voiceId) - 1)`; `0` when `voiceId` is null. */
  colorIndex: number;
}

export interface ResolvedSessionSpeakers {
  voicesByChannel: { me: VoiceId[]; them: VoiceId[] };
  byVoiceId: ReadonlyMap<VoiceId, ResolvedVoice>;
  voiceOf(event: Pick<SpeechEvent, "t" | "speaker" | "voiceId">): ResolvedVoice;
  /** Resolves an explicit `VoiceId` (e.g. from a live caption); returns the unknown plain-channel voice when null/undefined/invalid. */
  resolveVoice(channel: Speaker, voiceId?: VoiceId | null): ResolvedVoice;
}

export interface ResolveSegmentVoiceOptions {
  /**
   * Whether a segment with no valid `overrides` / `refined` / `event.voiceId`
   * falls back to `${speaker}:1`. Default `true` preserves legacy and
   * single-speaker behavior; `false` is used for discovery and by callers
   * that need the raw attribution.
   */
  allowChannelFallback?: boolean;
}

export interface SpeakerTextCopy {
  me: string;
  them: string;
  numbered: (n: number) => string;
}

const DEFAULT_TEXT_COPY: SpeakerTextCopy = {
  me: "Me",
  them: "Them",
  numbered: (n) => `Speaker ${n}`,
};

export function emptySessionSpeakers(): SessionSpeakers {
  return {
    version: 1,
    refined: {},
    overrides: {},
    merges: {},
    labels: {},
    refinement: {
      status: "not-started",
      coversParts: [],
      attempts: 0,
    },
  };
}

/** `speechSegmentKey` for a speech event: `<t>:<speaker>`, the same key recall and review use. */
export function speechSpeakerKey(event: Pick<SpeechEvent, "t" | "speaker">): string {
  return `${event.t}:${event.speaker}`;
}

export function voiceChannel(voiceId: VoiceId): Speaker {
  return voiceId.startsWith("me:") ? "me" : "them";
}

export function voiceNumber(voiceId: VoiceId): number {
  const colon = voiceId.indexOf(":");
  return Number(voiceId.slice(colon + 1));
}

/**
 * Follows `merges` to a fixed point. Cycle-safe via a visited set, and stops
 * before an invalid or cross-channel target instead of following it.
 */
export function canonicalVoiceId(
  voiceId: VoiceId,
  merges: Readonly<Record<VoiceId, VoiceId>> | null | undefined,
): VoiceId {
  const channel = voiceChannel(voiceId);
  const visited = new Set<VoiceId>([voiceId]);
  let current = voiceId;
  while (merges) {
    const next: unknown = Object.prototype.hasOwnProperty.call(merges, current)
      ? merges[current]
      : undefined;
    if (!isVoiceId(next)) break;
    if (voiceChannel(next) !== channel) break;
    if (visited.has(next)) break;
    visited.add(next);
    current = next;
  }
  return current;
}

function labelOf(
  speakers: SessionSpeakers | null | undefined,
  voiceId: VoiceId,
): SpeakerLabelEntry | undefined {
  const labels = speakers?.labels;
  if (!labels || !Object.prototype.hasOwnProperty.call(labels, voiceId)) return undefined;
  return labels[voiceId];
}

function customNameOf(
  speakers: SessionSpeakers | null | undefined,
  voiceId: VoiceId,
): string | null {
  const entry = labelOf(speakers, voiceId);
  if (!entry || typeof entry.name !== "string") return null;
  const name = entry.name.trim();
  return name.length > 0 ? name : null;
}

function colorIndexOf(speakers: SessionSpeakers | null | undefined, voiceId: VoiceId): number {
  const entry = labelOf(speakers, voiceId);
  if (entry && typeof entry.colorIndex === "number" && Number.isFinite(entry.colorIndex)) {
    return entry.colorIndex;
  }
  return voiceNumber(voiceId) - 1;
}

/**
 * Resolves the effective canonical `VoiceId` for a segment:
 * `overrides[key] > refined[key] > event.voiceId`, each validated at runtime
 * with `isVoiceId` and the event's channel prefix, then canonicalized through
 * `merges`. Falls back to `${speaker}:1` only when allowed (legacy calls).
 */
export function resolveSegmentVoiceId(
  event: Pick<SpeechEvent, "t" | "speaker" | "voiceId">,
  speakers?: SessionSpeakers | null,
  options?: ResolveSegmentVoiceOptions,
): VoiceId | null {
  const prefix = `${event.speaker}:`;
  const key = speechSpeakerKey(event);
  const candidates: unknown[] = [
    speakers?.overrides?.[key],
    speakers?.refined?.[key],
    event.voiceId,
  ];
  for (const candidate of candidates) {
    if (isVoiceId(candidate) && candidate.startsWith(prefix)) {
      return canonicalVoiceId(candidate, speakers?.merges);
    }
  }
  if (options?.allowChannelFallback ?? true) {
    const fallback: VoiceId = `${event.speaker}:1`;
    return canonicalVoiceId(fallback, speakers?.merges);
  }
  return null;
}

function unknownVoice(channel: Speaker): ResolvedVoice {
  return {
    voiceId: null,
    channel,
    customName: null,
    speakerNumber: null,
    colorIndex: 0,
  };
}

function synthesizeVoice(
  voiceId: VoiceId,
  channel: Speaker,
  speakers: SessionSpeakers | null | undefined,
): ResolvedVoice {
  return {
    voiceId,
    channel,
    customName: customNameOf(speakers, voiceId),
    speakerNumber: null,
    colorIndex: colorIndexOf(speakers, voiceId),
  };
}

export function resolveSessionSpeakers(
  events: readonly SessionEvent[],
  speakers?: SessionSpeakers | null,
): ResolvedSessionSpeakers {
  const echoKeys = new Set<string>();
  for (const event of events) {
    if (event.kind === "speech" && event.echo === true) {
      echoKeys.add(speechSpeakerKey(event));
    }
  }

  const orderedSpeech = events
    .filter((event): event is SpeechEvent => event.kind === "speech")
    .sort((a, b) => a.t - b.t || a.speaker.localeCompare(b.speaker));

  // Pass 1: discover explicit canonical voices per channel, in first-appearance
  // order. Echo events are excluded so they never create a ghost voice.
  const voicesByChannel: { me: VoiceId[]; them: VoiceId[] } = { me: [], them: [] };
  const discovered: VoiceId[] = [];
  const discoveredSet = new Set<VoiceId>();
  for (const event of orderedSpeech) {
    if (event.echo === true) continue;
    const voiceId = resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false });
    if (voiceId === null || discoveredSet.has(voiceId)) continue;
    discoveredSet.add(voiceId);
    discovered.push(voiceId);
    voicesByChannel[voiceChannel(voiceId)].push(voiceId);
  }

  // Number only channels with more than one voice, walking all discovered
  // voices in call-wide first-appearance order. Named voices still reserve
  // their slot so renaming them never renumbers a later speaker.
  const byVoiceId = new Map<VoiceId, ResolvedVoice>();
  let nextNumber = 1;
  for (const voiceId of discovered) {
    const channel = voiceChannel(voiceId);
    const customName = customNameOf(speakers, voiceId);
    let speakerNumber: number | null = null;
    if (voicesByChannel[channel].length > 1) {
      const assigned = nextNumber;
      nextNumber += 1;
      speakerNumber = customName === null ? assigned : null;
    }
    byVoiceId.set(voiceId, {
      voiceId,
      channel,
      customName,
      speakerNumber,
      colorIndex: colorIndexOf(speakers, voiceId),
    });
  }

  const isEchoEvent = (event: Pick<SpeechEvent, "t" | "speaker" | "voiceId">): boolean => {
    if (echoKeys.has(speechSpeakerKey(event))) return true;
    return (event as { echo?: unknown }).echo === true;
  };

  const voiceOf = (event: Pick<SpeechEvent, "t" | "speaker" | "voiceId">): ResolvedVoice => {
    const explicit = resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false });
    if (isEchoEvent(event)) {
      if (explicit !== null) {
        return synthesizeVoice(explicit, event.speaker, speakers);
      }
      if (voicesByChannel[event.speaker].length > 1) return unknownVoice(event.speaker);
      const fallback: VoiceId = `${event.speaker}:1`;
      return synthesizeVoice(canonicalVoiceId(fallback, speakers?.merges), event.speaker, speakers);
    }

    if (explicit !== null) {
      return byVoiceId.get(explicit) ?? synthesizeVoice(explicit, event.speaker, speakers);
    }

    // Unknown-voice safety: on a multi-voice channel an unattributed segment
    // must not inherit `${channel}:1`, which may be a different, named person.
    if (voicesByChannel[event.speaker].length > 1) return unknownVoice(event.speaker);

    const fallback: VoiceId = `${event.speaker}:1`;
    const canonical = canonicalVoiceId(fallback, speakers?.merges);
    return byVoiceId.get(canonical) ?? synthesizeVoice(canonical, event.speaker, speakers);
  };

  const resolveVoice = (channel: Speaker, voiceId?: VoiceId | null): ResolvedVoice => {
    if (!isVoiceId(voiceId) || voiceChannel(voiceId) !== channel) {
      return unknownVoice(channel);
    }
    const canonical = canonicalVoiceId(voiceId, speakers?.merges);
    return byVoiceId.get(canonical) ?? synthesizeVoice(canonical, channel, speakers);
  };

  return { voicesByChannel, byVoiceId, voiceOf, resolveVoice };
}

export function formatSpeakerPromptLabel(voice: ResolvedVoice): string {
  if (voice.customName !== null) return `${voice.channel} (${voice.customName})`;
  if (voice.speakerNumber !== null) return `${voice.channel} (Speaker ${voice.speakerNumber})`;
  return voice.channel;
}

export function formatSpeakerTextLabel(
  voice: ResolvedVoice,
  copy?: Partial<SpeakerTextCopy>,
): string {
  if (voice.customName !== null) return voice.customName;
  if (voice.speakerNumber !== null) {
    const numbered = copy?.numbered ?? DEFAULT_TEXT_COPY.numbered;
    return numbered(voice.speakerNumber);
  }
  if (voice.channel === "me") return copy?.me ?? DEFAULT_TEXT_COPY.me;
  return copy?.them ?? DEFAULT_TEXT_COPY.them;
}
