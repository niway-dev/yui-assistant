import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import type { CaptureChannelState } from "@shared/types";
import styles from "./meter.module.css";

/**
 * Every non-`active` state gets its own distinct label — "A channel that is
 * not captured must read distinctly 'off,' never look identical to a
 * captured-but-silent channel" (`docs/execution-plan.md` Phase 4). `active`
 * has no entry here on purpose: it is the one state that renders the moving
 * bar instead of a status word, so there is nothing to look up for it.
 */
const STATUS_LABEL_KEY: Record<Exclude<CaptureChannelState, "active">, MessageKey> = {
  available: "capture.statusOff",
  denied: "capture.statusDenied",
  unavailable: "capture.statusUnavailable",
};

/**
 * The rail's bar rows: a fixed silhouette the live level scales, so the row
 * reads as a waveform without a per-frame analyser. Static on purpose — the
 * shape never changes, only how tall it stands, which keeps a quiet channel
 * visibly quiet instead of animating noise.
 */
const BAR_SHAPE = [
  0.55, 0.8, 0.45, 0.95, 0.65, 0.4, 0.85, 1, 0.6, 0.5, 0.9, 0.7, 0.45, 0.8, 0.95, 0.55, 0.65, 0.85,
  0.4, 0.75, 1, 0.6, 0.5, 0.8,
] as const;

/** Tallest a bar stands, in px. */
const BAR_MAX = 18;
/** What a silent or absent channel's bars are — never zero, so the row keeps its shape. */
const BAR_FLOOR = 2;

interface MeterProps {
  /** Short channel label, e.g. "MIC" or "SYS" — deliberately not translated (`09-reimplementation-reference.md` §2 names them as literal tags, not prose). */
  label: string;
  state: CaptureChannelState;
  /** 0..1. Only read while `state === "active"`; ignored otherwise so a stale level from a channel that just stopped can never be mistaken for a live one. */
  level: number;
  /**
   * `ticks` is the original masked bar. `bars` is the rail's row: coloured
   * by `tone`, tall bars scaled by the level, flat dim bars plus the status
   * word when the channel is not live.
   */
  variant?: "ticks" | "bars";
  tone?: "me" | "call";
  /** The person muted this channel: bars stay flat and the word reads "Muted"; `data-state` keeps the real channel state. */
  muted?: boolean;
}

/**
 * One channel's live meter. `data-state` on the root, not just the fill's
 * width, is what makes "off" and "active-but-silent" impossible to confuse
 * in a screenshot or a snapshot test: a silent-but-active channel still
 * renders `data-state="active"` and an (empty) fill track, while every other
 * state renders a distinct status word instead of a bar at all.
 */
export function Meter({ label, state, level, variant = "ticks", tone, muted = false }: MeterProps) {
  const t = useTranslations();
  const isActive = state === "active";
  const live = isActive && !muted;
  const percent = live ? Math.round(Math.min(1, Math.max(0, level)) * 100) : 0;

  if (variant === "bars") {
    return (
      <div
        className={styles.barsMeter}
        data-state={state}
        data-tone={tone}
        data-muted={muted || undefined}
      >
        <span className={styles.barsLabel}>{label}</span>
        <div
          className={styles.bars}
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={label}
        >
          {BAR_SHAPE.map((shape, index) => (
            <span
              key={index}
              className={styles.bar}
              style={{
                height: live
                  ? `${Math.max(BAR_FLOOR, Math.round((percent / 100) * shape * BAR_MAX))}px`
                  : `${BAR_FLOOR}px`,
              }}
            />
          ))}
        </div>
        {muted ? (
          <span className={styles.barsStatus}>{t("capture.statusMuted")}</span>
        ) : (
          !isActive && <span className={styles.barsStatus}>{t(STATUS_LABEL_KEY[state])}</span>
        )}
      </div>
    );
  }

  return (
    <div className={styles.meter} data-state={state} data-muted={muted || undefined}>
      <span className={styles.label}>{label}</span>
      <div
        className={styles.track}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={label}
      >
        {live ? (
          <div className={styles.fill} style={{ width: `${percent}%` }} />
        ) : (
          <span className={styles.offGlyph}>
            {muted
              ? t("capture.statusMuted")
              : t(STATUS_LABEL_KEY[state as Exclude<CaptureChannelState, "active">])}
          </span>
        )}
      </div>
    </div>
  );
}
