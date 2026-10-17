import { useEffect, useState, type FormEvent, type JSX } from "react";
import { type MessageKey, useTranslations } from "@invisible-assistant/i18n";
import {
  llmCatalogEntry,
  type ProfileChecklistDto,
  type ProfileDocumentDto,
  type ProfileEditorSnapshotDto,
  type ProfileNoteDto,
} from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import { YuiFace } from "@renderer/ui/yui-face";
import { ChecklistEditor } from "./checklist-editor";
import { ConfirmDialog } from "./confirm-dialog";
import { NoteEditor } from "./note-editor";
import { SaveStatus } from "./save-status";
import { useAutosaveRegion } from "./use-autosave-region";
import styles from "./profiles.module.css";
import { DefaultThreadField } from "@renderer/features/threads/default-thread-field";

export interface ProfileEditorProps {
  slug: string;
  onDeleted: () => void;
}

/**
 * Loads the editor snapshot for `slug`, then hands off to
 * {@link ProfileEditorForm}. Split in two so the autosave hooks (which need
 * a real starting value) are only ever mounted once that value exists —
 * `key={slug}` on the inner component remounts it (and every autosave
 * region inside it) fresh whenever the selected profile changes, so no
 * state from a previously-open profile can leak into the next one.
 */
export function ProfileEditor({ slug, onDeleted }: ProfileEditorProps) {
  const t = useTranslations();
  const [snapshot, setSnapshot] = useState<ProfileEditorSnapshotDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSnapshot(null);
    setLoadError(null);
    void window.api.profiles.get(slug).then((result) => {
      if (cancelled) return;
      if (!result) setLoadError(t("profiles.notFound"));
      else setSnapshot(result);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, t]);

  if (loading)
    return (
      <p className={styles.loadingHint}>
        <YuiFace state="looking" size={28} />
        {t("profiles.loading")}
      </p>
    );
  if (loadError || !snapshot) {
    return <p className={styles.saveStatusError}>{loadError ?? t("profiles.notFound")}</p>;
  }

  return <ProfileEditorForm key={slug} slug={slug} snapshot={snapshot} onDeleted={onDeleted} />;
}

interface ProfileEditorFormProps {
  slug: string;
  snapshot: ProfileEditorSnapshotDto;
  onDeleted: () => void;
}

function ProfileEditorForm({ slug, snapshot, onDeleted }: ProfileEditorFormProps) {
  const t = useTranslations();
  const [notes, setNotes] = useState<ProfileNoteDto[]>(snapshot.notes);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [newNoteFilename, setNewNoteFilename] = useState("");
  const [newNoteError, setNewNoteError] = useState<string | null>(null);
  const [creatingNote, setCreatingNote] = useState(false);
  const [addingNote, setAddingNote] = useState(false);

  // The visible name/model/confidential/instructions fields all live in one
  // profile.md document, so they share exactly one autosave region — every
  // field's onChange calls this same region's update(), which is what makes
  // "one document write, not four independent ones racing each other" true
  // (D30) — see use-autosave-region.ts's own doc comment for the mechanism.
  const documentRegion = useAutosaveRegion<ProfileDocumentDto>({
    initialValue: snapshot.document,
    save: (value) =>
      window.api.profiles.updateDocument({
        slug: value.slug,
        name: value.name,
        confidential: value.confidential,
        model: value.model,
        instructions: value.instructions,
        unknownFrontmatterLines: value.unknownFrontmatterLines,
        expectedRevision: value.revision,
      }),
  });

  const checklistRegion = useAutosaveRegion<ProfileChecklistDto>({
    initialValue: snapshot.checklist,
    save: (value) =>
      window.api.profiles.updateChecklist({
        slug,
        text: value.text,
        expectedRevision: value.revision,
      }),
  });

  const handleDeleteProfile = async (): Promise<void> => {
    setConfirmingDelete(false);
    const result = await window.api.profiles.delete({ slug, confirmed: true });
    if (result.ok) onDeleted();
    else setDeleteError(result.error.message);
  };

  const handleAddNote = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = newNoteFilename.trim();
    if (!trimmed) return;
    const filename = trimmed.endsWith(".md") ? trimmed : `${trimmed}.md`;

    setCreatingNote(true);
    setNewNoteError(null);
    try {
      const result = await window.api.profiles.updateNote({
        slug,
        filename,
        content: "",
        expectedRevision: null,
      });
      if (result.ok) {
        setNotes((current) => [...current, result.value]);
        setNewNoteFilename("");
        setAddingNote(false);
      } else {
        setNewNoteError(result.error.message);
      }
    } catch (error) {
      // main rejects a malformed filename instead of returning a result.
      setNewNoteError(error instanceof Error ? error.message : String(error));
    } finally {
      setCreatingNote(false);
    }
  };

  const handleNoteDeleted = (filename: string): void => {
    setNotes((current) => current.filter((note) => note.filename !== filename));
  };

  const conflictBanner = (
    message: MessageKey,
    reload: () => void,
    draftText: string,
  ): JSX.Element => (
    <div className={styles.conflictBanner} role="alert">
      <p>{t(message)}</p>
      <div className={styles.confirmActions}>
        <Button type="button" variant="secondary" onClick={reload}>
          {t("profiles.reload")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => void navigator.clipboard?.writeText(draftText)}
        >
          {t("profiles.copyDraft")}
        </Button>
      </div>
    </div>
  );

  const modelNote = looksLikeAnUnresolvedLocalModelTypo(documentRegion.draft.model);

  return (
    <div className={styles.editor}>
      <div className={styles.editorScroll}>
        <header className={styles.editorHeader}>
          <div className={styles.editorTitleBlock}>
            <h2 className={styles.editorTitle}>{documentRegion.draft.name || slug}</h2>
            {/* Slug immutability (D30): shown, never editable — "renaming" only ever edits `name`. */}
            <p className={styles.editorMeta}>
              {t("profiles.slug")} <span className={styles.slugValue}>{slug}</span>
            </p>
          </div>
          <SaveStatus
            state={documentRegion.state}
            lastSavedAt={documentRegion.lastSavedAt}
            errorMessage={documentRegion.errorMessage}
            showIdle
          />
        </header>

        <div className={styles.form}>
          {documentRegion.state === "conflict" &&
            documentRegion.conflictCurrent &&
            conflictBanner(
              "profiles.conflictDocument",
              documentRegion.reloadFromDisk,
              documentRegion.draft.instructions,
            )}

          <label className={styles.field}>
            <span className={styles.label}>{t("profiles.name")}</span>
            <TextField
              className={styles.input}
              value={documentRegion.draft.name}
              disabled={documentRegion.state === "conflict"}
              onChange={(event) => documentRegion.update({ name: event.target.value })}
              onBlur={() => void documentRegion.flush()}
            />
          </label>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="profile-instructions">
              {t("profiles.instructions")}
            </label>
            <textarea
              id="profile-instructions"
              className={styles.instructionsTextarea}
              value={documentRegion.draft.instructions}
              disabled={documentRegion.state === "conflict"}
              aria-describedby="profile-instructions-hint"
              onChange={(event) => documentRegion.update({ instructions: event.target.value })}
              onBlur={() => void documentRegion.flush()}
            />
            <p id="profile-instructions-hint" className={styles.fieldHint}>
              {t("profiles.instructionsHint")}
            </p>
          </div>

          <section className={styles.field} aria-labelledby="profile-notes-heading">
            <div className={styles.sectionHead}>
              <h3 id="profile-notes-heading" className={styles.label}>
                {t("profiles.notesTitle")}
              </h3>
              <button
                type="button"
                className={styles.sectionLink}
                aria-expanded={addingNote}
                onClick={() => setAddingNote((open) => !open)}
              >
                {t("profiles.addNoteLink")}
              </button>
            </div>
            <div className={styles.box}>
              {notes.length === 0 && <p className={styles.boxEmpty}>{t("profiles.noNotes")}</p>}
              {notes.map((note) => (
                <NoteEditor
                  key={note.filename}
                  slug={slug}
                  note={note}
                  onDeleted={handleNoteDeleted}
                />
              ))}
              {addingNote && (
                <form
                  className={styles.addNoteForm}
                  onSubmit={(event) => void handleAddNote(event)}
                >
                  <TextField
                    autoFocus
                    placeholder={t("profiles.newNotePlaceholder")}
                    aria-label={t("profiles.newNotePlaceholder")}
                    value={newNoteFilename}
                    onChange={(event) => setNewNoteFilename(event.target.value)}
                  />
                  <Button type="submit" variant="secondary" disabled={creatingNote}>
                    {t("profiles.addNote")}
                  </Button>
                </form>
              )}
            </div>
            {newNoteError && <p className={styles.saveStatusError}>{newNoteError}</p>}
          </section>

          <section className={styles.field} aria-labelledby="profile-checklist-heading">
            <div className={styles.sectionHead}>
              <h3 id="profile-checklist-heading" className={styles.label}>
                {t("profiles.checklistTitle")}
              </h3>
              <SaveStatus
                state={checklistRegion.state}
                lastSavedAt={checklistRegion.lastSavedAt}
                errorMessage={checklistRegion.errorMessage}
              />
            </div>
            {checklistRegion.state === "conflict" &&
              checklistRegion.conflictCurrent &&
              conflictBanner(
                "profiles.conflictChecklist",
                checklistRegion.reloadFromDisk,
                checklistRegion.draft.text,
              )}
            <ChecklistEditor
              text={checklistRegion.draft.text}
              disabled={checklistRegion.state === "conflict"}
              onChange={(text, options) => checklistRegion.update({ text }, options)}
              onCommit={() => void checklistRegion.flush()}
            />
            <p id="profile-checklist-hint" className={styles.fieldHint}>
              {t("profiles.checklistDescription")}
            </p>
          </section>

          <DefaultThreadField slug={slug} />

          <div className={styles.answersGrid}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="profile-model">
                {t("profiles.model")}
              </label>
              <TextField
                id="profile-model"
                className={styles.input}
                value={documentRegion.draft.model ?? ""}
                placeholder={t("profiles.modelPlaceholder")}
                disabled={documentRegion.state === "conflict"}
                onChange={(event) =>
                  documentRegion.update({ model: event.target.value || undefined })
                }
                onBlur={() => void documentRegion.flush()}
                aria-describedby={modelNote ? "profile-model-note" : undefined}
              />
              {/* Outside the <label>, not inside it: a <label>'s content
                  model is phrasing content, which a <p> is not, and nesting
                  it there also made clicking the note activate the label.
                  Tied to the field with aria-describedby instead (N2,
                  task-5-rereview.md). */}
              {modelNote && (
                <p id="profile-model-note" className={styles.fieldNote}>
                  {t("profiles.modelUnknownLocalId")}
                </p>
              )}
            </div>

            {/* Hidden until confidential profiles are a supported product promise:
                the owner dropped that work for now. The field still round-trips
                through the document region, so restoring the switch is enough.
            <label className={styles.switchField}>
              <input
                type="checkbox"
                role="switch"
                className={styles.switch}
                checked={documentRegion.draft.confidential}
                disabled={documentRegion.state === "conflict"}
                onChange={(event) => documentRegion.update({ confidential: event.target.checked })}
              />
              <span className={styles.switchText}>
                <span className={styles.switchLabel}>{t("profiles.confidential")}</span>
                <span className={styles.fieldHint}>{t("profiles.confidentialHint")}</span>
              </span>
            </label>
            */}
          </div>
        </div>
      </div>

      <footer className={styles.editorFooter}>
        <p className={styles.footerNote}>{t("profiles.autosaveNote")}</p>
        {deleteError && <p className={styles.saveStatusError}>{deleteError}</p>}
        <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
          {t("profiles.deleteProfile")}
        </Button>
      </footer>

      {confirmingDelete && (
        <ConfirmDialog
          title={t("profiles.deleteProfileConfirmTitle")}
          description={t("profiles.deleteProfileConfirmDescription", {
            name: documentRegion.draft.name,
          })}
          confirmLabel={t("profiles.deleteProfile")}
          onConfirm={() => void handleDeleteProfile()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}

/**
 * Catches a typo'd local model id at the moment it is typed — the fix for
 * the finding `reasoning-provider.ts`'s `resolveLocalModelId` doc comment
 * used to (wrongly) claim a `console.warn` already covered: that warn sits
 * behind two early returns that are always taken in every build this task
 * ships, so it reaches nobody (see that function's own doc comment). This
 * is the real catch.
 *
 * D12's `model:` field is shared across both reasoning modes (a profile can
 * ordinarily carry a Gemini id while running under `local-llama` — D13
 * forces that mode for a confidential profile regardless), so this must
 * never flag a legitimate Gemini id as wrong. There is no closed catalog of
 * Gemini model ids in this app to check against (unlike `LLM_CATALOG`,
 * which is closed and versioned) and inventing one here would be exactly
 * the kind of guessing at unmeasured data this plan refuses to do
 * elsewhere. Google's own Gemini model ids are conventionally
 * `gemini-*` (`DEFAULT_GEMINI_MODEL_ID` is `"gemini-3.8-flash"`), so a value
 * starting with that prefix is treated as an ordinary Gemini id and never
 * flagged — only a value that both fails to resolve as a local catalog
 * entry *and* does not look like a Gemini id gets the note, which is
 * exactly the shape of a genuine local-id typo. OpenAI's ids (`gpt-*`) and
 * Anthropic's (`claude-*`) get the same treatment since their modes exist.
 */
function looksLikeAnUnresolvedLocalModelTypo(model: string | undefined): boolean {
  const trimmed = model?.trim();
  if (!trimmed) return false;
  // A cloud provider's own id (`gemini-*`, `gpt-*` for OpenAI, ADR-0030, or
  // `claude-*` for Anthropic, ADR-0031) is an ordinary override, never a
  // local typo.
  if (/^(gemini|gpt-|claude-)/i.test(trimmed)) return false;
  return llmCatalogEntry(trimmed) === null;
}
