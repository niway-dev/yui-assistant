import { useState } from "react";
import { Panel, type PanelTab } from "@renderer/features/panel/panel";
import { formatAccelerator } from "@renderer/features/settings/shortcut-accelerator";
import { useSession } from "@renderer/features/session/session-context";
import { useThreadEvents } from "@renderer/features/thread/use-thread-events";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import { useProfileSummary } from "@renderer/features/widget/use-profile-summary";
import { Widget } from "@renderer/features/widget/widget";
import styles from "./session-surface.module.css";
import { useElapsed } from "./use-elapsed";
import { useSessionCapture } from "./use-session-capture";
import { useWindowLayout } from "./use-window-layout";

/**
 * The `togglePanel` accelerator, as the widget shows it.
 *
 * A literal, not a lookup: `togglePanel` is not in `SHORTCUT_ACTIONS` yet —
 * the two new actions the spec names (`togglePanel`, `showBaseApp`) are added,
 * with the rest of the shortcut registry work, in Block 5's own task. This is
 * that action's documented default (spec "Shortcuts": `⌘\`), so the widget
 * shows the binding the app will actually register, and this constant is
 * deleted the moment `useShortcuts()` can answer for it.
 */
const PANEL_SHORTCUT = formatAccelerator("CommandOrControl+\\");

/**
 * What the session window renders (spec "The session surface"): the widget
 * over the call, and — from Block 4 — the panel under it.
 *
 * This is the wiring layer and nothing else. It owns capture for this window
 * (`useSessionCapture`), the layout main sizes the window from
 * (`useWindowLayout`), the timer (`useElapsed`) and the engine's pending
 * count; the widget itself renders them and calls back. Keeping them here is
 * what makes the widget a component a test can drive with plain props, and
 * what keeps exactly one owner for each of those four things in the window.
 */
export function SessionSurface() {
  const { currentSession } = useSession();
  const capture = useSessionCapture();
  const elapsed = useElapsed(currentSession?.startedAt ?? null, capture.paused);
  const { layout, toggleWidget, setPanel, togglePanel } = useWindowLayout();
  const engine = useTranscriptionState();
  const events = useThreadEvents(currentSession?.sessionId ?? null);
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  const [tab, setTab] = useState<PanelTab>("thread");
  /* A counter rather than a flag: pressing Ask twice is two requests to type,
     and the second has to land even though nothing else changed. */
  const [focusComposerToken, setFocusComposerToken] = useState(0);

  /** Queued plus the one being transcribed — every segment Stop would discard (spec §7). */
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);

  return (
    <section data-testid="session-surface" className={styles.surface}>
      <Widget
        state={layout.widget}
        onToggleState={toggleWidget}
        paused={capture.paused}
        onPause={capture.pause}
        onResume={() => void capture.resume()}
        onStop={() => void capture.stop()}
        elapsed={elapsed}
        processing={processing}
        panelVisible={layout.panel}
        onTogglePanel={togglePanel}
        panelShortcut={PANEL_SHORTCUT}
        // Ask needs somewhere to type: the panel is where the composer lives,
        // so asking shows the panel first and then puts the caret in it. Both
        // in one commit, so the composer is on screen by the time the panel's
        // focus effect runs.
        onAsk={() => {
          setPanel(true);
          setFocusComposerToken((token) => token + 1);
        }}
        onCapture={() => void window.api.thread.captureScreenshot()}
        // Opens the profile in the main window without ending the session
        // (spec "Shortcuts": the same thing `showBaseApp` does).
        onOpenProfile={() => void window.api.app.showBase()}
      />
      {/* The panel's place in the window, sized by the layout main follows.
          The panel stays mounted while hidden: a half-typed question, the
          selected tab and the thread's own scroll position all survive a
          press of the panel toggle, which is what the toggle is for. */}
      <div data-testid="panel-slot" className={styles.panelSlot} hidden={!layout.panel}>
        <Panel
          tab={tab}
          onSelectTab={setTab}
          onCollapse={() => setPanel(false)}
          events={events}
          sessionStartedAt={currentSession?.startedAt ?? null}
          checklist={summary?.checklist ?? null}
          focusComposerToken={focusComposerToken}
        />
      </div>
    </section>
  );
}
