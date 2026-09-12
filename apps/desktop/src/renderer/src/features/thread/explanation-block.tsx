import { useTranslations } from "@invisible-assistant/i18n";
import { AnswerMarkdown } from "./answer-markdown";
import styles from "./explanation-block.module.css";

/**
 * The label plus rendered Markdown of one explanation — the part that reads
 * identically wherever a durable `explanation` is shown: `AskBubble` (the
 * live thread) and `AnswersTab` (the flat list). Each caller keeps its own
 * wrapping (border, spacing, and the pending/failed placeholder lines that
 * only `AskBubble` needs while a run is in flight), since those differ
 * between the two surfaces.
 */
export function ExplanationBlock({ text }: { text: string }) {
  const t = useTranslations();
  return (
    <>
      <p className={styles.label}>{t("thread.explanationLabel")}</p>
      <AnswerMarkdown text={text} />
    </>
  );
}
