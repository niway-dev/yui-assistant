import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ScriptDto } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import { formatScriptStamp } from "./script-stamp";
import styles from "./script-dialog.module.css";

export interface ScriptDialogProps {
  /** The script to edit, or `null` to create one. */
  script: ScriptDto | null;
  onSaved(script: ScriptDto): void;
  onCancel(): void;
  /** Injected for tests; the prefilled title's stamp. */
  now?: () => Date;
}

/**
 * New / Edit script (ADR-0090): a title, a large text area, Cancel and Save.
 * In-DOM and fixed inside the window that opened it, never a native dialog
 * or `window.prompt` (ADR-0073), so in the panel it stays under the panel's
 * capture protection.
 *
 * The title is the filename. A new script's is prefilled `Script YYYY-MM-DD
 * HH.MM`; a blank title falls back to that stamp. A taken name is suffixed by
 * main (` (2)`), so Save never fails on a name. Save is disabled while the text
 * is empty. Escape, Cancel or a click on the backdrop closes it. Focus starts in
 * the text, so a paste lands at once.
 *
 * A revision conflict (the file was edited on disk while this was open) keeps
 * the draft and says so; saving again replaces the disk version on purpose.
 */
export function ScriptDialog({
  script,
  onSaved,
  onCancel,
  now = () => new Date(),
}: ScriptDialogProps) {
  const t = useTranslations();
  const headingId = useId();
  const [defaultTitle] = useState(() =>
    t("scripts.defaultTitle", { stamp: formatScriptStamp(now()) }),
  );
  const [title, setTitle] = useState(script?.title ?? defaultTitle);
  const [content, setContent] = useState(script?.content ?? "");
  const [expectedRevision, setExpectedRevision] = useState(script?.revision ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textRef.current?.focus();
  }, []);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (content.trim() === "" || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await window.api.scripts.save({
        filename: script?.filename ?? null,
        title: title.trim() === "" ? defaultTitle : title,
        content,
        expectedRevision: script ? expectedRevision : null,
      });
      if (result.ok) {
        onSaved(result.value);
        return;
      }
      if (result.error.kind === "revision-conflict") {
        setExpectedRevision(result.current?.revision ?? null);
        setError(t("scripts.conflict"));
      } else {
        setError(t("scripts.saveFailed", { message: result.error.message }));
      }
    } catch (caught) {
      setError(
        t("scripts.saveFailed", {
          message: caught instanceof Error ? caught.message : String(caught),
        }),
      );
    }
    setSaving(false);
  };

  return (
    <div
      className={styles.overlay}
      role="presentation"
      data-testid="script-dialog-overlay"
      onClick={onCancel}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <form
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-testid="script-dialog"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void submit(event)}
      >
        <h3 id={headingId} className={styles.heading}>
          {t(script ? "scripts.dialogEdit" : "scripts.dialogNew")}
        </h3>
        <label className={styles.field}>
          {t("scripts.fieldTitle")}
          <TextField
            value={title}
            data-testid="script-dialog-title"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className={`${styles.field} ${styles.textField}`}>
          {t("scripts.fieldText")}
          <textarea
            ref={textRef}
            className={styles.textarea}
            value={content}
            placeholder={t("scripts.textPlaceholder")}
            data-testid="script-dialog-text"
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("scripts.cancel")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            data-testid="script-dialog-save"
            disabled={content.trim() === "" || saving}
          >
            {t(saving ? "scripts.saving" : "scripts.save")}
          </Button>
        </div>
      </form>
    </div>
  );
}
