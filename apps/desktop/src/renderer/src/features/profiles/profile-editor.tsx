import { useEffect, useState, type FormEvent } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  DEFAULT_PROFILE_ICON,
  PROFILE_ICONS,
  llmCatalogEntry,
  type ProfileAudioSaving,
  type ProfileChecklistDto,
  type ProfileDocumentDto,
  type ProfileEditorSnapshotDto,
  type ProfileNoteDto,
} from "@shared/types";
import { SegmentedControl } from "@renderer/features/settings/settings-primitives";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { TextField } from "@renderer/ui/text-field";
import { YuiFace } from "@renderer/ui/yui-face";
import { ConfirmDialog } from "./confirm-dialog";
import { NoteEditor } from "./note-editor";
import { PROFILE_ICON_GLYPHS } from "./profile-icon";
import { SaveStatus } from "./save-status";
import { useAutosaveRegion } from "./use-autosave-region";
import styles from "./profiles.module.css";

const AUDIO_SAVING_OPTIONS = [
  { value: "default", key: "profiles.audioSavingDefault" },
  { value: "always", key: "profiles.audioSavingAlways" },
  { value: "never", key: "profiles.audioSavingNever" },
] as const satisfies ReadonlyArray<{ value: ProfileAudioSaving; key: MessageKey }>;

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
        icon: value.icon,
        audioSaving: value.audioSaving,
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

  return (
    <div className={styles.editor}>
      <Card title={t("profiles.documentTitle")} description={t("profiles.documentDescription")}>
        <div className={styles.editorHeaderRow}>
          <SaveStatus
            state={documentRegion.state}
            lastSavedAt={documentRegion.lastSavedAt}
            errorMessage={documentRegion.errorMessage}
          />
        </div>

        {documentRegion.state === "conflict" && documentRegion.conflictCurrent && (
          <div className={styles.conflictBanner} role="alert">
            <p>{t("profiles.conflictDocument")}</p>
            <div className={styles.confirmActions}>
              <Button type="button" variant="secondary" onClick={documentRegion.reloadFromDisk}>
                {t("profiles.reload")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  void navigator.clipboard?.writeText(documentRegion.draft.instructions)
                }
              >
                {t("profiles.copyDraft")}
              </Button>
            </div>
          </div>
        )}

        <label className={styles.field}>
          <span className={styles.label}>{t("profiles.name")}</span>
          <TextField
            value={documentRegion.draft.name}
            disabled={documentRegion.state === "conflict"}
            onChange={(event) => documentRegion.update({ name: event.target.value })}
            onBlur={() => void documentRegion.flush()}
          />
        </label>

        <div className={styles.field}>
          <span className={styles.label}>{t("profiles.slug")}</span>
          {/* Slug immutability (D30): shown, never editable — "renaming" only ever edits `name`. */}
          <span className={styles.slugValue}>{slug}</span>
        </div>

        {/* The glyph Home draws on this profile's card. Toggles drawn in the
            DOM, not a native <select> (ADR-0073). A stored value the catalog
            does not know leaves none pressed and is kept until one is picked. */}
        <div className={styles.field}>
          <span className={styles.label} id="profile-icon-label">
            {t("profiles.icon")}
          </span>
          <div
            className={styles.iconPicker}
            role="group"
            aria-labelledby="profile-icon-label"
            aria-describedby="profile-icon-hint"
          >
            {PROFILE_ICONS.map((icon) => {
              const { icon: Glyph, labelKey } = PROFILE_ICON_GLYPHS[icon];
              const pressed = (documentRegion.draft.icon ?? DEFAULT_PROFILE_ICON) === icon;
              return (
                <button
                  key={icon}
                  type="button"
                  className={styles.iconOption}
                  aria-pressed={pressed}
                  aria-label={t(labelKey)}
                  disabled={documentRegion.state === "conflict"}
                  // Debounced like the checkbox: a flush right here would save
                  // the draft from before this click (`draftRef` updates on the next render).
                  onClick={() => documentRegion.update({ icon })}
                >
                  <Glyph aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <p id="profile-icon-hint" className={styles.iconHint}>
            {t("profiles.iconHint")}
          </p>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>{t("profiles.model")}</span>
          <TextField
            value={documentRegion.draft.model ?? ""}
            placeholder={t("profiles.modelPlaceholder")}
            disabled={documentRegion.state === "conflict"}
            onChange={(event) => documentRegion.update({ model: event.target.value || undefined })}
            onBlur={() => void documentRegion.flush()}
            aria-describedby={
              looksLikeAnUnresolvedLocalModelTypo(documentRegion.draft.model)
                ? "profile-model-note"
                : undefined
            }
          />
        </label>
        {/* Outside the <label> above, not inside it: a <label>'s content
            model is phrasing content, which a <p> is not, and nesting it
            there also made clicking the note activate the label. Tied to
            the field with aria-describedby instead, which does not care
            about DOM position — see N2, task-5-rereview.md. `.fieldNote`,
            not `.hint` (its own doc comment, profiles.module.css) — spaced
            to read as attached to the input above it rather than the
            confidential checkbox below (New 2, task-5-rereview-2.md). */}
        {looksLikeAnUnresolvedLocalModelTypo(documentRegion.draft.model) && (
          <p id="profile-model-note" className={styles.fieldNote}>
            {t("profiles.modelUnknownLocalId")}
          </p>
        )}

        <label className={styles.checkboxField}>
          <input
            type="checkbox"
            checked={documentRegion.draft.confidential}
            disabled={documentRegion.state === "conflict"}
            onChange={(event) => documentRegion.update({ confidential: event.target.checked })}
          />
          <span>{t("profiles.confidential")}</span>
        </label>

        <div className={styles.field}>
          <span className={styles.label}>{t("profiles.audioSaving")}</span>
          <SegmentedControl
            label={t("profiles.audioSaving")}
            value={documentRegion.draft.audioSaving ?? "default"}
            disabled={documentRegion.state === "conflict"}
            options={AUDIO_SAVING_OPTIONS.map(({ value, key }) => ({ value, label: t(key) }))}
            onValueChange={(audioSaving) => documentRegion.update({ audioSaving })}
          />
          <p className={styles.iconHint}>{t("profiles.audioSavingHint")}</p>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>{t("profiles.instructions")}</span>
          <textarea
            className={styles.instructionsTextarea}
            value={documentRegion.draft.instructions}
            disabled={documentRegion.state === "conflict"}
            onChange={(event) => documentRegion.update({ instructions: event.target.value })}
            onBlur={() => void documentRegion.flush()}
          />
        </label>
      </Card>

      <Card title={t("profiles.checklistTitle")} description={t("profiles.checklistDescription")}>
        <SaveStatus
          state={checklistRegion.state}
          lastSavedAt={checklistRegion.lastSavedAt}
          errorMessage={checklistRegion.errorMessage}
        />
        {checklistRegion.state === "conflict" && checklistRegion.conflictCurrent && (
          <div className={styles.conflictBanner} role="alert">
            <p>{t("profiles.conflictChecklist")}</p>
            <div className={styles.confirmActions}>
              <Button type="button" variant="secondary" onClick={checklistRegion.reloadFromDisk}>
                {t("profiles.reload")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void navigator.clipboard?.writeText(checklistRegion.draft.text)}
              >
                {t("profiles.copyDraft")}
              </Button>
            </div>
          </div>
        )}
        <textarea
          className={styles.checklistTextarea}
          aria-label={t("profiles.checklistTitle")}
          value={checklistRegion.draft.text}
          disabled={checklistRegion.state === "conflict"}
          onChange={(event) => checklistRegion.update({ text: event.target.value })}
          onBlur={() => void checklistRegion.flush()}
        />
      </Card>

      <Card title={t("profiles.notesTitle")} description={t("profiles.notesDescription")}>
        {notes.map((note) => (
          <NoteEditor key={note.filename} slug={slug} note={note} onDeleted={handleNoteDeleted} />
        ))}
        <form className={styles.addNoteForm} onSubmit={(event) => void handleAddNote(event)}>
          <TextField
            placeholder={t("profiles.newNotePlaceholder")}
            value={newNoteFilename}
            onChange={(event) => setNewNoteFilename(event.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={creatingNote}>
            {t("profiles.addNote")}
          </Button>
        </form>
        {newNoteError && <p className={styles.saveStatusError}>{newNoteError}</p>}
      </Card>

      <div className={styles.dangerZone}>
        <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
          {t("profiles.deleteProfile")}
        </Button>
        {deleteError && <p className={styles.saveStatusError}>{deleteError}</p>}
      </div>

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
