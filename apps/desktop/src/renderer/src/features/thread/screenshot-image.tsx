import { memo, useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./screenshot-image.module.css";

interface ScreenshotImageProps {
  imageRef: string;
  caption?: string;
  /** A smaller, inline rendering — used inside an ask bubble's attached screenshot. */
  compact?: boolean;
}

/**
 * The one place a screenshot's *bytes* ever reach the renderer: fetches a
 * transient `data:` URL over IPC (`window.api.thread.getScreenshot`) keyed
 * by the event's own relative `imageRef` — never touches the event log,
 * which only ever stores the path (see `screenshot-ref.ts`'s doc comment).
 * Shared by `screenshot-thumbnail.tsx` (a top-level `screen` row) and
 * `ask-bubble.tsx` (an attached screenshot), so the fetch/loading/fallback
 * logic exists exactly once.
 */
function ScreenshotImageImpl({ imageRef, caption, compact }: ScreenshotImageProps) {
  const t = useTranslations();
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setFailed(false);
    void window.api.thread.getScreenshot(imageRef).then((result) => {
      if (cancelled) return;
      if (result) setDataUrl(result);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [imageRef]);

  const classes = [styles.figure, compact && styles.compact].filter(Boolean).join(" ");

  return (
    <figure className={classes} data-image-ref={imageRef}>
      {dataUrl ? (
        // Not draggable: the drag ghost is drawn by the OS, outside the window's content protection.
        <img
          className={styles.image}
          src={dataUrl}
          alt={caption ?? t("thread.screenshotAlt")}
          draggable={false}
        />
      ) : (
        <p className={styles.fallback}>
          <YuiFace state={failed ? "failed" : "looking"} size={failed ? 20 : 24} />
          {failed ? t("thread.screenshotUnavailable") : t("thread.screenshotLoading")}
        </p>
      )}
      {caption && <figcaption className={styles.caption}>{caption}</figcaption>}
    </figure>
  );
}

function areEqual(prev: ScreenshotImageProps, next: ScreenshotImageProps): boolean {
  return (
    prev.imageRef === next.imageRef &&
    prev.caption === next.caption &&
    Boolean(prev.compact) === Boolean(next.compact)
  );
}

export const ScreenshotImage = memo(ScreenshotImageImpl, areEqual);
