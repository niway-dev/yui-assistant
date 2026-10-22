import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Plus } from "lucide-react";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { TextField } from "@renderer/ui/text-field";
import { YuiFace } from "@renderer/ui/yui-face";
import { ProfileEditor } from "./profile-editor";
import { useProfiles } from "./use-profiles";
import { ProfileIconGlyph } from "./profile-icon";
import styles from "./profiles.module.css";

/**
 * The profile list, "New profile" form, and the editor for whichever
 * profile is selected — all visible at once, side by side, rather than a
 * modal over the list (D30's own rejected alternative: "a modal editor over
 * a profile list... hides the other profiles while you work").
 */
export interface ProfilesPageProps {
  /** Open with the create form showing — Home's "New profile" and "Create your first profile" land here. */
  startCreating?: boolean;
  /** The empty state's "Start a quick call instead": back to Home, where the quick call lives. */
  onOpenHome?: () => void;
}

export function ProfilesPage({ startCreating = false, onOpenHome }: ProfilesPageProps) {
  const t = useTranslations();
  const { profiles, loading, createProfile, refresh } = useProfiles();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [newProfileName, setNewProfileName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // With no profiles the page is an empty state (design 3i) until the person
  // chooses to create one; the form is then the same one the list page uses.
  const [composing, setComposing] = useState(startCreating);
  const nameInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (composing) nameInputRef.current?.focus();
  }, [composing]);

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
      <Card title={t("profiles.title")} description={t("profiles.description")}>
        {loading && profiles.length === 0 ? (
          <p className={styles.loadingHint}>
            <YuiFace state="looking" size={28} />
            {t("profiles.loading")}
          </p>
        ) : profiles.length === 0 ? (
          <p className={styles.hint}>{t("profiles.empty")}</p>
        ) : (
          <ul className={styles.list}>
            {profiles.map((profile) => (
              <li key={profile.slug}>
                <button
                  type="button"
                  className={[
                    styles.listItem,
                    profile.slug === selectedSlug && styles.listItemActive,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-current={profile.slug === selectedSlug ? "true" : undefined}
                  onClick={() => setSelectedSlug(profile.slug)}
                >
                  <span className={styles.listItemName}>
                    <ProfileIconGlyph icon={profile.icon} className={styles.listItemIcon} />
                    {profile.name}
                  </span>
                  {profile.confidential && (
                    <span className={styles.confidentialBadge}>
                      {t("profiles.confidentialBadge")}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className={styles.addNoteForm} onSubmit={(event) => void handleCreate(event)}>
          <TextField
            ref={nameInputRef}
            placeholder={t("profiles.newProfilePlaceholder")}
            value={newProfileName}
            onChange={(event) => setNewProfileName(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={creating}>
            {t("profiles.newProfile")}
          </Button>
        </form>
        {createError && <p className={styles.saveStatusError}>{createError}</p>}
      </Card>

      {selectedSlug && <ProfileEditor slug={selectedSlug} onDeleted={handleDeleted} />}
    </div>
  );
}
