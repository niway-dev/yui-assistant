import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ProfileNoteDto } from "@shared/types";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { Button } from "@renderer/ui/button";
import { Select, SelectOption } from "@renderer/ui/select";
import styles from "./script-tab.module.css";

export type ScriptSize = "s" | "m" | "l";

export interface ScriptTabProps {
  /** `undefined` while the snapshot loads; `null` when the profile does not resolve. */
  notes: ProfileNoteDto[] | null | undefined;
  profileName: string | null;
  /** Hidden rather than unmounted while another tab shows, so reading state survives. */
  hidden?: boolean;
}

const NEXT_SIZE: Record<ScriptSize, ScriptSize> = { m: "l", l: "s", s: "m" };
const SIZE_KEY = {
  s: "script.sizeSmall",
  m: "script.sizeMedium",
  l: "script.sizeLarge",
} as const;

/**
 * The Script view: the profile's reference notes, one at a time, in reading
 * type. A picker chooses the note; the size button cycles medium, large,
 * small. Each note keeps its own scroll position while the session's notes stay
 * the same, including across visits to other tabs.
 */
export function ScriptTab({ notes, profileName, hidden }: ScriptTabProps) {
  const t = useTranslations();
  const [selected, setSelected] = useState<string | null>(null);
  const [size, setSize] = useState<ScriptSize>("m");
  const paneRef = useRef<HTMLElement>(null);
  const scrollTops = useRef(new Map<string, number>());

  const current = notes?.find((note) => note.filename === selected) ?? notes?.[0] ?? null;
  const currentFilename = current?.filename;

  // A new snapshot is a new session: it opens on its first note, at the top. A layout
  // effect declared before the restore, so the restore never reads the old offsets.
  useLayoutEffect(() => {
    scrollTops.current.clear();
    setSelected(null);
  }, [notes]);

  // Restored on showing too: Chromium drops the pane's offset while the tab is display: none.
  useLayoutEffect(() => {
    if (hidden || currentFilename === undefined || !paneRef.current) return;
    paneRef.current.scrollTop = scrollTops.current.get(currentFilename) ?? 0;
  }, [currentFilename, hidden]);

  if (notes === undefined) {
    return (
      <div className={styles.view} data-testid="script-tab" hidden={hidden}>
        <p className={styles.state} data-testid="script-loading">
          {t("script.loading")}
        </p>
      </div>
    );
  }
  if (notes === null) {
    return (
      <div className={styles.view} data-testid="script-tab" hidden={hidden}>
        <p className={styles.state} data-testid="script-profile-missing">
          {t("script.profileMissing")}
        </p>
      </div>
    );
  }
  if (current === null) {
    return (
      <div className={styles.view} data-testid="script-tab" hidden={hidden}>
        <div className={styles.state} data-testid="script-empty">
          <p className={styles.stateTitle}>{t("script.emptyTitle")}</p>
          <p className={styles.stateBody}>{t("script.emptyBody")}</p>
        </div>
      </div>
    );
  }

  const index = notes.indexOf(current) + 1;

  return (
    <div className={styles.view} data-testid="script-tab" hidden={hidden}>
      <header className={styles.header}>
        <div className={styles.picker} data-testid="script-picker">
          <Select
            className={styles.pickerTrigger}
            aria-label={t("script.notePicker")}
            value={current.filename}
            onChange={(event) => setSelected(event.target.value)}
          >
            {notes.map((note) => (
              <SelectOption key={note.filename} value={note.filename}>
                {note.filename}
              </SelectOption>
            ))}
          </Select>
        </div>
        <span className={styles.position} data-testid="script-position">
          {t("script.position", { index, total: notes.length })}
        </span>
        {profileName && <span className={styles.profileName}>{profileName}</span>}
        <Button
          variant="ghost"
          data-testid="script-size"
          aria-label={t("script.sizeLabel", { size: t(SIZE_KEY[size]) })}
          onClick={() => setSize(NEXT_SIZE[size])}
        >
          Aa
        </Button>
      </header>
      <article
        ref={paneRef}
        className={styles.pane}
        data-testid="script-pane"
        data-size={size}
        data-filename={current.filename}
        onScroll={(event) => {
          if (!hidden) scrollTops.current.set(current.filename, event.currentTarget.scrollTop);
        }}
      >
        <AnswerMarkdown text={current.content} className={styles.markdown} />
      </article>
    </div>
  );
}
