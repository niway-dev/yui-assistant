import { useEffect, useRef, useState, type FormEvent } from "react";
import { type MessageKey, useTranslations } from "@invisible-assistant/i18n";
import { Lock, Plus } from "lucide-react";
import { llmCatalogEntry, type ProfileSummaryDto } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import { YuiFace } from "@renderer/ui/yui-face";
import { ProfileEditor } from "./profile-editor";
import { useProfiles } from "./use-profiles";
import styles from "./profiles.module.css";

/**
 * The profile list and the editor for whichever profile is selected, side by
 * side rather than a modal over the list (D30's own rejected alternative: "a
 * modal editor over a profile list... hides the other profiles while you
 * work"). Laid out as Claude Design "App 1 Home v2"'s Profiles screen: a
 * narrow list pane with "New", and the editor filling the rest.
 */
export interface ProfilesPageProps {
  /** Open with the create form showing — Home's "New profile" and "Create your first profile" land here. */
  startCreating?: boolean;
  /** The empty state's "Start a quick call instead": back to Home, where the quick call lives. */
  onOpenHome?: () => void;
}

/** What a list row says under a profile's name: where its answers run. */
function rowMetaKey(profile: ProfileSummaryDto): {
  key: MessageKey;
  values?: Record<string, string>;
} {
  if (profile.confidential) return { key: "profiles.rowConfidential" };
  if (profile.model) {
    return llmCatalogEntry(profile.model)
      ? { key: "profiles.rowLocalModel", values: { model: profile.model } }
      : { key: "profiles.rowModel", values: { model: profile.model } };
  }
  return { key: "profiles.rowDefaults" };
}

export function ProfilesPage({ startCreating = false, onOpenHome }: ProfilesPageProps) {
  const t = useTranslations();
  const { profiles, loading, createProfile, refresh } = useProfiles();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [newProfileName, setNewProfileName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // With no profiles the page is an empty state (design 3i) until the person
  // chooses to create one; the form is then the same one the list pane uses.
  const [composing, setComposing] = useState(startCreating);
  const nameInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (composing) nameInputRef.current?.focus();
  }, [composing]);

  // The editor is never empty while there is something to edit: the first
  // profile opens by itself, and a deleted one hands over to the next.
  useEffect(() => {
    if (loading) return;
    if (selectedSlug !== null && profiles.some((profile) => profile.slug === selectedSlug)) return;
    setSelectedSlug(profiles[0]?.slug ?? null);
  }, [loading, profiles, selectedSlug]);

  const handleCreate = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const name = newProfileName.trim();
    if (!name) return;

    setCreating(true);
    setCreateError(null);
    const result = await createProfile({ name });
    setCreating(false);

    if (result.ok) {
      setNewProfileName("");
      setComposing(false);
      setSelectedSlug(result.value.slug);
    } else {
      setCreateError(result.error.message);
    }
  };

  const handleDeleted = (): void => {
    setSelectedSlug(null);
    void refresh();
  };

  if (!loading && profiles.length === 0 && !composing) {
    return (
      <div className={styles.emptyState}>
        <YuiFace state="idle" size={56} />
        <h1 className={styles.emptyTitle}>{t("profiles.emptyTitle")}</h1>
        <p className={styles.emptyBody}>{t("profiles.emptyBody")}</p>
        <div className={styles.emptyActions}>
          <Button type="button" variant="primary" onClick={() => setComposing(true)}>
            <Plus className={styles.emptyIcon} aria-hidden="true" />
            {t("profiles.createProfile")}
          </Button>
          {onOpenHome && (
            <Button type="button" variant="ghost" onClick={onOpenHome}>
              {t("profiles.quickInstead")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <nav className={styles.listPane} aria-label={t("profiles.title")}>
        <div className={styles.listHeader}>
          <h1 className={styles.listTitle}>{t("profiles.title")}</h1>
          <Button
            type="button"
            variant="secondary"
            className={styles.newButton}
            aria-expanded={composing}
            onClick={() => setComposing((open) => !open)}
          >
            <Plus className={styles.newIcon} aria-hidden="true" />
            {t("profiles.new")}
          </Button>
        </div>
        <p className={styles.listDescription}>{t("profiles.description")}</p>

        {composing && (
          <form className={styles.createForm} onSubmit={(event) => void handleCreate(event)}>
            <TextField
              ref={nameInputRef}
              placeholder={t("profiles.newProfilePlaceholder")}
              aria-label={t("profiles.newProfilePlaceholder")}
              value={newProfileName}
              onChange={(event) => setNewProfileName(event.target.value)}
            />
            <Button type="submit" variant="primary" disabled={creating}>
              {t("profiles.newProfile")}
            </Button>
            {createError && <p className={styles.saveStatusError}>{createError}</p>}
          </form>
        )}

        {loading && profiles.length === 0 ? (
          <p className={styles.loadingHint}>
            <YuiFace state="looking" size={28} />
            {t("profiles.loading")}
          </p>
        ) : profiles.length === 0 ? (
          <p className={styles.hint}>{t("profiles.empty")}</p>
        ) : (
          <ul className={styles.list}>
            {profiles.map((profile) => {
              const meta = rowMetaKey(profile);
              return (
                <li key={profile.slug}>
                  <button
                    type="button"
                    className={styles.listItem}
                    aria-current={profile.slug === selectedSlug ? "true" : undefined}
                    onClick={() => setSelectedSlug(profile.slug)}
                  >
                    <span className={styles.listItemName}>
                      {profile.name}
                      {profile.confidential && (
                        <Lock
                          className={styles.listItemLock}
                          aria-label={t("profiles.confidentialBadge")}
                        />
                      )}
                    </span>
                    <span className={styles.listItemMeta}>{t(meta.key, meta.values)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <section className={styles.editorPane} aria-label={t("profiles.editorLabel")}>
        {selectedSlug ? (
          <ProfileEditor slug={selectedSlug} onDeleted={handleDeleted} />
        ) : (
          !loading && <p className={styles.editorEmpty}>{t("profiles.pickOne")}</p>
        )}
      </section>
    </div>
  );
}
