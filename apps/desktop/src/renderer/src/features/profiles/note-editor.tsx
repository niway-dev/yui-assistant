import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { FileText, X } from "lucide-react";
import type { ProfileNoteDto, ProfileOperationResult } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { ConfirmDialog } from "./confirm-dialog";
import { SaveStatus } from "./save-status";
import { useAutosaveRegion } from "./use-autosave-region";
import styles from "./profiles.module.css";

export interface NoteEditorProps {
  slug: string;
  note: ProfileNoteDto;
  onDeleted: (filename: string) => void;
}

/**
 * One `context/*.md` note — its own autosave region (D30: each note carries
 * its own "Saving… / Saved HH:MM / Save failed" state), independent of
 * every other note and of `profile.md`'s own document region.
 */
export function NoteEditor({ slug, note, onDeleted }: NoteEditorProps) {
  const t = useTranslations();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const region = useAutosaveRegion<ProfileNoteDto>({
    initialValue: note,
    save: (value): Promise<ProfileOperationResult<ProfileNoteDto>> =>
      window.api.profiles.updateNote({
        slug,
        filename: value.filename,
        content: value.content,
        expectedRevision: value.revision,
      }),
  });

  const handleDelete = async (): Promise<void> => {
    setConfirmingDelete(false);
    setDeleteError(null);
    try {
      const result = await window.api.profiles.deleteNote({
        slug,
        filename: note.filename,
        confirmed: true,
      });
      if (result.ok) {
        onDeleted(note.filename);
      } else {
        setDeleteError(result.error.message);
      }
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className={styles.noteEditor}>
      <div className={styles.noteHeader}>
        <FileText className={styles.noteIcon} aria-hidden="true" />
        <span className={styles.noteFilename}>{note.filename}</span>
        <div className={styles.noteHeaderRight}>
          <SaveStatus
            state={region.state}
            lastSavedAt={region.lastSavedAt}
            errorMessage={region.errorMessage}
          />
          <Button
            type="button"
            variant="ghost"
            iconOnly
            className={styles.noteDelete}
            aria-label={t("profiles.deleteNote")}
            title={t("profiles.deleteNote")}
            onClick={() => setConfirmingDelete(true)}
          >
            <X className={styles.noteIcon} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {region.state === "conflict" && region.conflictCurrent && (
        <div className={styles.conflictBanner} role="alert">
          <p>{t("profiles.conflictNote")}</p>
          <div className={styles.confirmActions}>
            <Button type="button" variant="secondary" onClick={region.reloadFromDisk}>
              {t("profiles.reload")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void navigator.clipboard?.writeText(region.draft.content)}
            >
              {t("profiles.copyDraft")}
            </Button>
          </div>
        </div>
      )}

      {deleteError && <p className={styles.saveStatusError}>{deleteError}</p>}

      <textarea
        className={styles.noteTextarea}
        aria-label={note.filename}
        value={region.draft.content}
        disabled={region.state === "conflict"}
        onChange={(event) => region.update({ content: event.target.value })}
        onBlur={() => void region.flush()}
      />

      {confirmingDelete && (
        <ConfirmDialog
          title={t("profiles.deleteNoteConfirmTitle")}
          description={t("profiles.deleteNoteConfirmDescription", {
            filename: note.filename,
          })}
          confirmLabel={t("profiles.deleteNote")}
          onConfirm={() => void handleDelete()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}
