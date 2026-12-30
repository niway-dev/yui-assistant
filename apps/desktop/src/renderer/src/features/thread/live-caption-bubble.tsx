import { useTranslations } from "@invisible-assistant/i18n";
import type { CaptureChannel } from "@shared/types";
import styles from "./live-caption-bubble.module.css";
import { RowMeta } from "./row-meta";
import bubble from "./speech-bubble.module.css";

/**
 * A sentence still being spoken, as far as it has been decoded. It sits where
 * the committed `SpeechBubble` will, and looks unfinished on purpose: a dashed
 * bar, grey text and the "may change" label. No clock time and no
 * `aria-live`: the text is rewritten about twice a second, and a screen reader
 * gets the committed row instead.
 */
export function LiveCaptionBubble({ channel, text }: { channel: CaptureChannel; text: string }) {
  const t = useTranslations();
  const speaker = channel === "mic" ? "me" : "them";
  return (
    <div
      className={`${bubble.bubble} ${styles.provisional}`}
      data-speaker={speaker}
      data-testid="live-caption"
    >
      <RowMeta
        label={`${speaker === "me" ? t("thread.speakerMe") : t("thread.speakerThem")} · ${t("thread.liveCaption")}`}
        author={speaker}
      />
      <p className={`${bubble.text} ${styles.text}`}>{text}</p>
    </div>
  );
}
