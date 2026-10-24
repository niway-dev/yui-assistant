import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  CALL_AUDIO_TRACKS,
  callAudioTrackPosition,
  type CallAudioGap,
  type CallAudioPart,
  type CallAudioTrack,
  type ReplayEngineSnapshot,
} from "@shared/types";
import {
  BAR_WIDTH_PX,
  laneTicks,
  peakBars,
  spanPercent,
  wheelSpan,
  xToMs,
  zoomViewAt,
  type LaneView,
} from "./lane-layout";
import { formatClock, type AskMarker } from "./replay-transcript";
import styles from "./replay.module.css";

export const LANE_HEIGHT_PX = 64;

export interface WaveformLanesProps {
  part: CallAudioPart;
  durationMs: number;
  peaks: Int8Array | null;
  peaksLoading: boolean;
  positionMs: number;
  view: LaneView;
  onViewChange: (view: LaneView) => void;
  snapshot: ReplayEngineSnapshot | null;
  markers: readonly AskMarker[];
  onMarker: (marker: AskMarker) => void;
  /** Pointer down on a lane. */
  onScrubStart: (ms: number) => void;
  /** Pointer moves while down; the page debounces the engine seek. */
  onScrubMove: (ms: number) => void;
  /** Pointer released: the final position. */
  onScrubEnd: (ms: number) => void;
  onMute: (track: CallAudioTrack) => void;
  onSolo: (track: CallAudioTrack) => void;
  onGain: (track: CallAudioTrack, gain: number) => void;
  /** Where each later part of a resumed call begins (ADR-0083), labelled "Part 2 · resumed 13:40". */
  separators?: readonly { atMs: number; label: string }[];
}

/**
 * The two voices as waveform lanes (design `CallReplayScene`): a tick row, a
 * lane per track drawn on a `<canvas>` from `peaks.bin`, gaps as hatched
 * bands, Yui's answers as dots on the top lane, and one playhead across both.
 * Click or drag anywhere on a lane to seek; ⌥ + wheel zooms around the cursor.
 */
export function WaveformLanes(props: WaveformLanesProps) {
  const { part, view, onViewChange, durationMs, positionMs } = props;
  const t = useTranslations();
  const lanesRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  // ⌥ + wheel: zoom centred on the cursor. Native and non-passive, so the
  // page does not scroll at the same time.
  useEffect(() => {
    const element = lanesRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent): void => {
      if (!event.altKey) return;
      const wave = element.querySelector<HTMLElement>("[data-wave]");
      if (!wave) return;
      event.preventDefault();
      const rect = wave.getBoundingClientRect();
      const current = viewRef.current;
      const anchor = xToMs(event.clientX - rect.left, current, rect.width);
      onViewChange(
        zoomViewAt(current, durationMs, wheelSpan(current.spanMs, event.deltaY), anchor),
      );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [durationMs, onViewChange]);

  const present = CALL_AUDIO_TRACKS.filter((track) => callAudioTrackPosition(part, track) >= 0);
  const markerTrack = present[0];
  const playheadFraction = (positionMs - view.startMs) / view.spanMs;
  const playheadVisible = playheadFraction >= 0 && playheadFraction <= 1;

  return (
    <div className={styles.lanesBlock}>
      <div className={styles.ticks} aria-hidden="true">
        {laneTicks(view).map((tick, index) => (
          <span
            key={index}
            className={styles.tick}
            style={{ left: `${tick.fraction * 100}%` }}
            data-edge={index === 0 ? "start" : index === 6 ? "end" : undefined}
          >
            {formatClock(tick.ms)}
          </span>
        ))}
      </div>
      <div ref={lanesRef} className={styles.lanes} role="group" aria-label={t("replay.lanesLabel")}>
        {CALL_AUDIO_TRACKS.map((track) => {
          const position = callAudioTrackPosition(part, track);
          const info = position >= 0 ? part.tracks[position] : undefined;
          return info ? (
            <Lane
              key={track}
              {...props}
              track={track}
              source={
                info.device ??
                (info.source === "mic" ? t("replay.sourceMic") : t("replay.sourceCallAudio"))
              }
              withMarkers={track === markerTrack}
            />
          ) : (
            <MissingLane key={track} track={track} />
          );
        })}
        {props.separators?.map((separator) => {
          const fraction = (separator.atMs - view.startMs) / view.spanMs;
          if (fraction < 0 || fraction > 1) return null;
          return (
            <div
              key={separator.atMs}
              className={styles.partSeparator}
              data-testid="replay-part-separator"
              style={{ ["--fraction" as string]: fraction.toFixed(5) }}
            >
              <span className={styles.partSeparatorLabel}>{separator.label}</span>
            </div>
          );
        })}
        {playheadVisible && (
          <div
            className={styles.playhead}
            data-testid="replay-playhead"
            style={{ ["--fraction" as string]: playheadFraction.toFixed(5) }}
            aria-hidden="true"
          >
            <span className={styles.playheadHead} />
          </div>
        )}
      </div>
    </div>
  );
}

function useTrackName(track: CallAudioTrack): string {
  const t = useTranslations();
  return track === "me" ? t("replay.speakerMe") : t("replay.speakerThem");
}

function MissingLane({ track }: { track: CallAudioTrack }) {
  const t = useTranslations();
  const name = useTrackName(track);
  return (
    <div className={styles.lane} data-track={track} data-missing="true">
      <div className={styles.laneLabel}>
        <div className={styles.laneName}>
          <span className={styles.laneDot} aria-hidden="true" />
          <span>{name}</span>
        </div>
      </div>
      <div className={styles.laneWave}>
        <p className={styles.notCaptured}>{t("replay.notCaptured")}</p>
      </div>
    </div>
  );
}

function Lane({
  track,
  source,
  withMarkers,
  part,
  peaks,
  peaksLoading,
  positionMs,
  view,
  snapshot,
  markers,
  onMarker,
  onScrubStart,
  onScrubMove,
  onScrubEnd,
  onMute,
  onSolo,
  onGain,
}: WaveformLanesProps & { track: CallAudioTrack; source: string; withMarkers: boolean }) {
  const t = useTranslations();
  const name = useTrackName(track);
  const mixer = snapshot?.tracks[track] ?? { gain: 1, muted: false };
  const solo = snapshot?.solo ?? null;
  const silenced = mixer.muted || (solo !== null && solo !== track);
  const dragging = useRef(false);

  const msAt = (event: PointerEvent<HTMLDivElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    return xToMs(event.clientX - rect.left, view, rect.width);
  };

  const gaps = part.gaps.filter((gap) => gap.track === null || gap.track === track);

  return (
    <div className={styles.lane} data-track={track} data-silenced={silenced || undefined}>
      <div className={styles.laneLabel}>
        <div className={styles.laneName}>
          <span className={styles.laneDot} aria-hidden="true" />
          <span>{name}</span>
          <span className={styles.laneSource}>· {source}</span>
        </div>
        <div className={styles.laneMixer}>
          <button
            type="button"
            className={styles.mixerButton}
            aria-label={t("replay.mute", { name })}
            aria-pressed={mixer.muted}
            onClick={() => onMute(track)}
          >
            M
          </button>
          <button
            type="button"
            className={styles.mixerButton}
            aria-label={t("replay.solo", { name })}
            aria-pressed={solo === track}
            onClick={() => onSolo(track)}
          >
            S
          </button>
          <input
            type="range"
            className={styles.volume}
            aria-label={t("replay.volume", { name })}
            min={0}
            max={1}
            step={0.05}
            value={mixer.gain}
            style={{ ["--value" as string]: `${mixer.gain * 100}%` }}
            onChange={(event) => onGain(track, Number(event.target.value))}
          />
        </div>
      </div>
      <div
        className={styles.laneWave}
        data-wave
        data-testid={`replay-lane-${track}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          dragging.current = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          onScrubStart(msAt(event));
        }}
        onPointerMove={(event) => {
          if (dragging.current) onScrubMove(msAt(event));
        }}
        onPointerUp={(event) => {
          if (!dragging.current) return;
          dragging.current = false;
          onScrubEnd(msAt(event));
        }}
        onPointerCancel={(event) => {
          if (!dragging.current) return;
          dragging.current = false;
          onScrubEnd(msAt(event));
        }}
      >
        {peaksLoading || !peaks ? (
          <div
            className={styles.laneSkeleton}
            data-loading={peaksLoading || undefined}
            aria-label={peaksLoading ? t("replay.lanesLoading") : undefined}
            role={peaksLoading ? "status" : undefined}
          />
        ) : (
          <WaveCanvas
            peaks={peaks}
            trackCount={part.tracks.length}
            trackIndex={callAudioTrackPosition(part, track)}
            view={view}
            positionMs={positionMs}
            silenced={silenced}
          />
        )}
        {gaps.map((gap, index) => (
          <GapBand key={index} gap={gap} view={view} />
        ))}
        {withMarkers &&
          markers.map((marker) => {
            const at = spanPercent(marker.atMs, marker.atMs + 1, view);
            if (!at) return null;
            return (
              <button
                key={marker.key}
                type="button"
                className={styles.askMarker}
                style={{ left: `${at.left}%` }}
                aria-label={t("replay.askMarker", { time: formatClock(marker.atMs) })}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => onMarker(marker)}
              />
            );
          })}
      </div>
    </div>
  );
}

function GapBand({ gap, view }: { gap: CallAudioGap; view: LaneView }) {
  const t = useTranslations();
  const at = spanPercent(gap.startMs, gap.endMs, view);
  if (!at) return null;
  const label =
    gap.reason === "paused"
      ? t("replay.gapPaused")
      : gap.reason === "dropout"
        ? t("replay.gapDropout")
        : t("replay.gapNotCaptured");
  return (
    <div
      className={styles.gapBand}
      style={{ left: `${at.left}%`, width: `${at.width}%` }}
      role="img"
      aria-label={label}
      data-reason={gap.reason}
    />
  );
}

/** Paints one lane's bars. The geometry comes from `lane-layout.ts`; this only draws. */
function WaveCanvas({
  peaks,
  trackCount,
  trackIndex,
  view,
  positionMs,
  silenced,
}: {
  peaks: Int8Array;
  trackCount: number;
  trackIndex: number;
  view: LaneView;
  positionMs: number;
  silenced: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || trackIndex < 0) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(LANE_HEIGHT_PX * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, LANE_HEIGHT_PX);
    const color = getComputedStyle(canvas).getPropertyValue("--lane-color").trim() || "#ffffff";
    context.fillStyle = color;
    const bars = peakBars(peaks, trackCount, trackIndex, view, width, LANE_HEIGHT_PX, positionMs);
    const middle = LANE_HEIGHT_PX / 2;
    for (const bar of bars) {
      context.globalAlpha = silenced ? 0.18 : bar.past ? 0.95 : 0.45;
      context.fillRect(bar.x, middle - bar.height / 2, BAR_WIDTH_PX, bar.height);
    }
    context.globalAlpha = 1;
  }, [peaks, trackCount, trackIndex, view, width, positionMs, silenced]);

  return <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />;
}
