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

interface MeterProps {
  /** Short channel label, e.g. "MIC" or "SYS" — deliberately not translated (`09-reimplementation-reference.md` §2 names them as literal tags, not prose). */
  label: string;
  state: CaptureChannelState;
  /** 0..1. Only read while `state === "active"`; ignored otherwise so a stale level from a channel that just stopped can never be mistaken for a live one. */
  level: number;
}

/**
 * One channel's live meter. `data-state` on the root, not just the fill's
 * width, is what makes "off" and "active-but-silent" impossible to confuse
 * in a screenshot or a snapshot test: a silent-but-active channel still
 * renders `data-state="active"` and an (empty) fill track, while every other
 * state renders a distinct status word instead of a bar at all.
 */
export function Meter({ label, state, level }: MeterProps) {
  const t = useTranslations();
  const isActive = state === "active";
  const percent = isActive ? Math.round(Math.min(1, Math.max(0, level)) * 100) : 0;

  return (
    <div className={styles.meter} data-state={state}>
      <span className={styles.label}>{label}</span>
      <div
        className={styles.track}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={isActive ? percent : 0}
        aria-label={label}
      >
        {isActive ? (
          <div className={styles.fill} style={{ width: `${percent}%` }} />
        ) : (
          <span className={styles.offGlyph}>{t(STATUS_LABEL_KEY[state])}</span>
        )}
      </div>
    </div>
  );
}
