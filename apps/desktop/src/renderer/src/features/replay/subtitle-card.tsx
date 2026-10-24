import { useTranslations } from "@invisible-assistant/i18n";
import { displayText, splitAtWord, type ReplaySegment } from "./replay-transcript";
import styles from "./replay.module.css";

/** Subtitle mode: the line being spoken, large and centred, the word highlighted. */
export function SubtitleCard({
  segment,
  positionMs,
}: {
  segment: ReplaySegment | null;
  positionMs: number;
}) {
  const t = useTranslations();
  if (!segment) {
    return (
      <section className={styles.subtitleCard} aria-label={t("replay.subtitleCard")}>
        <p className={styles.subtitleLine}>…</p>
      </section>
    );
  }
  const span = Math.max(1, segment.endMs - segment.startMs);
  const parts = splitAtWord(displayText(segment), (positionMs - segment.startMs) / span);
  return (
    <section
      className={styles.subtitleCard}
      data-track={segment.track}
      aria-label={t("replay.subtitleCard")}
      aria-live="polite"
    >
      <p className={styles.subtitleWho}>
        {segment.track === "me" ? t("replay.speakerMe") : t("replay.speakerThem")}
      </p>
      <p className={styles.subtitleLine}>
        {parts.before}
        <mark className={styles.word}>{parts.word}</mark>
        {parts.after}
      </p>
    </section>
  );
}
