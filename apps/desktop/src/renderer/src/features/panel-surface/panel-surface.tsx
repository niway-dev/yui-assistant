import { useEffect, useState } from "react";
import { Panel, type PanelTab } from "@renderer/features/panel/panel";
import { FreeSessionsGate } from "@renderer/features/free-sessions/free-sessions-gate";
import { useSessionChecklist } from "@renderer/features/checklist/use-session-checklist";
import { useSession } from "@renderer/features/session/session-context";
import { useThreadEvents } from "@renderer/features/thread/use-thread-events";
import { useScripts } from "@renderer/features/scripts/use-scripts";
import { useProfileSummary } from "@renderer/features/widget/use-profile-summary";
import styles from "./panel-surface.module.css";
import { usePanelMoved } from "./use-panel-moved";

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
 * The selected tab is this window's own state. The rail's Checklist row asks
 * main to open the panel on a tab (`panel:show-tab`); main tells this window
 * (`panel:select-tab`) and this window reports back what it shows, which is
 * how the rail knows when to highlight.
 */
export function PanelSurface() {
  const { currentSession } = useSession();
  const events = useThreadEvents(currentSession?.sessionId ?? null);
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  const sessionId = currentSession?.sessionId ?? null;
  const checklist = useSessionChecklist(sessionId);
  // App-wide, not the profile's: the Script tab reads scripts, never notes (ADR-0090).
  const { scripts } = useScripts();
  const [tab, setTab] = useState<PanelTab>("thread");
  const moved = usePanelMoved();

  // The rail asks main for a tab (its Checklist row) and main relays it here;
  // this window is the only owner of the tab, so it applies it as an ordinary
  // selection.
  useEffect(() => window.api.panel.onSelectTab(setTab), []);
  // Every change goes back to main, which rebroadcasts it so the rail can
  // highlight its Checklist row while this is the tab on screen.
  useEffect(() => {
    void window.api.panel.reportTab(tab);
  }, [tab]);

  return (
    <section data-testid="panel-surface" className={styles.surface}>
      <Panel
        tab={tab}
        onSelectTab={setTab}
        // The panel does not hide itself: it asks main, which answers through
        // the same `router.togglePanel()` the shortcut and the widget's own
        // toggle reach (spec "Window lifecycle").
        onCollapse={() => void window.api.panel.collapse()}
        // Placed by hand: main stops moving the panel, and this brings it back
        // beside the rail.
        moved={moved}
        onReturnToRail={() => void window.api.panel.returnToRail()}
        events={events}
        sessionStartedAt={currentSession?.startedAt ?? null}
        checklist={checklist}
        profileName={summary?.name ?? null}
        scripts={scripts}
        sessionId={sessionId}
        profileSlug={currentSession?.profileSlug}
        meetingSlug={null}
        onToggleChecklistItem={(itemId) => {
          if (sessionId) void window.api.checklist.toggle(sessionId, itemId);
        }}
        onAddChecklistItem={(text) => {
          if (sessionId) void window.api.checklist.add(sessionId, text);
        }}
      />
      <FreeSessionsGate />
    </section>
  );
}
