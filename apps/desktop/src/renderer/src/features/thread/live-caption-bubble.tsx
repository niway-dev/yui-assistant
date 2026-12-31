import { useTranslations } from "@invisible-assistant/i18n";
import { formatSpeakerTextLabel, type CaptureChannel, type ResolvedVoice } from "@shared/types";
import styles from "./live-caption-bubble.module.css";
import { RowMeta } from "./row-meta";
import bubble from "./speech-bubble.module.css";

/**
 * A sentence still being spoken, as far as it has been decoded. It sits where
 * the committed `SpeechBubble` will, and looks unfinished on purpose: a dashed
 * bar, grey text and the "may change" label. No clock time and no
 * `aria-live`: the text is rewritten about twice a second, and a screen reader
 * gets the committed row instead.
 *
 * A live caption's speaker attribution is read-only (ADR-0096): only a
 * caption whose `voiceId` resolved to a distinct named or numbered voice shows
 * that label; absent, unknown or cross-channel attribution falls back to plain
 * `Me` / `Them`, never to `${channel}:1` — which may be a renamed person.
 */
export function LiveCaptionBubble({
  channel,
  text,
  resolvedSpeaker = null,
}: {
  channel: CaptureChannel;
  text: string;
  resolvedSpeaker?: ResolvedVoice | null;
}) {
  const t = useTranslations();
  const speaker = channel === "mic" ? "me" : "them";
  const channelLabel = speaker === "me" ? t("thread.speakerMe") : t("thread.speakerThem");
  const distinctVoice =
    resolvedSpeaker !== null &&
    resolvedSpeaker.voiceId !== null &&
    (resolvedSpeaker.customName !== null || resolvedSpeaker.speakerNumber !== null)
      ? resolvedSpeaker
      : null;
  const speakerLabel = distinctVoice
    ? formatSpeakerTextLabel(distinctVoice, {
        me: t("thread.speakerMe"),
        them: t("thread.speakerThem"),
        numbered: (number) => t("speakers.numbered", { number }),
      })
    : channelLabel;
  return (
    <div
      className={`${bubble.bubble} ${styles.provisional}`}
      data-speaker={speaker}
      data-testid="live-caption"
    >
      <RowMeta
        label={`${speakerLabel} · ${t("thread.liveCaption")}`}
        author={speaker}
        colorIndex={distinctVoice ? distinctVoice.colorIndex : undefined}
      />
      <p className={`${bubble.text} ${styles.text}`}>{text}</p>
    </div>
  );
}
