import type { EchoCandidateTurn } from "@invisible-assistant/overlay-core/echo-filter";
import { speechFromTranscription } from "@invisible-assistant/overlay-core/speech-from-transcription";
import type {
  TranscriptionPort,
  TranscriptionResponse,
} from "@invisible-assistant/overlay-core/transcription-port";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import {
  CAPTURE_CHANNELS,
  SEGMENT_SAMPLE_RATE,
  type CaptionPreview,
  type CaptureChannel,
  type LiveCaption,
  type LiveCaptionUpdate,
  type VoiceId,
} from "@shared/types";
import { log } from "../observability/log";

/** A preview is only worth anything while the sentence is still being said. */
const PREVIEW_DEADLINE_MS = 2_000;
/**
 * This many failed or timed-out previews in a row turn them off for the engine
 * generation. Aborting a request does not stop the server's work on it, so a
 * struggling engine must not be offered more.
 */
const PREVIEW_FAILURE_LIMIT = 2;
/** After a decode of D ms, no other preview starts for this many times D. */
const REST_PER_DECODE_MS = 2;
/** The safety net for a caption whose final never comes. */
const CAPTION_TTL_MS = 3_000;
/** How often an expired caption still owed a final is looked at again. */
const CAPTION_RECHECK_MS = 500;
/** Shortest caption that may ask for a background read-only speaker match (ADR-0096). */
const PREVIEW_VOICE_MIN_MS = 1_200;

/** The engine a preview may decode on, and what its result is judged against. */
export interface PreviewEngine {
  port: TranscriptionPort;
  /** Whether the session, run and engine generation it was claimed under are still current. */
  isCurrent: () => boolean;
  /** The highest final sequence accepted on a channel, read when the result lands. */
  lastAccepted: (channel: CaptureChannel) => number;
  /** The committed system turns a microphone preview is checked for echo against. */
  recentThem: () => readonly EchoCandidateTurn[];
}

export interface LiveCaptionsHost {
  /** The setting, read live. */
  enabled: () => boolean;
  /** `null` while anything comes first: the engine is not ready, a final is queued or decoding, or an Ask waits. */
  idleEngine: () => PreviewEngine | null;
  /** The channel is still speaking, or has a final accepted and not yet settled. */
  isAwaitingFinal: (channel: CaptureChannel) => boolean;
  broadcast: (update: LiveCaptionUpdate) => void;
  now: () => number;
  /**
   * Background, read-only speaker attribution for a shown caption (ADR-0096).
   * Never delays text, decoding or finals; absent means no attribution.
   */
  previewVoice?: (
    channel: CaptureChannel,
    pcm16: Uint8Array,
    durationMs: number,
    signal: AbortSignal,
  ) => Promise<VoiceId | null>;
}

/** Numbers only, for the next final's latency record. Never text. */
export interface PreviewStats {
  previews: number;
  previewDecodeMs: number;
}

interface Shown {
  sessionId: string;
  caption: LiveCaption;
  expiry: ReturnType<typeof setTimeout>;
  /** In-flight background speaker lookup for this caption, if any. */
  preview?: AbortController;
  /** One `previewVoice` attempt per `(channel, sequence)`. */
  voiceRequested: boolean;
}

function emptyStats(): Record<CaptureChannel, PreviewStats> {
  return {
    mic: { previews: 0, previewDecodeMs: 0 },
    system: { previews: 0, previewDecodeMs: 0 },
  };
}

/**
 * Provisional captions: decodes the segment still open on a channel while the
 * engine has nothing better to do. Kept apart from the service's queue on
 * purpose — nothing here can delay, fail, count against or append to the
 * committed transcript.
 */
export class LiveCaptions {
  /** One latest-wins slot per channel: an older preview of the same sentence is worth nothing. */
  private slots: Record<CaptureChannel, CaptionPreview | null> = { mic: null, system: null };
  private shown: Record<CaptureChannel, Shown | null> = { mic: null, system: null };
  private decoding: AbortController | null = null;
  private lastServed: CaptureChannel | null = null;
  private rest: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private stats = emptyStats();

  constructor(private readonly host: LiveCaptionsHost) {}

  /** Takes an already validated preview of the current run. `false` when previews are off. */
  offer(preview: CaptionPreview): boolean {
    if (!this.host.enabled() || this.failures >= PREVIEW_FAILURE_LIMIT) return false;
    this.slots[preview.channel] = preview;
    this.kick();
    return true;
  }

  /** Starts the next waiting preview, if nothing comes before it. */
  kick(): void {
    if (this.decoding || this.rest || !this.host.enabled()) return;
    // Both waiting: the channels take turns.
    const waiting = CAPTURE_CHANNELS.filter((channel) => this.slots[channel] !== null);
    const channel = waiting.find((candidate) => candidate !== this.lastServed) ?? waiting[0];
    if (!channel) return;
    const engine = this.host.idleEngine();
    if (!engine) return;
    const preview = this.slots[channel]!;
    this.slots[channel] = null;
    this.lastServed = channel;
    void this.decode(preview, engine);
  }

  /** A final closed this segment: a preview of it still waiting is stale. */
  finalAccepted(channel: CaptureChannel, sequence: number): void {
    const waiting = this.slots[channel];
    if (waiting && waiting.sequence <= sequence) this.slots[channel] = null;
  }

  /** The only ordinary removal: the final that replaces the caption is in the transcript, or never will be. */
  finalSettled(channel: CaptureChannel, sequence: number): void {
    const shown = this.shown[channel];
    if (shown && shown.caption.sequence <= sequence) this.remove(channel);
  }

  /**
   * The channel fell silent. The final is submitted a moment after that report,
   * so the safety net counts its full wait again from here.
   */
  stoppedSpeaking(channel: CaptureChannel): void {
    const shown = this.shown[channel];
    if (!shown) return;
    clearTimeout(shown.expiry);
    shown.expiry = this.expireAfter(channel, CAPTION_TTL_MS);
  }

  /** Removes every caption and forgets whatever is waiting or decoding. */
  clear(): void {
    this.decoding?.abort();
    this.decoding = null;
    if (this.rest) clearTimeout(this.rest);
    this.rest = null;
    this.slots = { mic: null, system: null };
    this.stats = emptyStats();
    for (const channel of CAPTURE_CHANNELS) this.remove(channel);
  }

  /** A new engine generation starts with a clean record. */
  newGeneration(): void {
    this.failures = 0;
  }

  /** What previews cost on a channel since the last call. */
  takeStats(channel: CaptureChannel): PreviewStats {
    const taken = this.stats[channel];
    this.stats[channel] = { previews: 0, previewDecodeMs: 0 };
    return taken;
  }

  private async decode(preview: CaptionPreview, engine: PreviewEngine): Promise<void> {
    const abort = new AbortController();
    this.decoding = abort;
    const startedAt = this.host.now();
    const deadline = setTimeout(() => abort.abort(), PREVIEW_DEADLINE_MS);
    let response: TranscriptionResponse | null = null;
    try {
      response = await engine.port.transcribe(
        encodeWav16(preview.pcm16, SEGMENT_SAMPLE_RATE),
        abort.signal,
      );
    } catch {
      // Counted below. A preview has no error worth showing anyone.
    } finally {
      clearTimeout(deadline);
    }
    // `clear()` ran meanwhile: this decode no longer belongs to anything.
    if (this.decoding !== abort) return;
    this.decoding = null;
    const decodeMs = Math.max(0, this.host.now() - startedAt);
    const stats = this.stats[preview.channel];
    stats.previews += 1;
    stats.previewDecodeMs += decodeMs;

    if (response && !abort.signal.aborted) {
      this.failures = 0;
      this.show(preview, response, engine);
    } else {
      this.failures += 1;
      if (this.failures >= PREVIEW_FAILURE_LIMIT) {
        log("warn", "transcription.previewsOff", { failures: this.failures, decodeMs });
        this.slots = { mic: null, system: null };
        return;
      }
    }

    if (decodeMs > 0) {
      this.rest = setTimeout(() => {
        this.rest = null;
        this.kick();
      }, decodeMs * REST_PER_DECODE_MS);
    }
    this.kick();
  }

  private show(
    preview: CaptionPreview,
    response: TranscriptionResponse,
    engine: PreviewEngine,
  ): void {
    const { channel, sequence, sessionId, startedAt } = preview;
    if (!this.host.enabled() || !engine.isCurrent()) return;
    if (sequence <= engine.lastAccepted(channel)) return;
    // The other side may not be committed yet: its caption counts as heard too.
    // A new array: the service's echo memory holds finals only.
    const system = this.shown.system?.caption;
    const heard: EchoCandidateTurn[] =
      channel === "mic"
        ? [
            ...engine.recentThem(),
            ...(system
              ? [{ t: system.startedAt, speaker: "them" as const, text: system.text }]
              : []),
          ]
        : [];
    // No callbacks: the service's ones log, and a preview logs no per-text record.
    const event = speechFromTranscription(
      { channel, startedAt, closedAt: preview.endedAt, response },
      heard,
    );
    if (event === null || event.echo === true) return;

    const previous = this.shown[channel];
    const sameSequence =
      previous !== null &&
      previous.sessionId === sessionId &&
      previous.caption.sequence === sequence;
    const inheritedVoiceId = sameSequence ? previous.caption.voiceId : undefined;
    const inheritedPreview = sameSequence ? previous.preview : undefined;
    const inheritedRequested = sameSequence ? previous.voiceRequested : false;
    if (previous) {
      clearTimeout(previous.expiry);
      if (!sameSequence) previous.preview?.abort();
    }
    const caption: LiveCaption = {
      sequence,
      startedAt,
      text: event.text,
      ...(inheritedVoiceId ? { voiceId: inheritedVoiceId } : {}),
    };
    const shown: Shown = {
      sessionId,
      caption,
      expiry: this.expireAfter(channel, CAPTION_TTL_MS),
      preview: inheritedPreview,
      voiceRequested: inheritedRequested,
    };
    this.shown[channel] = shown;
    this.host.broadcast({ sessionId, channel, caption });
    const previewVoice = this.host.previewVoice;
    if (
      previewVoice &&
      !shown.caption.voiceId &&
      !shown.voiceRequested &&
      preview.endedAt - preview.startedAt >= PREVIEW_VOICE_MIN_MS
    ) {
      const abort = new AbortController();
      shown.preview = abort;
      shown.voiceRequested = true;
      void this.attributeVoice(channel, preview, engine, abort, previewVoice);
    }
  }

  /**
   * Runs one read-only voice match beside the text lane. Its result only
   * rebroadcasts the current caption with `voiceId`; it never touches expiry,
   * `decodeMs`, the rest timer or the clusterer.
   */
  private async attributeVoice(
    channel: CaptureChannel,
    preview: CaptionPreview,
    engine: PreviewEngine,
    abort: AbortController,
    previewVoice: NonNullable<LiveCaptionsHost["previewVoice"]>,
  ): Promise<void> {
    let voiceId: VoiceId | null = null;
    try {
      voiceId = await previewVoice(
        channel,
        preview.pcm16,
        preview.endedAt - preview.startedAt,
        abort.signal,
      );
    } catch {
      // Attribution is invisible best-effort: a failure leaves the caption as text.
      return;
    }
    if (!voiceId || abort.signal.aborted) return;
    if (!this.host.enabled() || !engine.isCurrent()) return;
    const current = this.shown[channel];
    if (!current || current.preview !== abort) return;
    if (current.sessionId !== preview.sessionId || current.caption.sequence !== preview.sequence)
      return;
    if (current.caption.voiceId) return;
    const caption: LiveCaption = { ...current.caption, voiceId };
    current.caption = caption;
    current.preview = undefined;
    this.host.broadcast({ sessionId: current.sessionId, channel, caption });
  }

  private expireAfter(channel: CaptureChannel, ms: number): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      const shown = this.shown[channel];
      if (!shown) return;
      // The speaking report lands before the final does: removing on it alone
      // would blank the line for a moment.
      if (this.host.isAwaitingFinal(channel)) {
        shown.expiry = this.expireAfter(channel, CAPTION_RECHECK_MS);
      } else {
        this.remove(channel);
      }
    }, ms);
  }

  private remove(channel: CaptureChannel): void {
    const shown = this.shown[channel];
    if (!shown) return;
    shown.preview?.abort();
    clearTimeout(shown.expiry);
    this.shown[channel] = null;
    this.host.broadcast({ sessionId: shown.sessionId, channel, caption: null });
  }
}
