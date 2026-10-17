import { useTranslations } from "@invisible-assistant/i18n";
import { openCommitmentCount, type MeetingThread } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./threads.module.css";

export interface RecentThreadsProps {
  /** Most recently active first; only the first four are shown. */
  threads: readonly MeetingThread[];
  callCount: (threadId: string) => number;
  profileName: (slug: string | null) => string;
  onContinue: (thread: MeetingThread) => void;
  onOpenHistory: () => void;
}

/** How many recent threads Home lists (Claude Design "App 1 Home v2"). */
export const RECENT_THREADS_SHOWN = 4;

/**
 * Home's "Recent threads" (Claude Design "App 1 Home v2", spec §12): each
 * with its call count, open commitments and default help, and Continue —
 * which fills "Before you start" with the thread and its default help.
 * Nothing is drawn when there are no threads: creating one stays optional.
 */
export function RecentThreads({
  threads,
  callCount,
  profileName,
  onContinue,
  onOpenHistory,
}: RecentThreadsProps) {
  const t = useTranslations();
  if (threads.length === 0) return null;
  return (
    <section className={styles.recent} aria-labelledby="home-recent-threads">
      <div className={styles.recentHead}>
        <h2 id="home-recent-threads" className={styles.cardKicker}>
          {t("threads.recentThreads")}
        </h2>
        <button type="button" className={styles.linkButton} onClick={onOpenHistory}>
          {t("threads.allHistory")}
        </button>
      </div>
      <ul className={styles.recentList}>
        {threads.slice(0, RECENT_THREADS_SHOWN).map((thread) => (
          <li key={thread.id} className={styles.recentRow}>
            <span className={styles.recentText}>
              <span className={styles.recentName}>{thread.name}</span>
              <span className={styles.recentMeta}>
                {t("threads.recentMeta", {
                  count: callCount(thread.id),
                  open: openCommitmentCount(thread),
                  help: profileName(thread.defaultProfileSlug),
                })}
              </span>
            </span>
            <Button
              type="button"
              variant="secondary"
              className={styles.smallButton}
              aria-label={t("threads.continueNamed", { name: thread.name })}
              onClick={() => onContinue(thread)}
            >
              {t("threads.continue")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
