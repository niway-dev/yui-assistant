import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { DigestStatus, SessionSummary } from "@shared/types";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./history.module.css";
import { useSessionEvents, useSessionHistory } from "./use-session-history";

function formatTimestamp(t: number): string {
  return new Date(t).toLocaleString();
}

type DigestStatusMessageKey =
  | "history.digestNotStarted"
  | "history.digestPending"
  | "history.digestComplete"
  | "history.digestRefused"
  | "history.digestFailed";

function digestStatusKey(status: DigestStatus): DigestStatusMessageKey {
  switch (status) {
    case "not-started":
      return "history.digestNotStarted";
    case "pending":
      return "history.digestPending";
    case "complete":
      return "history.digestComplete";
    case "refused":
      return "history.digestRefused";
    case "failed":
      return "history.digestFailed";
  }
}

/**
 * The History view (`docs/execution-plan.md` Phase 9): every stored
 * session, and a detail view that renders one using the exact same
 * `<ThreadView>` component and projection Phase 7 already built for the
 * live view — not a second rendering path.
 */
export interface HistoryPageProps {
  /** A session to open on arrival — Home's "pick up where you left off" cards name one. Read once, at mount. */
  initialSessionId?: string | null;
}

export function HistoryPage({ initialSessionId = null }: HistoryPageProps = {}) {
  const t = useTranslations();
  const { sessions, loading, refresh } = useSessionHistory();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(initialSessionId);
  const [generating, setGenerating] = useState(false);
  const { events, loading: eventsLoading } = useSessionEvents(selectedSessionId);

  const selected: SessionSummary | undefined = sessions.find(
    (session) => session.sessionId === selectedSessionId,
  );

  const handleGenerateDigest = async (sessionId: string): Promise<void> => {
    setGenerating(true);
    try {
      await window.api.session.generateDigest(sessionId);
    } finally {
      setGenerating(false);
      void refresh();
    }
  };

  return (
    <div className={styles.page}>
      <Card title={t("history.title")} description={t("history.description")}>
        {loading && sessions.length === 0 ? (
          <p className={styles.loadingHint}>
            <YuiFace state="looking" size={28} />
            {t("history.loading")}
          </p>
        ) : sessions.length === 0 ? (
          <p className={styles.hint}>{t("history.empty")}</p>
        ) : (
          <ul className={styles.list}>
            {sessions.map((session) => (
              <li key={session.sessionId}>
                <button
                  type="button"
                  className={[
                    styles.listItem,
                    session.sessionId === selectedSessionId && styles.listItemActive,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => setSelectedSessionId(session.sessionId)}
                >
                  <span>
                    <strong>{session.profileSlug}</strong> — {formatTimestamp(session.startedAt)}
                  </span>
                  <span className={styles.digestBadge}>
                    {t(digestStatusKey(session.digest.status))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {selected && (
        <Card
          title={t("history.detailTitle", { profileSlug: selected.profileSlug })}
          description={formatTimestamp(selected.startedAt)}
        >
          <div className={styles.detailActions}>
            {(selected.digest.status === "failed" || selected.digest.status === "refused") && (
              <Button
                type="button"
                variant="secondary"
                disabled={generating}
                onClick={() => void handleGenerateDigest(selected.sessionId)}
              >
                {t("history.generateDigestButton")}
              </Button>
            )}
          </div>
          {eventsLoading ? (
            <p className={styles.loadingHint}>
              <YuiFace state="looking" size={28} />
              {t("history.loading")}
            </p>
          ) : (
            <ThreadView events={events} />
          )}
        </Card>
      )}
    </div>
  );
}
