import { useState } from "react";
import { Panel, type PanelTab } from "@renderer/features/panel/panel";
import { useSessionChecklist } from "@renderer/features/checklist/use-session-checklist";
import { useSession } from "@renderer/features/session/session-context";
import { useThreadEvents } from "@renderer/features/thread/use-thread-events";
import { useProfileSummary } from "@renderer/features/widget/use-profile-summary";
import styles from "./panel-surface.module.css";

/**
 * What the panel window renders (spec "Two windows, both protected"): the
 * tabs, the thread and the composer, filling a window of its own.
 *
 * Everything it shows arrives over IPC, and every one of those reads already
 * existed — `useSession` follows `session:changed`, `useThreadEvents` seeds
 * from `thread:get-events` and follows `thread:event-appended`, and the
 * engine status line inside the Thread tab follows
 * `transcription:state-changed`. That is what makes a second window cheap
 * here: main already broadcast all three to every window, because the base
 * app read them too.
 *
 * It deliberately mounts no capture. `useSessionCapture` belongs to the
 * widget's surface and to nothing else — a second mount would start a second
 * engine run against the same session and, on the way out, leave a microphone
 * live with no owner. `panel-surface.test.tsx` asserts that directly.
 *
 * The selected tab is this window's own state: nothing outside it selects a
 * tab any more, now that the widget's Ask — the one control that ever reached
 * across — is gone.
 */
export function PanelSurface() {
  const { currentSession } = useSession();
  const events = useThreadEvents(currentSession?.sessionId ?? null);
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  const sessionId = currentSession?.sessionId ?? null;
  const checklist = useSessionChecklist(sessionId);
  const [tab, setTab] = useState<PanelTab>("thread");

  return (
    <section data-testid="panel-surface" className={styles.surface}>
      <Panel
        tab={tab}
        onSelectTab={setTab}
        // The panel does not hide itself: it asks main, which answers through
        // the same `router.togglePanel()` the shortcut and the widget's own
        // toggle reach (spec "Window lifecycle").
        onCollapse={() => void window.api.panel.collapse()}
        events={events}
        sessionStartedAt={currentSession?.startedAt ?? null}
        checklist={checklist}
        profileName={summary?.name ?? null}
        onToggleChecklistItem={(itemId) => {
          if (sessionId) void window.api.checklist.toggle(sessionId, itemId);
        }}
        onAddChecklistItem={(text) => {
          if (sessionId) void window.api.checklist.add(sessionId, text);
        }}
      />
    </section>
  );
}
