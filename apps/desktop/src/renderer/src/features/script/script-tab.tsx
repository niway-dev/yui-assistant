import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { ScriptDto } from "@shared/types";
import { useScriptActions } from "@renderer/features/scripts/use-script-actions";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { Button } from "@renderer/ui/button";
import { Select, SelectOption } from "@renderer/ui/select";
import styles from "./script-tab.module.css";

export type ScriptSize = "s" | "m" | "l";

export interface ScriptTabProps {
  /** Every script, most recently used first; `undefined` while the list loads. */
  scripts: ScriptDto[] | undefined;
  /** A new session opens on the most recently used script, at the top. */
  sessionId: string | null;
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
 * The Script view (ADR-0090): the person's app-wide scripts, one at a time, in
 * reading type. Never the profile's reference notes, and never anything the
 * model reads. A picker chooses the script (most recently used first; opening
 * one marks it used), the size button cycles medium, large, small, and New,
 * Edit and Delete open the shared in-DOM dialogs.
 *
 * The script on screen is pinned: an edit in the main window that reorders
 * the list never swaps the text being read. Each script keeps its own scroll
 * position for the session, including across visits to other tabs.
 */
export function ScriptTab({ scripts, sessionId, hidden }: ScriptTabProps) {
  const t = useTranslations();
  const [selected, setSelected] = useState<string | null>(null);
  const [size, setSize] = useState<ScriptSize>("m");
  const paneRef = useRef<HTMLElement>(null);
  const scrollTops = useRef(new Map<string, number>());
  // A script just saved here, which the list has not caught up with yet.
  const awaiting = useRef<string | null>(null);

  const actions = useScriptActions({
    onSaved: (script) => {
      awaiting.current = script.filename;
      setSelected(script.filename);
    },
    onDeleted: (filename) => {
      scrollTops.current.delete(filename);
      setSelected((current) => (current === filename ? null : current));
    },
  });

  const current = scripts?.find((script) => script.filename === selected) ?? scripts?.[0] ?? null;
  const currentFilename = current?.filename;

  // A new session opens on the most recently used script, at the top. A layout
  // effect declared before the restore, so the restore never reads old offsets.
  useLayoutEffect(() => {
    scrollTops.current.clear();
    setSelected(null);
  }, [sessionId]);

  // Pin what is on screen, so a reorder never changes it underneath the reader.
  useEffect(() => {
    if (!scripts || scripts.length === 0) return;
    if (selected !== null && scripts.some((script) => script.filename === selected)) {
      if (awaiting.current === selected) awaiting.current = null;
      return;
    }
    if (selected !== null && awaiting.current === selected) return;
    const first = scripts[0];
    if (first) setSelected(first.filename);
  }, [scripts, selected]);

  // Restored on showing too: Chromium drops the pane's offset while the tab is display: none.
  useLayoutEffect(() => {
    if (hidden || currentFilename === undefined || !paneRef.current) return;
    paneRef.current.scrollTop = scrollTops.current.get(currentFilename) ?? 0;
  }, [currentFilename, hidden]);

  const select = (filename: string): void => {
    setSelected(filename);
    void window.api.scripts.markUsed(filename);
  };

  let body;
  if (scripts === undefined) {
    body = (
      <p className={styles.state} data-testid="script-loading">
        {t("script.loading")}
      </p>
    );
  } else if (current === null) {
    body = (
      <div className={styles.state} data-testid="script-empty">
        <p className={styles.stateTitle}>{t("script.emptyTitle")}</p>
        <p className={styles.stateBody}>{t("script.emptyBody")}</p>
        <div>
          <Button variant="secondary" data-testid="script-new" onClick={actions.openNew}>
            <Plus size={14} aria-hidden="true" />
            {t("scripts.new")}
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <>
        <header className={styles.header}>
          <div className={styles.picker} data-testid="script-picker">
            <Select
              className={styles.pickerTrigger}
              aria-label={t("script.picker")}
              value={current.filename}
              onChange={(event) => select(event.target.value)}
            >
              {scripts.map((script) => (
                <SelectOption key={script.filename} value={script.filename}>
                  {script.title}
                </SelectOption>
              ))}
            </Select>
          </div>
          <span className={styles.spacer} />
          <Button
            variant="ghost"
            iconOnly
            data-testid="script-new"
            aria-label={t("scripts.new")}
            onClick={actions.openNew}
          >
            <Plus size={15} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            iconOnly
            data-testid="script-edit"
            aria-label={t("scripts.editNamed", { title: current.title })}
            onClick={() => actions.openEdit(current)}
          >
            <Pencil size={14} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            iconOnly
            data-testid="script-delete"
            aria-label={t("scripts.deleteNamed", { title: current.title })}
            onClick={() => actions.openDelete(current)}
          >
            <Trash2 size={14} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            data-testid="script-size"
            aria-label={t("script.sizeLabel", { size: t(SIZE_KEY[size]) })}
            onClick={() => setSize(NEXT_SIZE[size])}
          >
            Aa
          </Button>
        </header>
        {actions.error && (
          <p className={styles.error} role="alert">
            {actions.error}
          </p>
        )}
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
      </>
    );
  }

  return (
    <div className={styles.view} data-testid="script-tab" hidden={hidden}>
      {body}
      {actions.dialogs}
    </div>
  );
}
