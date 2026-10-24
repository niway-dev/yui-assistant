import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { AudioLines, ChevronDown, FileText, Layers } from "lucide-react";
import styles from "./replay.module.css";

export type TranscriptFormat = "txt" | "srt" | "vtt";
export type ExportChoice =
  | { kind: "audio-mixed" }
  | { kind: "audio-tracks" }
  | { kind: "transcript"; format: TranscriptFormat };

const FORMATS: TranscriptFormat[] = ["txt", "srt", "vtt"];

/**
 * "Export ▾": an in-DOM menu (no native popup, ADR-0073). Audio items only
 * when the call has audio; "Me and Them separately" only with both tracks.
 */
export function ExportMenu({
  hasAudio,
  hasBothTracks,
  onExport,
}: {
  hasAudio: boolean;
  hasBothTracks: boolean;
  onExport: (choice: ExportChoice) => void;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (choice: ExportChoice): void => {
    setOpen(false);
    onExport(choice);
  };

  return (
    <div className={styles.menuRoot} ref={rootRef}>
      <button
        type="button"
        className={styles.headerButton}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {t("replay.export")}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.menu} role="menu" aria-label={t("replay.export")}>
          {hasAudio && (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => choose({ kind: "audio-mixed" })}
            >
              <AudioLines size={14} aria-hidden="true" />
              <span className={styles.menuText}>
                <span className={styles.menuTitle}>{t("replay.exportMixed")}</span>
                <span className={styles.menuHint}>{t("replay.exportMixedHint")}</span>
              </span>
            </button>
          )}
          {hasAudio && hasBothTracks && (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => choose({ kind: "audio-tracks" })}
            >
              <Layers size={14} aria-hidden="true" />
              <span className={styles.menuText}>
                <span className={styles.menuTitle}>{t("replay.exportTracks")}</span>
                <span className={styles.menuHint}>{t("replay.exportTracksHint")}</span>
              </span>
            </button>
          )}
          <div className={styles.menuItemStatic}>
            <FileText size={14} aria-hidden="true" />
            <span className={styles.menuText}>
              <span className={styles.menuTitle}>{t("replay.exportTranscript")}</span>
              <span className={styles.menuHint}>{t("replay.exportTranscriptHint")}</span>
              <span className={styles.formatRow}>
                {FORMATS.map((format) => (
                  <button
                    key={format}
                    type="button"
                    role="menuitem"
                    className={styles.formatChip}
                    aria-label={t("replay.exportTranscriptAs", { format: `.${format}` })}
                    onClick={() => choose({ kind: "transcript", format })}
                  >
                    .{format}
                  </button>
                ))}
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
