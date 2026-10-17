import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Select } from "@renderer/ui/select";
import styles from "./threads.module.css";
import { useMeetingThreads } from "./use-meeting-threads";

/**
 * The profile editor's "Default thread — optional" (spec §2, Claude Design
 * "App 1 Home v2"): the thread Home preselects when starting from this
 * profile. A launch shortcut, never membership — it moves no call and is
 * ignored by Quick call and by an explicitly continued thread. Saved the
 * moment it changes, like the editor's other autosaved fields.
 */
export function DefaultThreadField({ slug }: { slug: string }) {
  const t = useTranslations();
  const { threads, profileDefaults, loading } = useMeetingThreads();
  const [error, setError] = useState<string | null>(null);
  const value = profileDefaults[slug] ?? "";

  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={`profile-default-thread-${slug}`}>
        {t("threads.defaultThread")}{" "}
        <span className={styles.fieldHint}>{t("threads.optional")}</span>
      </label>
      <Select
        id={`profile-default-thread-${slug}`}
        value={value}
        disabled={loading}
        onChange={(event) => {
          setError(null);
          void window.api.meetingThreads
            .setProfileDefault(slug, event.target.value || null)
            .then((result) => {
              if (!result.ok) setError(result.error.message);
            });
        }}
      >
        <option value="">{t("threads.notInThread")}</option>
        {threads.map((thread) => (
          <option key={thread.id} value={thread.id}>
            {thread.name}
          </option>
        ))}
      </Select>
      <p className={styles.fieldHint}>{t("threads.defaultThreadHint")}</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
