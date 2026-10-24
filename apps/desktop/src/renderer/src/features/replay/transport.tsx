import { useTranslations } from "@invisible-assistant/i18n";
import { Pause, Play, RotateCcw, RotateCw, ZoomIn } from "lucide-react";
import { REPLAY_RATES, type ReplayRate } from "@shared/types";
import { formatClock } from "./replay-transcript";
import styles from "./replay.module.css";

export type TransportHint = "paused" | "looping" | "scrubbing" | null;

export interface TransportProps {
  playing: boolean;
  positionMs: number;
  durationMs: number;
  hint: TransportHint;
  rate: ReplayRate;
  /** 0 = Fit, 1 = 30 s across. */
  zoom: number;
  /** The view's span, for the "m:ss view" label. */
  spanMs: number;
  onPlayPause: () => void;
  onSkip: (deltaMs: number) => void;
  onRate: (rate: ReplayRate) => void;
  onZoom: (zoom: number) => void;
  /** The position's readout; `part · mm:ss` for a resumed call (ADR-0083). Default: the plain clock. */
  formatPosition?: (positionMs: number) => string;
}

/** ⟲ 10 s · play/pause · ⟳ 10 s · time · state · speed · zoom (design `CallReplayScene`). */
export function Transport({
  playing,
  positionMs,
  durationMs,
  hint,
  rate,
  zoom,
  spanMs,
  onPlayPause,
  onSkip,
  onRate,
  onZoom,
  formatPosition = formatClock,
}: TransportProps) {
  const t = useTranslations();
  const hintText =
    hint === "paused"
      ? t("replay.statePaused")
      : hint === "looping"
        ? t("replay.stateLooping")
        : hint === "scrubbing"
          ? t("replay.stateScrubbing")
          : null;

  return (
    <div className={styles.transport}>
      <button
        type="button"
        className={styles.transportButton}
        aria-label={t("replay.back10")}
        onClick={() => onSkip(-10_000)}
      >
        <RotateCcw size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.playButton}
        aria-label={playing ? t("replay.pause") : t("replay.play")}
        onClick={onPlayPause}
      >
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={styles.transportButton}
        aria-label={t("replay.forward10")}
        onClick={() => onSkip(10_000)}
      >
        <RotateCw size={14} aria-hidden="true" />
      </button>
      <span className={styles.clock} data-testid="replay-clock">
        <span className={styles.clockNow}>{formatPosition(positionMs)}</span>
        <span className={styles.clockTotal}> / {formatClock(durationMs)}</span>
      </span>
      {hintText && <span className={styles.stateHint}>· {hintText}</span>}
      <span className={styles.spacer} />
      <div className={styles.segmented} role="group" aria-label={t("replay.speed")}>
        {REPLAY_RATES.map((value) => (
          <button
            key={value}
            type="button"
            className={`${styles.segment} ${styles.mono}`}
            aria-pressed={rate === value}
            onClick={() => onRate(value)}
          >
            {value}×
          </button>
        ))}
      </div>
      <label className={styles.zoom}>
        <ZoomIn size={13} aria-hidden="true" />
        <input
          type="range"
          className={styles.zoomSlider}
          aria-label={t("replay.zoom")}
          min={0}
          max={1}
          step={0.01}
          value={zoom}
          style={{ ["--value" as string]: `${zoom * 100}%` }}
          onChange={(event) => onZoom(Number(event.target.value))}
        />
        <span className={styles.mono}>
          {zoom < 0.02 ? t("replay.zoomFit") : t("replay.zoomView", { span: formatClock(spanMs) })}
        </span>
      </label>
    </div>
  );
}
