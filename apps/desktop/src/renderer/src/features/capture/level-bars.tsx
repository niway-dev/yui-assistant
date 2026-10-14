import styles from "./level-bars.module.css";

/** A fixed silhouette the live level scales, so a handful of bars reads as a waveform without a per-frame analyser. */
const SHAPE = [0.6, 1, 0.75, 0.9, 0.5, 0.8] as const;

/** Tallest a bar stands, in px, and what a silent or absent channel's bars are — never zero, so the row keeps its shape. */
const BAR_MAX = 14;
const BAR_FLOOR = 2;

/** Bar heights in px for a level, pure so the shape can be asserted without a layout engine. */
export function levelBarHeights(count: number, level: number, live: boolean): number[] {
  const clamped = Math.min(1, Math.max(0, level));
  return Array.from({ length: count }, (_, index) => {
    if (!live) return BAR_FLOOR;
    const shape = SHAPE[index % SHAPE.length]!;
    return Math.max(BAR_FLOOR, Math.round(clamped * shape * BAR_MAX));
  });
}

/**
 * The small live level on the rail's microphone trigger (four bars) and on the
 * selected row of its menu (five). It is the same reading the rail's ME audio
 * row shows (`Meter variant="bars"`), just compact enough to sit inside a row:
 * `role="meter"` with the percentage, flat and dim while the channel is not
 * live so it can never be mistaken for a quiet live one.
 */
export function LevelBars({
  count,
  level,
  live,
  label,
}: {
  count: number;
  level: number;
  live: boolean;
  label: string;
}) {
  const percent = live ? Math.round(Math.min(1, Math.max(0, level)) * 100) : 0;
  return (
    <span
      className={styles.bars}
      data-live={live || undefined}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      {levelBarHeights(count, level, live).map((height, index) => (
        <span key={index} className={styles.bar} style={{ height: `${height}px` }} />
      ))}
    </span>
  );
}
