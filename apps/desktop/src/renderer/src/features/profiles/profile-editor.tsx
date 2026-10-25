import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import {
  DEFAULT_PROFILE_ICON,
  PROFILE_ICONS,
  type ProfileChecklistDto,
  type ProfileDocumentDto,
  type ProfileEditorSnapshotDto,
  type ProfileNoteDto,
} from "@shared/types";
import { formatSessionDate } from "@renderer/features/home/session-meta";
import { StatusPill, type StatusPillTone } from "@renderer/features/settings/settings-primitives";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { ChecklistTemplate } from "./checklist-template";
import { ConfirmDialog } from "./confirm-dialog";
import { PROFILE_ICON_GLYPHS, ProfileIconGlyph } from "./profile-icon";
import { ProfileAnswersCard } from "./profile-answers-card";
import { ProfileMenu } from "./profile-menu";
import { ReferenceMaterial } from "./reference-material";
import { SaveStatus } from "./save-status";
import type { ProfileUsage } from "./profiles-sidebar";
import { useAutosaveRegion, type AutosaveState } from "./use-autosave-region";
import styles from "./profiles.module.css";
import editor from "./profile-editor.module.css";

export interface ProfileEditorProps {
  slug: string;
  usage: ProfileUsage | null;
  onDeleted: () => void;
  /** After Duplicate created the copy: select it. */
  onDuplicated: (slug: string) => void;
  onStartCall: (slug: string) => void;
  /** After the document or a note was saved: the list shows the name, icon, lock and file count. */
  onSaved?: () => void;
}

/**
 * Loads the editor snapshot for `slug`, then hands off to
 * {@link ProfileEditorForm}. Split in two so the autosave hooks (which need
 * a real starting value) are only ever mounted once that value exists —
 * `key={slug}` on the inner component remounts it (and every autosave
 * region inside it) fresh whenever the selected profile changes, so no
 * state from a previously-open profile can leak into the next one.
 */
export function ProfileEditor({
  slug,
  usage,
  onDeleted,
  onDuplicated,
  onStartCall,
  onSaved,
}: ProfileEditorProps) {
  const t = useTranslations();
  const [reloadNonce, setReloadNonce] = useState(0);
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
  }, [slug, t, reloadNonce]);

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

  return (
    <ProfileEditorForm
      key={slug}
      slug={slug}
      snapshot={snapshot}
      usage={usage}
      onDeleted={onDeleted}
      onDuplicated={onDuplicated}
      onStartCall={onStartCall}
      onSaved={onSaved}
      onReread={() => setReloadNonce((nonce) => nonce + 1)}
    />
  );
}

interface ProfileEditorFormProps extends ProfileEditorProps {
  snapshot: ProfileEditorSnapshotDto;
  /** Reload from disk when a conflict carried no on-disk value: load the profile again. */
  onReread: () => void;
}

const PILL_TONE: Record<AutosaveState, StatusPillTone> = {
  idle: "ok",
  saved: "ok",
  saving: "neutral",
  error: "danger",
  conflict: "warn",
};

function ProfileEditorForm({
  slug,
  snapshot,
  usage,
  onDeleted,
  onDuplicated,
  onStartCall,
  onSaved,
  onReread,
}: ProfileEditorFormProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [notes, setNotes] = useState<ProfileNoteDto[]>(snapshot.notes);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [pickingIcon, setPickingIcon] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // The visible name/model/confidential/instructions fields all live in one
  // profile.md document, so they share exactly one autosave region — every
  // field's onChange calls this same region's update(), which is what makes
  // "one document write, not four independent ones racing each other" true
  // (D30) — see use-autosave-region.ts's own doc comment for the mechanism.
  const documentRegion = useAutosaveRegion<ProfileDocumentDto>({
    initialValue: snapshot.document,
    save: async (value) => {
      // An empty name is never written: the draft stays, the footer says why.
      if (!value.name.trim()) {
        return { ok: false, error: { kind: "invalid", message: t("profiles.nameRequired") } };
      }
      const result = await window.api.profiles.updateDocument({
        slug: value.slug,
        name: value.name,
        confidential: value.confidential,
        model: value.model,
        icon: value.icon,
        audioSaving: value.audioSaving,
        instructions: value.instructions,
        unknownFrontmatterLines: value.unknownFrontmatterLines,
        expectedRevision: value.revision,
      });
      if (result.ok) onSaved?.();
      return result;
    },
    // Typing during a write keeps the newer text and takes only the new revision.
    rebase: (local, saved) => ({ ...local, revision: saved.revision }),
  });

  const checklistRegion = useAutosaveRegion<ProfileChecklistDto>({
    initialValue: snapshot.checklist,
    save: async (value) => {
      const result = await window.api.profiles.updateChecklist({
        slug,
        text: value.text,
        expectedRevision: value.revision,
      });
      // The main process re-serialises the checklist (trims, drops empty
      // bullets); keep the local text so typing is not fought, take the revision.
      if (!result.ok) return result;
      return { ok: true, value: { text: value.text, revision: result.value.revision } };
    },
    rebase: (local, saved) => ({ ...local, revision: saved.revision }),
  });

  const draft = documentRegion.draft;
  const documentConflict = documentRegion.state === "conflict";
  const checklistConflict = checklistRegion.state === "conflict";
  const nameEmpty = draft.name.trim() === "";

  const handleDelete = async (): Promise<void> => {
    setConfirmingDelete(false);
    const result = await window.api.profiles.delete({ slug, confirmed: true });
    if (result.ok) onDeleted();
    else setActionError(result.error.message);
  };

  // Duplicate = create the copy, then carry the checklist and every note over.
  const handleDuplicate = async (): Promise<void> => {
    setActionError(null);
    // A first copy is "<name> copy"; a taken name retries "copy 2", "copy 3"…
    const suffix = t("profiles.duplicateSuffix");
    const base = draft.name.trim() ? `${draft.name}${suffix}` : suffix.trim();
    let copySlug: string | null = null;
    try {
      for (let attempt = 1; attempt <= 10 && copySlug === null; attempt += 1) {
        const created = await window.api.profiles.create({
          name: attempt === 1 ? base : `${base} ${attempt}`,
          confidential: draft.confidential,
          model: draft.model,
          icon: draft.icon,
          instructions: draft.instructions,
        });
        if (created.ok) {
          copySlug = created.value.slug;
        } else if (created.error.kind !== "collision" || attempt === 10) {
          setActionError(created.error.message);
          return;
        }
      }
      if (copySlug === null) return;
      if (checklistRegion.draft.text) {
        // `create` already wrote an empty checklist.md, so the write needs the
        // revision of that file, not `null` (which would read as a conflict).
        const fresh = await window.api.profiles.get(copySlug);
        const checklist = await window.api.profiles.updateChecklist({
          slug: copySlug,
          text: checklistRegion.draft.text,
          expectedRevision: fresh?.checklist.revision ?? null,
        });
        if (!checklist.ok) {
          setActionError(checklist.error.message);
          onDuplicated(copySlug);
          return;
        }
      }
      for (const note of notes) {
        const copied = await window.api.profiles.updateNote({
          slug: copySlug,
          filename: note.filename,
          content: note.content,
          expectedRevision: null,
        });
        if (!copied.ok) {
          setActionError(copied.error.message);
          onDuplicated(copySlug);
          return;
        }
      }
      onDuplicated(copySlug);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
      // The copy exists even if a later write threw: show the half-copy.
      if (copySlug !== null) onDuplicated(copySlug);
    }
  };

  const pillLabel = nameEmpty
    ? t("profiles.badgeUnsaved")
    : documentRegion.state === "saving"
      ? t("profiles.badgeSaving")
      : documentRegion.state === "error"
        ? t("profiles.badgeFailed")
        : documentRegion.state === "conflict"
          ? t("profiles.badgeConflict")
          : documentRegion.dirty
            ? t("profiles.badgeUnsaved")
            : t("profiles.badgeSaved");
  const pillTone: StatusPillTone = nameEmpty
    ? "warn"
    : documentRegion.dirty && documentRegion.state === "idle"
      ? "warn"
      : PILL_TONE[documentRegion.state];
  const showCheck =
    !nameEmpty &&
    !documentRegion.dirty &&
    (documentRegion.state === "saved" || documentRegion.state === "idle");

  return (
    <div className={editor.root}>
      <div className={editor.scroll}>
        <div className={editor.headerRow}>
          <button
            type="button"
            className={editor.iconButton}
            aria-label={t("profiles.icon")}
            aria-expanded={pickingIcon}
            onClick={() => setPickingIcon((open) => !open)}
          >
            <ProfileIconGlyph icon={draft.icon} />
          </button>
          <input
            className={editor.nameInput}
            aria-label={t("profiles.name")}
            placeholder={t("profiles.namePlaceholder")}
            value={draft.name}
            disabled={documentConflict}
            onChange={(event) => documentRegion.update({ name: event.target.value })}
            onBlur={() => void documentRegion.flush()}
          />
          <span className={editor.pillSlot}>
            <StatusPill tone={pillTone}>
              {showCheck && <Check size={11} aria-hidden="true" />}
              {pillLabel}
            </StatusPill>
          </span>
          <ProfileMenu
            onDuplicate={() => void handleDuplicate()}
            onStartCall={() => onStartCall(slug)}
            onDelete={() => setConfirmingDelete(true)}
          />
        </div>

        {/* Toggles drawn in the DOM, not a native <select> (ADR-0073). A stored
            value the catalog does not know leaves none pressed until one is picked. */}
        {pickingIcon && (
          <div className={editor.iconPicker} role="group" aria-label={t("profiles.icon")}>
            {PROFILE_ICONS.map((icon) => {
              const { icon: Glyph, labelKey } = PROFILE_ICON_GLYPHS[icon];
              return (
                <button
                  key={icon}
                  type="button"
                  className={editor.iconOption}
                  aria-pressed={(draft.icon ?? DEFAULT_PROFILE_ICON) === icon}
                  aria-label={t(labelKey)}
                  disabled={documentConflict}
                  // Debounced: a flush here would save the draft from before this click.
                  onClick={() => documentRegion.update({ icon })}
                >
                  <Glyph aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        <p className={editor.usage}>
          {usage && usage.calls > 0 && usage.lastAt !== null
            ? t("profiles.usedIn", {
                count: usage.calls,
                when: formatSessionDate(locale, usage.lastAt),
              })
            : t("profiles.notUsed")}
        </p>
        {actionError && (
          <p className={editor.error} role="alert">
            {actionError}
          </p>
        )}

        {documentConflict && (
          <div className={editor.conflict} role="alert">
            <p>{t("profiles.conflictDocument")}</p>
            <div className={editor.conflictActions}>
              <Button
                type="button"
                variant="secondary"
                onClick={documentRegion.conflictCurrent ? documentRegion.reloadFromDisk : onReread}
              >
                {t("profiles.reload")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void navigator.clipboard?.writeText(draft.instructions)}
              >
                {t("profiles.copyDraft")}
              </Button>
            </div>
          </div>
        )}

        <div className={editor.body}>
          <label className={editor.field}>
            <span className={editor.fieldTitle}>{t("profiles.helpTitle")}</span>
            <textarea
              className={editor.textarea}
              rows={4}
              placeholder={t("profiles.helpPlaceholder")}
              value={draft.instructions}
              disabled={documentConflict}
              onChange={(event) => documentRegion.update({ instructions: event.target.value })}
              onBlur={() => void documentRegion.flush()}
            />
            <span className={editor.fieldMeta}>
              <span>{t("profiles.helpSent")}</span>
              <span className={editor.mono}>
                {t("profiles.helpChars", { count: draft.instructions.length })}
              </span>
            </span>
          </label>

          <ReferenceMaterial
            slug={slug}
            notes={notes}
            onNotesChange={(next) => {
              setNotes(next);
              onSaved?.();
            }}
          />

          {checklistConflict && (
            <div className={editor.conflict} role="alert">
              <p>{t("profiles.conflictChecklist")}</p>
              <div className={editor.conflictActions}>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={
                    checklistRegion.conflictCurrent ? checklistRegion.reloadFromDisk : onReread
                  }
                >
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
          <ChecklistTemplate
            text={checklistRegion.draft.text}
            disabled={checklistConflict}
            onChange={(text) => checklistRegion.update({ text })}
            onFlush={() => void checklistRegion.flush()}
          />

          <ProfileAnswersCard
            model={draft.model}
            confidential={draft.confidential}
            disabled={documentConflict}
            onModelChange={(model) => documentRegion.update({ model })}
            onConfidentialChange={(confidential) => documentRegion.update({ confidential })}
            audioSaving={draft.audioSaving}
            onAudioSavingChange={(audioSaving) => documentRegion.update({ audioSaving })}
            onFlush={() => void documentRegion.flush()}
          />
        </div>
      </div>

      <div className={editor.footer}>
        <span className={nameEmpty ? editor.footerError : undefined}>
          {nameEmpty ? t("profiles.nameRequired") : t("profiles.footerAutosave")}
        </span>
        {!nameEmpty && documentRegion.state === "error" && (
          <SaveStatus
            state={documentRegion.state}
            lastSavedAt={documentRegion.lastSavedAt}
            errorMessage={documentRegion.errorMessage}
          />
        )}
      </div>

      {confirmingDelete && (
        <ConfirmDialog
          title={t("profiles.deleteProfileConfirmTitle")}
          description={t("profiles.deleteProfileConfirmDescription", { name: draft.name })}
          confirmLabel={t("profiles.deleteProfile")}
          onConfirm={() => void handleDelete()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}
