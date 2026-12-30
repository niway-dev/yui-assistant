import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { SPEAKER_NAME_MAX_LENGTH, type VoiceId } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./speaker-label-popover.module.css";

export interface SpeakerLabelPopoverProps {
  voiceId: VoiceId;
  /** The name already saved for this voice, or `null` when it is unnamed. */
  currentName: string | null;
  /** Recent names from the same Thread and Profile, offered as one-click pills. */
  suggestions: readonly string[];
  /** Saves a trimmed name, or clears it with `null`. */
  onRename(name: string | null): void | Promise<void>;
  onClose(): void;
}

/**
 * Inline, in-DOM rename popover for one speaker voice (ADR-0096, ADR-0073).
 * Never a native prompt or tooltip, so it stays inside the panel's own capture
 * protection and follows the hidden-cursor rule.
 *
 * Save or Enter commits the trimmed name (60 characters at most); Reset or an
 * empty Save clears the name to `null`; a suggestion pill saves that name and
 * closes in one click; Escape or a click outside closes without saving.
 */
export function SpeakerLabelPopover({
  currentName,
  suggestions,
  onRename,
  onClose,
}: SpeakerLabelPopoverProps) {
  const t = useTranslations();
  const [value, setValue] = useState(currentName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Node && dialogRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const commit = async (name: string | null): Promise<void> => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onRename(name);
    } catch {
      setError(t("common.error"));
      setSaving(false);
      return;
    }
    onClose();
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = value.trim();
    void commit(trimmed.length === 0 ? null : trimmed);
  };

  return (
    <div
      ref={dialogRef}
      className={styles.popover}
      role="dialog"
      aria-label={t("speakers.renameTitle")}
      data-testid="speaker-label-popover"
    >
      <span className={styles.title}>{t("speakers.renameTitle")}</span>
      <form className={styles.form} onSubmit={submit}>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          value={value}
          maxLength={SPEAKER_NAME_MAX_LENGTH}
          placeholder={t("speakers.renamePlaceholder")}
          aria-label={t("speakers.renamePlaceholder")}
          data-testid="speaker-label-input"
          onChange={(event) => {
            setValue(event.target.value.slice(0, SPEAKER_NAME_MAX_LENGTH));
            setError(null);
          }}
        />
        {suggestions.length > 0 && (
          <div className={styles.suggestions}>
            <span className={styles.suggestionsHeading}>{t("speakers.suggestionsHeading")}</span>
            <div className={styles.pills}>
              {suggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={styles.pill}
                  data-testid="speaker-suggestion"
                  onClick={() => void commit(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <Button
            type="button"
            variant="ghost"
            className={styles.reset}
            onClick={() => void commit(null)}
            disabled={saving}
          >
            {t("speakers.renameClear")}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            data-testid="speaker-label-save"
            disabled={saving}
          >
            {t("speakers.renameSave")}
          </Button>
        </div>
      </form>
    </div>
  );
}
