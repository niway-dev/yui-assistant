import { useEffect, useRef } from "react";
import { useClickThrough } from "@renderer/app/click-through-context";
import { usePlatform } from "@renderer/app/platform-context";
import { useShortcuts } from "@renderer/app/shortcuts-context";
import { formatAccelerator } from "@renderer/features/settings/shortcut-accelerator";
import { useCallRecordingIndicator } from "@renderer/features/recording/session-recorder";
import { useFirstSaveNote } from "@renderer/features/widget/use-first-save-note";
import { useSession } from "@renderer/features/session/session-context";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import { Widget } from "@renderer/features/widget/widget";
import type { HealthAction, TranscriptionHealth } from "@shared/types";
import styles from "./widget-surface.module.css";
import { useSessionEnded } from "./use-session-ended";
import { useCutoffRequests } from "./use-cutoff-requests";
import { useElapsed } from "./use-elapsed";
import { usePanelTab } from "./use-panel-tab";
import { usePanelVisibility } from "./use-panel-visibility";
import { useRailChecklist } from "./use-rail-checklist";
import { useRailSide } from "./use-rail-side";
import { useSessionCapture } from "./use-session-capture";
import { useWindowLayout } from "./use-window-layout";

/**
 * What the widget window renders (spec "Two windows, both protected"): the
 * rail over the call, and nothing else. The panel is its own window now, with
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
      void window.api.transcription.retry();
      return;
  }
}

export function WidgetSurface() {
  const { currentSession } = useSession();
  const capture = useSessionCapture();
  const audioRecording = useCallRecordingIndicator();
  const { layout, setWidget, toggleWidget, reportContentHeight } = useWindowLayout();
  // Only the expanded rail draws the note, so only there does its 10 s run.
  const firstSaveNote = useFirstSaveNote(audioRecording, layout.widget === "expanded");
  // A resumed call (ADR-0083) times its current part, not the whole call.
  const elapsed = useElapsed(
    currentSession?.partStartedAt ?? currentSession?.startedAt ?? null,
    capture.paused,
  );
  const panelVisible = usePanelVisibility();
  const panelTab = usePanelTab();
  const side = useRailSide();
  const checklist = useRailChecklist(currentSession?.sessionId ?? null);
  const { shortcuts } = useShortcuts();
  const platform = usePlatform();
  const engine = useTranscriptionState();
  const { clickThroughEnabled } = useClickThrough();
  useCutoffRequests();
  const ended = useSessionEnded(currentSession?.sessionId ?? null, elapsed);

  // The ended card needs the expanded rail's width. A rail that was slim comes
  // up expanded for the card and goes back to slim once it is over.
  const slimBeforeEndedRef = useRef(false);
  const showingEnded = ended !== null;
  useEffect(() => {
    if (showingEnded) {
      slimBeforeEndedRef.current = layout.widget === "collapsed";
      if (slimBeforeEndedRef.current) setWidget("expanded");
    } else if (slimBeforeEndedRef.current) {
      slimBeforeEndedRef.current = false;
      setWidget("collapsed");
    }
    // `layout.widget` is read once, at the moment the card appears.
  }, [showingEnded, setWidget]);

  /** Queued plus the one being transcribed — every segment Stop would discard (spec §7). */
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);

  return (
    <section data-testid="widget-surface" className={styles.surface}>
      <Widget
        state={layout.widget}
        onToggleState={toggleWidget}
        side={side}
        paused={capture.paused}
        onPause={capture.pause}
        onResume={() => void capture.resume()}
        onStop={() => void capture.stop()}
        // The mute lives in the capture engine this window owns; the rail only
        // shows it and flips it.
        micMuted={capture.micMuted}
        onToggleMute={capture.toggleMute}
        elapsed={elapsed}
        processing={processing}
        health={engine.health}
        saving={capture.saving}
        audioRecording={audioRecording}
        firstSaveNote={firstSaveNote.visible}
        onDismissFirstSaveNote={firstSaveNote.dismiss}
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
        // Ask runs at once with the call as context, through main: the same
        // path as the `askAboutTheCall` shortcut, plus the panel shown.
        onAsk={() => void window.api.ask.runAboutTheCall()}
        askShortcut={formatAccelerator(shortcuts.askAboutTheCall, platform)}
        // One seam for the count (`use-rail-checklist.ts`).
        checklist={checklist}
        // The row lights up only while the panel is actually showing that tab.
        checklistActive={panelVisible && panelTab === "checklist"}
        onShowChecklist={() => void window.api.panel.showTab("checklist")}
        scriptActive={panelVisible && panelTab === "script"}
        onShowScript={() => void window.api.panel.showTab("script")}
        // Click-through, which the main window shows as a banner. The rail has
        // no strip to spare, so it says it in a chip. Share visibility is read
        // by the rail's own indicator from `useCaptureVisibility` (ADR-0066).
        exposure={{ clickThrough: clickThroughEnabled }}
        ended={ended}
        // The rail's height is not a constant: a profile summary line, a
        // paused note and a pending warning each add a row, and the slim rail
        // has its own height. The rail measures itself in both states and
        // main sizes the window to it, so it never scrolls with its last row
        // cut off and never carries empty window around the glass.
        onContentHeight={reportContentHeight}
      />
    </section>
  );
}
