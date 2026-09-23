import { useState, type FormEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { TextField } from "@renderer/ui/text-field";
import { YuiFace } from "@renderer/ui/yui-face";
import { ProfileEditor } from "./profile-editor";
import { useProfiles } from "./use-profiles";
import styles from "./profiles.module.css";

/**
 * The profile list, "New profile" form, and the editor for whichever
 * profile is selected — all visible at once, side by side, rather than a
 * modal over the list (D30's own rejected alternative: "a modal editor over
 * a profile list... hides the other profiles while you work").
 */
export function ProfilesPage() {
  const t = useTranslations();
  const { profiles, loading, createProfile, refresh } = useProfiles();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [newProfileName, setNewProfileName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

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
                  <span>{profile.name}</span>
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
