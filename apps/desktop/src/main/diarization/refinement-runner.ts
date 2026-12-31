/**
 * Stage B post-call speaker refinement runner (ADR-0096).
 *
 * One diarization run at a time across the app (single flight, and never two
 * for the same call). Each run decodes the call's saved `.mka` tracks, runs
 * `sherpa-onnx-offline-speaker-diarization` per track, aligns spans to speech
 * events through `@invisible-assistant/overlay-core/diarization-align`, and
 * writes only `refined` and `refinement` to `speakers.json`. Human labels,
 * merges, overrides and `events.jsonl` are never modified.
 *
 * Missing audio, a disabled setting, missing models or a missing binary write
 * `refinement.status = "skipped"` immediately, so Call Recap never waits on
 * Stage B when it cannot run. A timeout or failure writes `"failed"` with
 * `lastError` and resolves, so Recap still runs with live labels.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  alignOfflineSpansToEvents,
  type OfflineDiarizationSpan,
} from "@invisible-assistant/overlay-core/diarization-align";
import {
  isValidSessionId,
  readSessionEvents,
  sessionDir,
} from "@invisible-assistant/overlay-core/session-store";
import {
  isVoiceId,
  type Speaker,
  type VoiceId,
} from "@invisible-assistant/overlay-core/session-context";
import type { SessionSpeakers } from "@invisible-assistant/overlay-core/speakers";
import {
  CALL_AUDIO_DIR_NAME,
  CALL_AUDIO_FILENAME,
  callAudioPartDirName,
  isCallAudioTrack,
  type CallAudioManifest,
  type DiarizationRedetectRequest,
} from "@shared/types";
import {
  readSessionSpeakers,
  writeSessionSpeakersRefinement,
} from "../session/session-speakers-store";
import { createCallAudioStore } from "../call-audio/call-audio-store";
import { log } from "../observability/log";
import { diarizationModelsInstalled } from "./diarization-download";
import { withMkaTrackWav } from "./mka-to-wav";
import { runOfflineDiarizer } from "./offline-diarizer";
import { sherpaDiarizationBinaryPath } from "../transcription/sherpa-process";

export interface DiarizeTrackRequest {
  sessionId: string;
  partIndex: number;
  trackIndex: number;
  audioPath: string;
  channel: Speaker;
  durationMs: number;
  numSpeakers: number | null;
  signal: AbortSignal;
  engineRunId: string;
}

export type DiarizeTrackFn = (request: DiarizeTrackRequest) => Promise<OfflineDiarizationSpan[]>;

export interface RefinementRunnerDeps {
  sessionsRoot: string;
  userData: string;
  /** Live `speakerDiarizationEnabled` setting, read per run. */
  isEnabled?: () => boolean;
  /** Test seam; defaults to checking the pinned diarization model bundle. */
  modelsInstalled?: (userData: string) => boolean;
  /** Test seam; defaults to checking the staged offline diarization binary. */
  binaryReady?: (userData: string) => boolean;
  /** Test seam; defaults to the call audio store's manifest reader. */
  readManifest?: (sessionId: string) => Promise<CallAudioManifest | null>;
  /** Test seam; defaults to decoding the `.mka` and spawning the offline engine. */
  diarizeTrack?: DiarizeTrackFn;
  /** main -> every window after a sidecar write (e.g. `session:speakers-changed`). */
  onChanged?: (sessionId: string) => void;
  now?: () => number;
}

interface TrackJob {
  partIndex: number;
  trackIndex: number;
  audioPath: string;
  channel: Speaker;
  durationMs: number;
  partStartedAt: number;
}

function abortError(): Error {
  const error = new Error("speaker refinement aborted");
  error.name = "AbortError";
  return error;
}

function cloneRefinement(refinement: SessionSpeakers["refinement"]): SessionSpeakers["refinement"] {
  return {
    ...refinement,
    coversParts: [...refinement.coversParts],
    ...(refinement.numSpeakersHint ? { numSpeakersHint: { ...refinement.numSpeakersHint } } : {}),
  };
}

/** Validates the `diarization:redetect` IPC payload before it reaches the runner. */
export function parseDiarizationRedetectRequest(raw: unknown): DiarizationRedetectRequest {
  const channel = "diarization:redetect";
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(`${channel} expects a request`);
  }
  const value = raw as Record<string, unknown>;
  if (!isValidSessionId(value.sessionId)) {
    throw new Error(`${channel} expects a valid session id`);
  }
  const hint = value.numSpeakersHint;
  if (hint === undefined) return { sessionId: value.sessionId };
  if (hint === null) return { sessionId: value.sessionId, numSpeakersHint: null };
  if (typeof hint !== "number" || !Number.isInteger(hint) || hint < 1 || hint > 12) {
    throw new Error(`${channel}: numSpeakersHint must be an integer from 1 to 12`);
  }
  return { sessionId: value.sessionId, numSpeakersHint: hint };
}

interface ScheduledRun {
  hint: number | null;
  cancelled: boolean;
  controller: AbortController | null;
  promise: Promise<void>;
}

export class RefinementRunner {
  private chain: Promise<void> = Promise.resolve();
  private readonly scheduled = new Map<string, ScheduledRun>();
  private running: string | null = null;
  private runningController: AbortController | null = null;
  private readonly controllers = new Set<AbortController>();
  private quitting = false;
  private readonly diarizeTrack: DiarizeTrackFn;

  constructor(private readonly deps: RefinementRunnerDeps) {
    this.diarizeTrack = deps.diarizeTrack ?? defaultDiarizeTrack(deps);
  }

  /** Awaited by `SessionManager` before Call Recap starts. Never rejects. */
  refineBeforeRecap(sessionId: string): Promise<void> {
    if (this.quitting || !isValidSessionId(sessionId)) return Promise.resolve();
    const existing = this.scheduled.get(sessionId);
    if (existing) return existing.promise;
    return this.enqueue(sessionId, null);
  }

  /**
   * Manual "Re-detect speakers…" (`diarization:redetect`). Never rejects.
   * A requested speaker hint always runs: an existing automatic or earlier
   * run for the same call is superseded rather than silently kept.
   */
  redetect(request: DiarizationRedetectRequest): Promise<void> {
    if (!isValidSessionId(request.sessionId)) return Promise.resolve();
    const hint = request.numSpeakersHint ?? null;
    if (
      hint !== null &&
      (typeof hint !== "number" || !Number.isInteger(hint) || hint < 1 || hint > 12)
    ) {
      return Promise.resolve();
    }
    if (this.quitting) return Promise.resolve();
    const existing = this.scheduled.get(request.sessionId);
    if (existing) this.supersede(request.sessionId, existing);
    return this.enqueue(request.sessionId, hint);
  }

  isScheduled(sessionId: string): boolean {
    return this.scheduled.has(sessionId);
  }

  isRunning(sessionId: string): boolean {
    return this.running === sessionId;
  }

  /**
   * Continuing a call (ADR-0083) reopens it: its queued Stage B turn is
   * skipped and an active run is aborted right beside its recap (ADR-0096).
   * The entry leaves `scheduled` immediately so a subsequent enqueue chains a
   * fresh run instead of attaching to the aborting promise.
   */
  cancel(sessionId: string): void {
    const entry = this.scheduled.get(sessionId);
    if (entry) this.supersede(sessionId, entry);
  }

  /** App quit: abort the active child and stop anything queued from starting. */
  abortAll(): void {
    this.quitting = true;
    for (const controller of this.controllers) controller.abort();
  }

  private supersede(sessionId: string, entry: ScheduledRun): void {
    entry.cancelled = true;
    if (this.scheduled.get(sessionId) === entry) this.scheduled.delete(sessionId);
    entry.controller?.abort();
  }

  private enqueue(sessionId: string, hint: number | null): Promise<void> {
    const entry: ScheduledRun = {
      hint,
      cancelled: false,
      controller: null,
      promise: Promise.resolve(),
    };
    const done = this.chain.then(() => this.runOne(sessionId, hint, entry));
    entry.promise = done;
    this.chain = done.catch(() => {});
    this.scheduled.set(sessionId, entry);
    return done;
  }

  private async runOne(sessionId: string, hint: number | null, entry: ScheduledRun): Promise<void> {
    if (this.quitting || entry.cancelled) {
      if (this.scheduled.get(sessionId) === entry) this.scheduled.delete(sessionId);
      return;
    }
    const controller = new AbortController();
    entry.controller = controller;
    this.controllers.add(controller);
    this.running = sessionId;
    this.runningController = controller;
    let previousRefinement: SessionSpeakers["refinement"] | null = null;
    let attempts = 1;
    try {
      const current = await readSessionSpeakers(this.deps.sessionsRoot, sessionId).catch(
        () => null,
      );
      if (current) previousRefinement = cloneRefinement(current.refinement);
      attempts = (current?.refinement.attempts ?? 0) + 1;
      const hintPair = hint !== null ? { me: hint, them: hint } : undefined;

      const jobs = await this.planJobs(sessionId);
      if (controller.signal.aborted || entry.cancelled) throw abortError();
      if (typeof jobs === "string") {
        await this.writePreservingRefined(sessionId, {
          status: "skipped",
          coversParts: [],
          attempts,
          lastError: jobs,
          ...(hintPair ? { numSpeakersHint: hintPair } : {}),
        });
        return;
      }

      await this.writePreservingRefined(sessionId, {
        status: "running",
        coversParts: [],
        attempts,
        ...(hintPair ? { numSpeakersHint: hintPair } : {}),
      });

      const events = await readSessionEvents(this.deps.sessionsRoot, sessionId).catch(() => []);
      const liveVoices = new Set<VoiceId>();
      for (const event of events) {
        if (event.kind === "speech" && event.voiceId) liveVoices.add(event.voiceId);
      }
      const reserved = new Set<VoiceId>(liveVoices);
      if (current) {
        for (const voiceId of Object.keys(current.labels)) {
          if (isVoiceId(voiceId)) reserved.add(voiceId);
        }
        for (const [from, into] of Object.entries(current.merges)) {
          if (isVoiceId(from)) reserved.add(from);
          if (isVoiceId(into)) reserved.add(into);
        }
        for (const voiceId of Object.values(current.overrides)) {
          if (isVoiceId(voiceId)) reserved.add(voiceId);
        }
        for (const voiceId of Object.values(current.refined)) {
          if (isVoiceId(voiceId)) reserved.add(voiceId);
        }
      }

      const refined: Record<string, VoiceId> = {};
      const covered = new Set<number>();
      for (const job of jobs) {
        if (controller.signal.aborted) throw abortError();
        const partStartedAt = job.partStartedAt;
        const partEnd = partStartedAt + job.durationMs;
        const partEvents = events.filter((event) => event.t >= partStartedAt && event.t < partEnd);
        const spans = await this.diarizeTrack({
          sessionId,
          partIndex: job.partIndex,
          trackIndex: job.trackIndex,
          audioPath: job.audioPath,
          channel: job.channel,
          durationMs: job.durationMs,
          numSpeakers: hint,
          signal: controller.signal,
          engineRunId: `${sessionId}:part-${job.partIndex}:${job.channel}`,
        });
        if (controller.signal.aborted) throw abortError();
        const alignment = alignOfflineSpansToEvents({
          channel: job.channel,
          partStartedAt,
          events: partEvents,
          spans,
          existingLiveVoiceIds: [...liveVoices],
          reservedVoiceIds: [...reserved],
        });
        for (const [key, voiceId] of Object.entries(alignment.refined)) refined[key] = voiceId;
        for (const voiceId of alignment.clusterToVoiceId.values()) reserved.add(voiceId);
        covered.add(job.partIndex);
      }
      if (controller.signal.aborted) throw abortError();
      await this.writeState(sessionId, refined, {
        status: "complete",
        coversParts: [...covered].sort((a, b) => a - b),
        attempts,
        completedAt: (this.deps.now ?? Date.now)(),
        ...(hintPair ? { numSpeakersHint: hintPair } : {}),
      });
    } catch (error) {
      if (controller.signal.aborted || entry.cancelled || this.quitting) {
        if (previousRefinement) {
          await this.writePreservingRefined(sessionId, previousRefinement);
        }
      } else {
        const message = error instanceof Error ? error.message : String(error);
        await this.writePreservingRefined(sessionId, {
          status: "failed",
          coversParts: [],
          attempts,
          lastError: message,
        });
      }
    } finally {
      this.controllers.delete(controller);
      if (this.runningController === controller) this.runningController = null;
      if (this.running === sessionId) this.running = null;
      if (this.scheduled.get(sessionId) === entry) this.scheduled.delete(sessionId);
      entry.controller = null;
    }
  }

  /**
   * Returns the track jobs for a runnable session, or the reason it must skip
   * immediately. Everything here is local and cheap: no child is spawned.
   */
  private async planJobs(sessionId: string): Promise<TrackJob[] | string> {
    if (this.deps.isEnabled && !this.deps.isEnabled()) {
      return "speaker diarization is disabled";
    }
    const modelsInstalled = this.deps.modelsInstalled ?? diarizationModelsInstalled;
    if (!modelsInstalled(this.deps.userData)) {
      return "diarization models are not installed";
    }
    const binaryReady =
      this.deps.binaryReady ??
      ((userData: string) => existsSync(sherpaDiarizationBinaryPath(userData)));
    if (!binaryReady(this.deps.userData)) {
      return "diarization binary is missing";
    }
    const readManifest =
      this.deps.readManifest ??
      ((id: string) => createCallAudioStore(this.deps.sessionsRoot).readManifest(id));
    const manifest = await readManifest(sessionId).catch(() => null);
    if (!manifest || manifest.status === "deleted") return "no saved call audio";
    const jobs: TrackJob[] = [];
    for (const part of manifest.parts) {
      if (part.durationMs === null || part.tracks.length === 0) continue;
      const audioPath = join(
        sessionDir(this.deps.sessionsRoot, sessionId),
        CALL_AUDIO_DIR_NAME,
        callAudioPartDirName(part.index),
        CALL_AUDIO_FILENAME,
      );
      if (!existsSync(audioPath)) return "saved call audio is missing";
      for (const [trackIndex, info] of part.tracks.entries()) {
        if (!isCallAudioTrack(info.track)) continue;
        jobs.push({
          partIndex: part.index,
          trackIndex,
          audioPath,
          channel: info.track,
          durationMs: part.durationMs,
          partStartedAt: part.startedAt,
        });
      }
    }
    return jobs.length > 0 ? jobs : "no saved call audio";
  }

  /**
   * Writes only `refinement` while keeping whatever `refined` labels are
   * already on disk. If the existing sidecar cannot be read, nothing is
   * written rather than wiping its refined labels with an empty map.
   */
  private async writePreservingRefined(
    sessionId: string,
    refinement: SessionSpeakers["refinement"],
  ): Promise<void> {
    const current = await readSessionSpeakers(this.deps.sessionsRoot, sessionId).catch(() => null);
    if (!current) {
      log("warn", "diarization.refinementPreservedAfterReadFailure", { sessionId });
      return;
    }
    await this.writeState(sessionId, { ...current.refined }, refinement);
  }

  private async writeState(
    sessionId: string,
    refined: Record<string, VoiceId>,
    refinement: SessionSpeakers["refinement"],
    notify = true,
  ): Promise<void> {
    try {
      await writeSessionSpeakersRefinement(this.deps.sessionsRoot, sessionId, {
        refined,
        refinement,
      });
      if (notify) this.deps.onChanged?.(sessionId);
    } catch (error) {
      log("warn", "diarization.refinementWriteFailed", {
        sessionId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function defaultDiarizeTrack(deps: RefinementRunnerDeps): DiarizeTrackFn {
  return (request) =>
    withMkaTrackWav(request.audioPath, request.trackIndex, request.signal, (wavPath) =>
      runOfflineDiarizer(
        { userData: deps.userData },
        {
          wavPath,
          channel: request.channel,
          durationMs: request.durationMs,
          numSpeakers: request.numSpeakers,
          signal: request.signal,
          engineRunId: request.engineRunId,
        },
      ),
    );
}
