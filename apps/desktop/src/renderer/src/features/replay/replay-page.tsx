import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { AudioLines, Captions, Lock, X } from "lucide-react";
import {
  callDurationMs,
  formatSpeakerTextLabel,
  resolveSessionSpeakers,
  voiceChannel,
  type CallAudioExportKind,
  type CallAudioManifest,
  type ReplayRate,
  type SessionEvent,
  type SessionSummary,
  type SpeakerTextCopy,
  type SessionSpeakers,
  type VoiceId,
} from "@shared/types";
import { sessionMinutes } from "@renderer/features/home/session-meta";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { Button } from "@renderer/ui/button";
import { createIpcAudioSource } from "./audio-source";
import { exportMixedAudio, exportTrackFilesOf } from "./create-engine";
import { ExportMenu, type ExportChoice, type TranscriptFormat } from "./export-menu";
import {
  clampView,
  fitView,
  followPlayhead,
  spanForZoom,
  zoomForSpan,
  zoomViewAt,
  type LaneView,
} from "./lane-layout";
import {
  activeSegmentAt,
  askMarkersFromEvents,
  displayText,
  formatBytes,
  formatClock,
  segmentBefore,
  segmentsFromEvents,
  toSrt,
  toTxt,
  toVtt,
  type AskMarker,
  type ReplaySegment,
} from "./replay-transcript";
import { ReplayPageContext, type ReplayPageControls } from "./replay-page-context";
import styles from "./replay.module.css";
import { SubtitleCard } from "./subtitle-card";
import { TranscriptPanel, unknownVoiceFilter, type TranscriptFilter } from "./transcript-panel";
import { Transport, type TransportHint } from "./transport";
import {
  combinedPart,
  partSeparators,
  remapMarkers,
  remapSegments,
  timelineFromAudio,
  timelineFromCall,
  timelinePartAt,
  toTimelineMs,
} from "./part-timeline";
import {
  playableParts,
  useCallAudioManifest,
  useCallEngine,
  usePartsPeaks,
  useReplaySpeakers,
  useSessionReview,
} from "./use-call-replay";
import { useReplaySnapshot } from "./use-replay-engine";
import { WaveformLanes } from "./waveform-lanes";

/** While dragging on the lanes, the engine seeks at most this often (design brief). */
export const SCRUB_SEEK_DEBOUNCE_MS = 80;
const TOAST_MS = 2_200;
const SKIP_SHORT_MS = 5_000;
const SKIP_LONG_MS = 30_000;

const TRANSCRIPT_MIME: Record<TranscriptFormat, string> = {
  txt: "text/plain",
  srt: "application/x-subrip",
  vtt: "text/vtt",
};

export interface ReplayPageProps {
  call: SessionSummary;
  events: readonly SessionEvent[];
  title: string;
  /** The meta line under the title (profile · date · duration · thread, and the digest badge). */
  meta: ReactNode;
  backLabel: string;
  onBack: () => void;
  /** The call's own actions (thread, delete call), placed after the replay's. */
  actions: ReactNode;
  /** An error from those actions, under the header. */
  notice?: ReactNode;
  /** What sits below the replay: the Summary, Answers and full record cards. */
  children?: ReactNode;
}

function exportBaseName(startedAt: number): string {
  const date = new Date(startedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `yui-call-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * Call replay (design `CallReplayScene`): a past call's two voices as lanes
 * with a transport, the transcript beside them following the playhead, and
 * the person's review (flags, edits). Without saved audio the same page keeps
 * the transcript, Review, filters and transcript export, and says why there
 * is nothing to play.
 */
export function ReplayPage({
  call,
  events,
  title,
  meta,
  backLabel,
  onBack,
  actions,
  notice,
  children,
}: ReplayPageProps) {
  const t = useTranslations();
  const locale = useLocale();
  const sessionId = call.sessionId;

  const { manifest, refresh: refreshManifest } = useCallAudioManifest(sessionId);
  // A resumed call (ADR-0083) plays its parts back to back on one timeline;
  // with one part every value below is exactly phase 1's.
  const parts = useMemo(() => playableParts(manifest ?? null), [manifest]);
  const part = useMemo(() => combinedPart(parts), [parts]);
  const hasAudio = part !== null;
  const durationMs = part?.durationMs ?? 0;
  const engine = useCallEngine(sessionId, manifest, parts);
  const snapshot = useReplaySnapshot(engine);
  const { peaks, loading: peaksLoading } = usePartsPeaks(sessionId, parts);
  const { review: reviewData, patch } = useSessionReview(sessionId);
  const {
    speakers,
    suggestions: speakerSuggestions,
    patch: patchSpeakers,
    redetect: redetectSpeakers,
    redetecting,
  } = useReplaySpeakers(sessionId, call.profileSlug, call.meetingSlug ?? null);
  const speakerCopy = useMemo<Partial<SpeakerTextCopy>>(
    () => ({
      me: t("replay.speakerMe"),
      them: t("replay.speakerThem"),
      numbered: (number: number) => t("speakers.numbered", { number }),
    }),
    [t],
  );
  const resolvedSpeakers = useMemo(
    () => resolveSessionSpeakers(events, speakers),
    [events, speakers],
  );
  const timeline = useMemo(
    () => (parts.length > 0 ? timelineFromAudio(parts) : timelineFromCall(call)),
    [parts, call],
  );
  const separators = useMemo(
    () =>
      partSeparators(timeline).map((separator) => ({
        atMs: separator.atMs,
        label: t("thread.partResumed", {
          part: separator.index + 1,
          time: formatClockTime(locale, separator.startedAt),
        }),
      })),
    [timeline, t, locale],
  );
  const formatPosition = useCallback(
    (ms: number): string => {
      const at = timelinePartAt(timeline, ms);
      return at
        ? t("replay.partClock", { part: at.part.index + 1, clock: formatClock(at.localMs) })
        : formatClock(ms);
    },
    [timeline, t],
  );

  const segments = useMemo(
    () =>
      remapSegments(
        segmentsFromEvents(events, call.startedAt, reviewData, speakers, speakerCopy),
        call.startedAt,
        timeline,
      ),
    [events, call.startedAt, reviewData, speakers, speakerCopy, timeline],
  );
  const markers = useMemo(
    () => remapMarkers(askMarkersFromEvents(events, call.startedAt), call.startedAt, timeline),
    [events, call.startedAt, timeline],
  );
  const capturedTracks = part?.tracks.map((info) => info.track) ?? [];
  const missingTracks = hasAudio
    ? (["me", "them"] as const).filter((track) => !capturedTracks.includes(track))
    : [];
  const multiVoice =
    resolvedSpeakers.voicesByChannel.me.length > 1 ||
    resolvedSpeakers.voicesByChannel.them.length > 1;
  const validFilters = useMemo(() => {
    if (!multiVoice) return new Set<TranscriptFilter>(["all", "me", "them", "flagged"]);
    const ids = new Set<TranscriptFilter>(["all", "flagged"]);
    for (const track of ["me", "them"] as const) {
      if (missingTracks.includes(track)) continue;
      const voices = resolvedSpeakers.voicesByChannel[track];
      if (voices.length > 0) {
        for (const voiceId of voices) ids.add(voiceId);
        if (segments.some((segment) => segment.track === track && segment.voiceId === null))
          ids.add(unknownVoiceFilter(track));
      } else if (segments.some((segment) => segment.track === track)) {
        ids.add(track);
      }
    }
    return ids;
  }, [multiVoice, missingTracks, resolvedSpeakers, segments]);

  const [reviewOn, setReviewOn] = useState(false);
  const [filter, setFilter] = useState<TranscriptFilter>("all");
  const [subtitles, setSubtitles] = useState(false);
  const [answer, setAnswer] = useState<AskMarker | null>(null);
  const [confirmingDeleteAudio, setConfirmingDeleteAudio] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (message: string, action?: { label: string; onClick: () => void }) => {
      setToast(action ? { message, action } : { message });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
    },
    [],
  );
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // Stage B refinement status arrives on the sidecar: announce the outcome.
  // A cancelled or superseded run restores the previous refinement, so a
  // "complete" only counts when its completedAt moved since the run started.
  const previousRefinement = useRef(speakers.refinement);
  useEffect(() => {
    const previous = previousRefinement.current;
    const current = speakers.refinement;
    if (current.status === "running" && previous.status === "running") return;
    if (current.status === "running") {
      previousRefinement.current = {
        ...current,
        completedAt: current.completedAt ?? previous.completedAt,
      };
      return;
    }
    previousRefinement.current = current;
    if (previous.status !== "running") return;
    if (current.status === "complete") {
      if (current.completedAt !== previous.completedAt) showToast(t("speakers.redetectDone"));
    } else if (current.status === "failed") showToast(t("speakers.redetectFailed"));
    else if (current.status === "skipped")
      showToast(
        current.lastError
          ? t("speakers.redetectSkipped", { reason: current.lastError })
          : t("speakers.redetectFailed"),
      );
  }, [speakers.refinement, showToast, t]);

  // When the pill set changes (a voice merged away, or multi-voice mode flips),
  // a filter that is no longer a pill returns to every speaker.
  useEffect(() => {
    if (!validFilters.has(filter)) setFilter("all");
  }, [filter, validFilters]);

  // ---------------------------------------------------------------- position, scrub, view

  const [scrub, setScrub] = useState<{ ms: number; wasPlaying: boolean } | null>(null);
  const scrubTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playing = snapshot?.state === "playing";
  const positionMs = scrub ? scrub.ms : (snapshot?.positionMs ?? 0);

  const [view, setView] = useState<LaneView>(() => fitView(durationMs));
  useEffect(() => setView(fitView(durationMs)), [durationMs]);
  useEffect(() => {
    if (playing && !scrub) setView((current) => followPlayhead(current, durationMs, positionMs));
  }, [playing, scrub, positionMs, durationMs]);
  const onViewChange = useCallback(
    (next: LaneView) => setView(clampView(next, durationMs)),
    [durationMs],
  );

  const active = hasAudio ? activeSegmentAt(segments, positionMs) : null;

  const seek = useCallback(
    (ms: number) => {
      if (!engine) return;
      void engine.seek(Math.min(durationMs, Math.max(0, ms)));
    },
    [engine, durationMs],
  );

  const onScrubStart = (ms: number): void => {
    if (!engine) return;
    if (playing) engine.pause();
    engine.setLoop(null);
    setAnswer(null);
    setScrub({ ms, wasPlaying: playing });
    seek(ms);
  };
  const onScrubMove = (ms: number): void => {
    setScrub((current) => (current ? { ...current, ms } : current));
    if (scrubTimer.current) clearTimeout(scrubTimer.current);
    scrubTimer.current = setTimeout(() => seek(ms), SCRUB_SEEK_DEBOUNCE_MS);
  };
  const onScrubEnd = (ms: number): void => {
    if (scrubTimer.current) clearTimeout(scrubTimer.current);
    scrubTimer.current = null;
    const resume = scrub?.wasPlaying ?? false;
    setScrub(null);
    if (!engine) return;
    void engine.seek(Math.min(durationMs, Math.max(0, ms))).then(() => {
      if (resume) void engine.play();
    });
  };
  useEffect(
    () => () => {
      if (scrubTimer.current) clearTimeout(scrubTimer.current);
    },
    [],
  );

  // ---------------------------------------------------------------- highlight (recap evidence)

  const [highlight, setHighlight] = useState<{ key: string; nonce: number } | null>(null);
  const highlightSegment = useCallback((key: string) => {
    // Every speaker, so the segment is on the list to scroll to.
    setFilter("all");
    setHighlight((current) => ({ key, nonce: (current?.nonce ?? 0) + 1 }));
  }, []);
  const multiPart = timeline.parts.length > 1;
  const controls = useMemo<ReplayPageControls>(
    () => ({
      hasAudio,
      startedAt: call.startedAt,
      // The same mapping `remapSegments` puts the transcript on.
      positionOf: (t: number) => (multiPart ? toTimelineMs(timeline, t) : t - call.startedAt),
      formatPosition: (ms: number) => (multiPart ? formatPosition(ms) : formatClock(ms)),
      seek,
      highlightSegment,
      highlightedKey: highlight?.key ?? null,
    }),
    [
      hasAudio,
      call.startedAt,
      multiPart,
      timeline,
      formatPosition,
      seek,
      highlightSegment,
      highlight?.key,
    ],
  );

  const togglePlay = useCallback(() => {
    if (!engine) return;
    engine.setLoop(null);
    if (engine.snapshot().state === "playing") engine.pause();
    else void engine.play();
  }, [engine]);

  const skip = useCallback(
    (delta: number) => {
      if (!engine) return;
      seek(engine.snapshot().positionMs + delta);
    },
    [engine, seek],
  );

  const playFrom = (segment: ReplaySegment): void => {
    if (!engine) return;
    engine.setLoop(null);
    setAnswer(null);
    void engine.seek(segment.startMs).then(() => engine.play());
  };
  const loopSegment = (segment: ReplaySegment): void => {
    if (!engine) return;
    // `setLoop` does not seek: seek first, then loop, then play.
    void engine.seek(segment.startMs).then(() => {
      engine.setLoop([segment.startMs, segment.endMs]);
      return engine.play();
    });
  };

  // Keys: space play/pause, ←/→ ±5 s, ⇧←/→ ±30 s. Not while typing, not
  // under a dialog. Space is handled on keydown and its keyup default is
  // cancelled, so a focused button is not clicked as well.
  useEffect(() => {
    if (!hasAudio) return;
    let swallowSpaceUp = false;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('[role="alertdialog"], [role="dialog"]')) return;
      if (event.key === " " || event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) togglePlay();
        swallowSpaceUp = true;
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const step = event.shiftKey ? SKIP_LONG_MS : SKIP_SHORT_MS;
        skip(event.key === "ArrowLeft" ? -step : step);
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (swallowSpaceUp && (event.key === " " || event.code === "Space")) {
        event.preventDefault();
        swallowSpaceUp = false;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [hasAudio, togglePlay, skip]);

  // ---------------------------------------------------------------- review

  const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

  const toggleFlag = (segment: ReplaySegment): void => {
    const flagged = !segment.flagged;
    void patch({ key: segment.key, flagged }).then(
      () =>
        showToast(
          t(flagged ? "replay.markedWrong" : "replay.unmarkedWrong", {
            time: formatClock(segment.startMs),
          }),
        ),
      (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
    );
  };
  const saveEdit = (segment: ReplaySegment, editedText: string | null): void => {
    if (editedText === null && segment.editedText === undefined) return;
    void patch({ key: segment.key, editedText }).then(
      () => showToast(t(editedText === null ? "replay.editRestored" : "replay.editSaved")),
      (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
    );
  };

  const speakerLabelAfter = useCallback(
    (next: SessionSpeakers, voiceId: VoiceId): string =>
      formatSpeakerTextLabel(
        resolveSessionSpeakers(events, next).resolveVoice(voiceChannel(voiceId), voiceId),
        speakerCopy,
      ),
    [events, speakerCopy],
  );
  const renameSpeaker = (voiceId: VoiceId, name: string | null): void => {
    void patchSpeakers({ op: "rename", voiceId, name }).then(
      () =>
        showToast(
          name !== null ? t("speakers.toastRenamed", { name }) : t("speakers.toastReassigned"),
        ),
      (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
    );
  };
  const mergeSpeaker = (from: VoiceId, into: VoiceId): void => {
    void patchSpeakers({ op: "merge", from, into }).then(
      (next) =>
        // Name the target as it reads after the merge: a channel left with one
        // voice drops its number ("Speaker 2" becomes "Them").
        showToast(t("speakers.toastMerged", { name: speakerLabelAfter(next, into) }), {
          label: t("speakers.undoMerge"),
          onClick: () => {
            void patchSpeakers({ op: "unmerge", voiceId: from }).then(
              () => setToast(null),
              (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
            );
          },
        }),
      (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
    );
  };
  const reassignSpeaker = (key: string, voiceId: VoiceId): void => {
    void patchSpeakers({ op: "override", key, voiceId }).then(
      () => showToast(t("speakers.toastReassigned")),
      (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
    );
  };
  const requestRedetect = (numSpeakersHint: number | null): void => {
    // The invoke resolves only when the run is over, and the sidecar's status
    // change announces the outcome: say "running" now, and only a failed request after.
    showToast(t("speakers.redetectRunning"));
    void redetectSpeakers(numSpeakersHint).then((ok) => {
      if (!ok) showToast(t("speakers.redetectFailed"));
    });
  };

  // ---------------------------------------------------------------- export, delete audio

  const baseName = exportBaseName(call.startedAt);

  const saveFile = async (
    kind: CallAudioExportKind,
    suggestedName: string,
    mimeType: string,
    bytes: Uint8Array,
  ): Promise<boolean> => {
    const { savedTo, refused } = await window.api.callAudio.saveExport({
      sessionId,
      kind,
      suggestedName,
      mimeType,
      bytes,
    });
    if (refused === "session-active") showToast(t("replay.exportDuringCall"));
    else if (savedTo) showToast(t("replay.exportSaved", { name: suggestedName }));
    return savedTo !== null;
  };

  const onExport = (choice: ExportChoice): void => {
    const run = async (): Promise<void> => {
      if (choice.kind === "transcript") {
        const format = choice.format;
        const text =
          format === "txt" ? toTxt(segments) : format === "srt" ? toSrt(segments) : toVtt(segments);
        await saveFile(
          "transcript",
          `${baseName}.${format}`,
          TRANSCRIPT_MIME[format],
          new TextEncoder().encode(text),
        );
        return;
      }
      if (!manifest || !part) return;
      // A resumed call exports the part under the playhead, named for it.
      const at = parts.length > 1 ? timelinePartAt(timeline, positionMs) : null;
      const exported = (at ? parts[at.position] : parts[0]) ?? part;
      const name = at ? `${baseName}-part-${exported.index + 1}` : baseName;
      showToast(t("replay.exporting"));
      const source = createIpcAudioSource(sessionId, exported);
      if (choice.kind === "audio-mixed") {
        const bytes = await exportMixedAudio(source, manifest, exported.index);
        await saveFile("audio-mixed", `${name}.wav`, "audio/wav", bytes);
      } else {
        // One save dialog per voice, one after the other: `-me`, then `-them`.
        // Cancelling one dialog stops the rest rather than asking again.
        // A resumed call's are named for the part: `<base>-part-2-me.opus`.
        for (const file of await exportTrackFilesOf(source, manifest, exported.index)) {
          const fileName = `${name}-${file.track}.opus`;
          if (!(await saveFile("audio-tracks", fileName, "audio/ogg", file.bytes))) break;
        }
      }
    };
    void run().catch((error: unknown) =>
      showToast(t("replay.exportFailed", { message: messageOf(error) })),
    );
  };

  const deleteAudio = (): void => {
    setConfirmingDeleteAudio(false);
    engine?.pause();
    void window.api.callAudio.delete(sessionId).then(
      () => {
        refreshManifest();
        showToast(t("replay.audioDeleted"));
      },
      (error: unknown) => showToast(t("replay.saveFailed", { message: messageOf(error) })),
    );
  };

  // ---------------------------------------------------------------- render

  const hint: TransportHint = scrub
    ? "scrubbing"
    : snapshot?.loop
      ? "looping"
      : playing
        ? null
        : "paused";
  const zoom = zoomForSpan(view.spanMs, durationMs);
  const subtitleMode = subtitles && hasAudio;
  const minutes = sessionMinutes(0, call.endedAt === null ? 0 : callDurationMs(call));
  const answerFollowed = answer ? segmentBefore(segments, answer.atMs) : null;

  return (
    <div className={styles.replay}>
      <button type="button" className={styles.backLink} onClick={onBack}>
        {t("history.backTo", { name: backLabel })}
      </button>

      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>{title}</h2>
          {meta}
        </div>
        <div className={styles.headerActions}>
          {hasAudio && (
            <span className={styles.savedChip}>
              <Lock size={11} aria-hidden="true" />
              {t("replay.savedOnThisMac")}
            </span>
          )}
          {hasAudio && (
            <button
              type="button"
              className={styles.headerButton}
              aria-pressed={subtitles}
              onClick={() => setSubtitles((value) => !value)}
            >
              <Captions size={14} aria-hidden="true" />
              {t("replay.subtitles")}
            </button>
          )}
          <ExportMenu
            hasAudio={hasAudio}
            hasBothTracks={missingTracks.length === 0 && capturedTracks.length === 2}
            onExport={onExport}
          />
          {actions}
          {hasAudio && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmingDeleteAudio(true)}
            >
              {t("replay.deleteAudio")}
            </Button>
          )}
        </div>
      </header>
      {notice}

      <div className={styles.body} data-subtitles={subtitleMode || undefined}>
        <div className={styles.stage}>
          {part && (
            <>
              <WaveformLanes
                part={part}
                durationMs={durationMs}
                peaks={peaks}
                peaksLoading={peaksLoading}
                positionMs={positionMs}
                view={view}
                onViewChange={onViewChange}
                snapshot={snapshot}
                markers={markers}
                onMarker={(marker) => {
                  setAnswer(marker);
                  seek(marker.atMs);
                }}
                onScrubStart={onScrubStart}
                onScrubMove={onScrubMove}
                onScrubEnd={onScrubEnd}
                onMute={(track) =>
                  engine?.setMuted(track, !(snapshot?.tracks[track]?.muted ?? false))
                }
                onSolo={(track) => engine?.setSolo(snapshot?.solo === track ? null : track)}
                onGain={(track, gain) => engine?.setGain(track, gain)}
                separators={separators}
              />
              <Transport
                playing={playing}
                positionMs={positionMs}
                durationMs={durationMs}
                hint={hint}
                rate={snapshot?.rate ?? 1}
                zoom={zoom}
                spanMs={view.spanMs}
                formatPosition={multiPart ? formatPosition : undefined}
                onPlayPause={togglePlay}
                onSkip={skip}
                onRate={(rate: ReplayRate) => engine?.setRate(rate)}
                onZoom={(value) =>
                  setView((current) =>
                    zoomViewAt(current, durationMs, spanForZoom(value, durationMs), positionMs),
                  )
                }
              />
              {snapshot?.state === "error" && (
                <p className={styles.engineError} role="alert">
                  {t("replay.engineError", { message: snapshot.error ?? "" })}
                </p>
              )}
            </>
          )}

          {manifest !== undefined && !part && <NoAudioCard manifest={manifest} />}

          {answer && (
            <section
              className={styles.answerCard}
              aria-label={t("replay.askMarker", { time: formatClock(answer.atMs) })}
            >
              <div className={styles.answerHead}>
                <span className={styles.answerDot} aria-hidden="true" />
                <span className={styles.answerTitle}>
                  {t("replay.askMarker", { time: formatClock(answer.atMs) })}
                </span>
                <span className={styles.spacer} />
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={t("replay.closeAnswer")}
                  onClick={() => setAnswer(null)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              {answerFollowed && (
                <p className={styles.answerSource}>
                  {t("replay.answerBasedOn")} ·{" "}
                  <span data-track={answerFollowed.track} className={styles.answerSpeaker}>
                    {answerFollowed.speakerLabel}
                  </span>{" "}
                  “{displayText(answerFollowed)}” · {formatClock(answerFollowed.startMs)}
                </p>
              )}
              {answer.question && <p className={styles.answerQuestion}>{answer.question}</p>}
              <AnswerMarkdown text={answer.answer} />
            </section>
          )}

          {subtitleMode && <SubtitleCard segment={active} positionMs={positionMs} />}
        </div>

        {!subtitleMode && (
          <TranscriptPanel
            segments={segments}
            activeKey={active?.key ?? null}
            positionMs={positionMs}
            playing={playing}
            minutes={minutes}
            canPlay={hasAudio}
            missingTracks={missingTracks}
            review={reviewOn}
            onReviewChange={setReviewOn}
            filter={filter}
            onFilterChange={setFilter}
            onPlayFrom={playFrom}
            onLoop={loopSegment}
            onToggleFlag={toggleFlag}
            onSaveEdit={saveEdit}
            separators={separators}
            highlightKey={highlight?.key ?? null}
            highlightNonce={highlight?.nonce ?? 0}
            resolved={resolvedSpeakers}
            speakers={speakers}
            speakerSuggestions={speakerSuggestions}
            refining={redetecting || speakers.refinement.status === "running"}
            redetecting={redetecting}
            onRenameSpeaker={renameSpeaker}
            onMergeSpeaker={mergeSpeaker}
            onReassignSpeaker={reassignSpeaker}
            onRedetect={requestRedetect}
          />
        )}
      </div>

      <ReplayPageContext.Provider value={controls}>{children}</ReplayPageContext.Provider>

      {confirmingDeleteAudio && part && (
        <ConfirmDialog
          title={t("replay.deleteAudioTitle")}
          description={
            part.bytes !== null
              ? t("replay.deleteAudioBody", { size: formatBytes(part.bytes, locale) })
              : t("replay.deleteAudioBodyNoSize")
          }
          confirmLabel={t("replay.deleteAudioConfirm")}
          onCancel={() => setConfirmingDeleteAudio(false)}
          onConfirm={deleteAudio}
        />
      )}

      {toast && (
        <div className={styles.toast} role="status">
          {toast.message}
          {toast.action && (
            <button type="button" className={styles.toastAction} onClick={toast.action.onClick}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function NoAudioCard({ manifest }: { manifest: CallAudioManifest | null }) {
  const t = useTranslations();
  let title: string;
  let body: string;
  if (manifest === null) {
    title = t("replay.noAudioTitle");
    body = t("replay.noAudioBody");
  } else if (manifest.status === "deleted") {
    title = t("replay.deletedTitle");
    body =
      manifest.deleteReason === "retention"
        ? t("replay.deletedRetentionBody")
        : t("replay.deletedBody");
  } else {
    title = t("replay.unfinishedTitle");
    body = t("replay.unfinishedBody");
  }
  return (
    <div className={styles.noAudio} data-testid="replay-no-audio">
      <span className={styles.noAudioIcon} aria-hidden="true">
        <AudioLines size={16} />
      </span>
      <div>
        <p className={styles.noAudioTitle}>{title}</p>
        <p className={styles.noAudioBody}>{body}</p>
      </div>
    </div>
  );
}
