import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useClickThrough } from "@renderer/app/click-through-context";
import { usePlatform } from "@renderer/app/platform-context";
import { useShortcuts } from "@renderer/app/shortcuts-context";
import { formatAccelerator } from "@renderer/features/settings/shortcut-accelerator";
import { useSession } from "@renderer/features/session/session-context";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import { Widget } from "@renderer/features/widget/widget";
import type { HealthAction, TranscriptionHealth } from "@shared/types";
import styles from "./widget-surface.module.css";
import { useCutoffRequests } from "./use-cutoff-requests";
import { useElapsed } from "./use-elapsed";
import { usePanelVisibility } from "./use-panel-visibility";
import { useSessionCapture } from "./use-session-capture";
import { useWindowLayout } from "./use-window-layout";

/**
 * What the widget window renders (spec "Two windows, both protected"): the
 * bar over the call, and nothing else. The panel is its own window now, with
 * its own surface (`features/panel-surface/`).
 *
 * This is the wiring layer and nothing else. It owns capture for the whole
 * app (`useSessionCapture`), the widget state main sizes the window from
 * (`useWindowLayout`), the timer (`useElapsed`) and the engine's pending
 * count; the widget itself renders them and calls back. Keeping them here is
 * what makes the widget a component a test can drive with plain props, and
 * what keeps exactly one owner for each of those four things.
 *
 * `useSessionCapture` is mounted here and by nothing else in the app — that
 * is the rule the second window most easily breaks. The panel's surface reads
 * the thread, the engine and the session through IPC broadcasts and contains
 * no capture code at all, so there is still exactly one window holding the
 * microphone.
 *
 * `useCutoffRequests` follows from that same rule rather than adding a new
 * one: because this window owns capture, it is the only window that can freeze
 * an Ask's cutoff, and the composer that needs one now lives in the other
 * window. It is mounted here for the window's whole life, not only while a
 * session runs, so an Ask made while capture is paused gets its answer at once
 * instead of waiting on main's deadline.
 */
/**
 * What each health action does from the widget. The download and Settings
 * live in the base app, so both show it without ending the session; a
 * refused input opens the matching System Settings pane.
 */
function runHealthAction(action: HealthAction, health: TranscriptionHealth): void {
  switch (action) {
    case "download-model":
    case "open-settings":
      void window.api.app.showBase();
      return;
    case "open-permissions":
      void window.api.permissions.openSystemSettings(
        health.channels.mic === "denied" ? "microphone" : "screen",
      );
      return;
    case "retry-engine":
      return;
  }
}

export function WidgetSurface() {
  const { currentSession } = useSession();
  const capture = useSessionCapture();
  const elapsed = useElapsed(currentSession?.startedAt ?? null, capture.paused);
  const { layout, toggleWidget, reportExpandedHeight } = useWindowLayout();
  const panelVisible = usePanelVisibility();
  const { shortcuts } = useShortcuts();
  const platform = usePlatform();
  const engine = useTranscriptionState();
  const { captureVisible } = useCaptureVisibility();
  const { clickThroughEnabled } = useClickThrough();
  useCutoffRequests();

  /** Queued plus the one being transcribed — every segment Stop would discard (spec §7). */
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);

  return (
    <section data-testid="widget-surface" className={styles.surface}>
      <Widget
        state={layout.widget}
        onToggleState={toggleWidget}
        paused={capture.paused}
        onPause={capture.pause}
        onResume={() => void capture.resume()}
        onStop={() => void capture.stop()}
        elapsed={elapsed}
        processing={processing}
        // Retry needs the engine supervisor's `transcription:retry` IPC, which
        // lands with ADR-0036; until then a crashed engine offers no button
        // rather than one that does nothing.
        health={
          engine.health.action === "retry-engine"
            ? { ...engine.health, action: null }
            : engine.health
        }
        onHealthAction={(action) => runHealthAction(action, engine.health)}
        // The panel is an OS window, so its visibility is main's to report and
        // main's to change: this button, the panel's own collapse and the
        // `togglePanel` shortcut all reach the identical `router.togglePanel()`,
        // and the label follows main's broadcast rather than a belief this
        // window keeps.
        panelVisible={panelVisible}
        onTogglePanel={() => void window.api.panel.collapse()}
        panelShortcut={formatAccelerator(shortcuts.togglePanel, platform)}
        onCapture={() => void window.api.thread.captureScreenshot()}
        // Opens the profile in the main window without ending the session
        // (spec "Shortcuts": the same thing `showBaseApp` does).
        onOpenProfile={() => void window.api.app.showBase()}
        // The two states the other surfaces show as a banner. This window is
        // 52px tall and has no room for one, so the widget wears them on its
        // own edge — read here rather than in `Widget` so that component stays
        // drivable from plain props (`app.tsx`).
        exposure={{ captureVisible, clickThrough: clickThroughEnabled }}
        // The expanded card's height is not a constant: a profile summary
        // line, a paused note and a pending warning each add a row. The card
        // measures itself and main sizes the window to it, so the widget never
        // scrolls with its last row cut off and never carries empty window
        // around the glass.
        onContentHeight={reportExpandedHeight}
      />
    </section>
  );
}
