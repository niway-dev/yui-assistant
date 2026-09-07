import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { EngineStatusLine } from "@renderer/features/thread/engine-status-line";
import { ThreadView, type ThreadViewHandle } from "@renderer/features/thread/thread-view";
import type { SessionEvent } from "@shared/types";
import styles from "./panel.module.css";

/**
 * The clock time the session started, in the machine's own zone.
 *
 * Deliberately not the app's `TIME_ZONE` (UTC, what `useFormatter` would
 * apply): a person reading "session started" during the call compares it to
 * the clock on their own screen, and a UTC reading is wrong everywhere but
 * one zone. The locale still comes from the app, so the 12/24-hour form
 * follows the language the rest of the panel is in.
 */
function formatStartTime(locale: string, startedAt: number): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(startedAt),
  );
}

/**
 * The panel's Thread tab: what was said, what was asked and what the
 * checklist noticed, as it happens (spec "The panel — Thread").
 *
 * The rows are `<ThreadView>`'s, unchanged — the same component the base
 * app's Overlay tab and the History detail view render, so a stored session
 * and this live one still go through one renderer (`thread-view.tsx`'s own
 * doc comment, and `thread-view.equivalence.test.tsx`). What this tab adds is
 * the two things that only make sense while a call is running: where the
 * session began, and what the engine is doing right now.
 *
 * The engine status line sits above the divider, at the very top of the tab:
 * a person who wonders whether any of this is working looks here first (spec
 * "The panel"). The divider belongs to the thread beneath it.
 *
 * The `thread:navigate` subscription is a copy of `LiveThreadPanel`'s, not a
 * move: main broadcasts which action fired (it has no DOM to scroll), and
 * whichever thread is mounted answers it. The two never co-mount — `app.tsx`
 * renders one surface per window — and `LiveThreadPanel` is deleted with the
 * rest of the old shell in the next block, which is when the copy goes away.
 */
export function ThreadTab({
  events,
  sessionStartedAt,
}: {
  events: readonly SessionEvent[];
  /** `CurrentSession.startedAt` — main's own timestamp, never one this window invents. */
  sessionStartedAt: number | null;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const threadRef = useRef<ThreadViewHandle>(null);

  useEffect(
    () =>
      window.api.thread.onNavigate((action) => {
        switch (action) {
          case "previous-answer":
            threadRef.current?.focusPreviousAnswer();
            break;
          case "next-answer":
            threadRef.current?.focusNextAnswer();
            break;
          case "scroll-up":
            threadRef.current?.scrollBy("up");
            break;
          case "scroll-down":
            threadRef.current?.scrollBy("down");
            break;
        }
      }),
    [],
  );

  return (
    <div className={styles.threadTab}>
      <EngineStatusLine />
      {sessionStartedAt !== null && (
        <p className={styles.startedDivider} data-testid="panel-session-started">
          {t("panel.sessionStarted", { time: formatStartTime(locale, sessionStartedAt) })}
        </p>
      )}
      <ThreadView ref={threadRef} events={events} />
    </div>
  );
}
