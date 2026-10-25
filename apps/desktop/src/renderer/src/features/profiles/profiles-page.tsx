import { useMemo, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Plus } from "lucide-react";
import type { ProfileOperationResult } from "@shared/types";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { ProfileEditor } from "./profile-editor";
import { ProfilesSidebar, type ProfileUsage } from "./profiles-sidebar";
import { useProfiles } from "./use-profiles";
import styles from "./profiles.module.css";

/**
 * Two columns that scroll on their own: the profile list on the left and the
 * editor for the selected profile on the right, so the other profiles stay in
 * view while you work on one (D30's rejected alternative: a modal editor over
 * the list). `BaseApp` mounts this page in the `fill` layout.
 */
export interface ProfilesPageProps {
  /** Open with the create field showing — Home's "New profile" and "Create your first profile" land here. */
  startCreating?: boolean;
  /** The empty state's "Start a quick call instead": back to Home, where the quick call lives. */
  onOpenHome?: () => void;
}

export function ProfilesPage({ startCreating = false, onOpenHome }: ProfilesPageProps) {
  const t = useTranslations();
  const { profiles, loading, createProfile, refresh } = useProfiles();
  const { sessions } = useSessionHistory();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  // With no profiles the page is an empty state until the person chooses to
  // create one; the sidebar's inline field is then the create form.
  const [composing, setComposing] = useState(startCreating);

  const usage = useMemo(() => {
    const map = new Map<string, ProfileUsage>();
    for (const session of sessions) {
      const previous = map.get(session.profileSlug);
      map.set(session.profileSlug, {
        calls: (previous?.calls ?? 0) + 1,
        lastAt: Math.max(previous?.lastAt ?? 0, session.startedAt),
      });
    }
    return map;
  }, [sessions]);

  // The design always shows an editor: until the person picks one, the first
  // profile (the list's own name order) is the selected one.
  const activeSlug =
    selectedSlug !== null && profiles.some((profile) => profile.slug === selectedSlug)
      ? selectedSlug
      : (profiles[0]?.slug ?? null);

  const handleCreate = async (name: string): Promise<ProfileOperationResult<{ slug: string }>> => {
    const result = await createProfile({ name });
    if (result.ok) setSelectedSlug(result.value.slug);
    return result;
  };

  const handleDeleted = (): void => {
    void refresh().then(() => setSelectedSlug(null));
  };

  // Refresh first: selecting a slug the list does not hold yet would fall back
  // to the first profile and remount the editor in between (as handleDeleted).
  const handleDuplicated = (slug: string): void => {
    void refresh().then(() => setSelectedSlug(slug));
  };

  // BaseApp watches the handoff: it switches to Home, and Home applies the
  // profile and clears it. A fresh object each time, so a second start with
  // the same slug still navigates.
  const handleStartCall = (slug: string): void => {
    useSetupHandoff.getState().set({ kind: "profile", slug });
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
      <ProfilesSidebar
        profiles={profiles}
        loading={loading}
        selectedSlug={activeSlug}
        onSelect={setSelectedSlug}
        onCreate={handleCreate}
        startCreating={composing}
        usage={usage}
      />
      <div className={styles.editorColumn}>
        {activeSlug && (
          <ProfileEditor
            key={activeSlug}
            slug={activeSlug}
            usage={usage.get(activeSlug) ?? null}
            onDeleted={handleDeleted}
            onDuplicated={handleDuplicated}
            onSaved={() => void refresh()}
            onStartCall={handleStartCall}
          />
        )}
      </div>
    </div>
  );
}
