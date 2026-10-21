import { useTranslations } from "@invisible-assistant/i18n";
import type { AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import styles from "./source-badges.module.css";

/** One body of material an answer was given. */
type AskSource = "screen" | "live-call" | "profile" | "general";

/**
 * What an answer was allowed to read, derived from the durable record alone.
 *
 * This is a report, never a guess. When the row carries `sources` (recorded
 * by `ask-session.ts` as the exact set the request was allowed to read), that
 * is the only source of truth for the badges. Older answers have no
 * `sources` at all and fall back to the legacy `mode`-based mapping below —
 * "we did not write it down" and "it used nothing" are different claims, and
 * a badge may only ever make the second.
 *
 * `live-call` and `profile` always come together today, because a context Ask
 * sends both. They are two sources rather than one because they are two
 * genuinely separate bodies of material, and P2/P3
 * (`docs/specs/2026-09-10-contextual-vision-ask-roadmap.md`) are expected to
 * let a question reach one without the other.
 */
function askSources(row: AskThreadRow): AskSource[] {
  if (row.sources) {
    const sources: AskSource[] = [];
    if (row.sources.image) sources.push("screen");
    if (row.sources.transcript === "bounded") sources.push("live-call");
    if (row.sources.profile) sources.push("profile");
    if (sources.length === 0) sources.push("general");
    return sources;
  }
  const sources: AskSource[] = [];
  if (row.attachedScreenshot) sources.push("screen");
  if (row.mode === "context") sources.push("live-call", "profile");
  if (row.mode === "general") sources.push("general");
  return sources;
}

export function SourceBadges({ row }: { row: AskThreadRow }) {
  const t = useTranslations();
  const sources = askSources(row);
  if (sources.length === 0) return null;

  const label: Record<AskSource, string> = {
    screen: t("thread.sourceScreen"),
    "live-call": t("thread.sourceLiveCall"),
    profile: t("thread.sourceProfile"),
    general: t("thread.sourceGeneral"),
  };
  // The badge names the material; the description says what that actually means,
  // because "Profile" alone does not tell anyone that their notes, checklist
  // and history all went with the question.
  const explanation: Record<AskSource, string> = {
    screen: t("thread.sourceScreenTitle"),
    "live-call": t("thread.sourceLiveCallTitle"),
    profile: t("thread.sourceProfileTitle"),
    general: t("thread.sourceGeneralTitle"),
  };

  return (
    <ul className={styles.list} aria-label={t("thread.sourcesLabel")}>
      {sources.map((source) => (
        <li
          key={source}
          className={styles.badge}
          data-source={source}
          aria-description={explanation[source]}
        >
          {label[source]}
        </li>
      ))}
    </ul>
  );
}
