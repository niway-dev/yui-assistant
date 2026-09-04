import { memo } from "react";
import type { ScreenThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { rowKey } from "./row-key";
import { ScreenshotImage } from "./screenshot-image";
import styles from "./screenshot-thumbnail.module.css";
import { useRenderCount } from "./use-render-count";

interface ScreenshotThumbnailProps {
  row: ScreenThreadRow;
}

/** The `screen` row kind — a manual (or, later, automatic) screenshot on its own line in the thread. */
function ScreenshotThumbnailImpl({ row }: ScreenshotThumbnailProps) {
  const renderCount = useRenderCount();

  return (
    <div className={styles.row} data-row-key={rowKey(row)} data-render-count={renderCount}>
      <ScreenshotImage imageRef={row.imageRef} caption={row.caption} />
    </div>
  );
}

function areEqual(prev: ScreenshotThumbnailProps, next: ScreenshotThumbnailProps): boolean {
  return (
    prev.row.imageRef === next.row.imageRef &&
    prev.row.caption === next.row.caption &&
    prev.row.t === next.row.t
  );
}

export const ScreenshotThumbnail = memo(ScreenshotThumbnailImpl, areEqual);
