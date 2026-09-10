import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ScreenThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { rowKey } from "./row-key";
import { RowMeta } from "./row-meta";
import { ScreenshotImage } from "./screenshot-image";
import styles from "./screenshot-thumbnail.module.css";
import { useRenderCount } from "./use-render-count";

interface ScreenshotThumbnailProps {
  row: ScreenThreadRow;
  locale: string;
}

/**
 * The `screen` row kind — a screenshot on its own line in the thread.
 *
 * Attributed to you, and framed like any other turn you contribute: the same
 * left bar as a `me` speech bubble, the same `ME · 01:26 PM` line, plus the
 * word "Screenshot" so the row says what kind of thing it is. It used to
 * render as a bare centred image with no attribution at all, which read as
 * something that had simply appeared in the transcript rather than as
 * something a person put there.
 *
 * "You" is a claim about the *only* producer this build has: every `screen`
 * event comes from the manual capture path — the Capture button or its
 * shortcut, both in `thread.ipc.ts`'s `captureAndAppend`. `ScreenEvent`
 * itself records no author (`session-context.ts`), so if automatic capture
 * ever lands, the event union has to carry one before this label can stay
 * honest.
 */
function ScreenshotThumbnailImpl({ row, locale }: ScreenshotThumbnailProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();

  return (
    <div
      className={styles.row}
      data-row-key={rowKey(row)}
      data-speaker="me"
      data-render-count={renderCount}
    >
      <span className={styles.meta}>
        <RowMeta label={t("thread.speakerMe")} author="me" at={row.t} locale={locale} />
        <span className={styles.kind}>{t("thread.screenshotLabel")}</span>
      </span>
      <ScreenshotImage imageRef={row.imageRef} caption={row.caption} />
    </div>
  );
}

function areEqual(prev: ScreenshotThumbnailProps, next: ScreenshotThumbnailProps): boolean {
  return (
    prev.locale === next.locale &&
    prev.row.imageRef === next.row.imageRef &&
    prev.row.caption === next.row.caption &&
    prev.row.t === next.row.t
  );
}

export const ScreenshotThumbnail = memo(ScreenshotThumbnailImpl, areEqual);
