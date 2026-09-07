import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import { Meter } from "@renderer/features/capture/meter";
import { useCapture } from "@renderer/features/capture/use-capture";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import type { AudioMode, WidgetState } from "@shared/types";
import { useDisplayLabel } from "./use-display-label";
import { useProfileSummary } from "./use-profile-summary";
import styles from "./widget.module.css";

export interface WidgetProps {
  state: WidgetState;
  onToggleState(): void;
  paused: boolean;
  onPause(): void;
  onResume(): void;
  onStop(): void;
  /** Already formatted (`useElapsed`) — the widget never computes time itself. */
  elapsed: string;
  /** Queued plus in-flight segments: what Stop would discard (spec "Pause and Stop"). */
  processing: number;
  /** Whether the panel window is on screen — main's answer, not this window's belief (the panel is a different window now). */
  panelVisible: boolean;
  onTogglePanel(): void;
  /** Display form of the `togglePanel` accelerator, e.g. "Ctrl/⌘ + \". */
  panelShortcut: string;
  onCapture(): void;
  onOpenProfile(): void;
}

/** The session's audio mode, named for the person rather than for the setting. */
const CHANNEL_MODE_KEY: Record<AudioMode, MessageKey> = {
  both: "widget.channelsBoth",
  microphone: "widget.channelsMic",
  system: "widget.channelsSystem",
};

/**
 * The one region the OS window can be dragged by (spec "The session
 * surface"). `-webkit-app-region: drag` appears in exactly one CSS rule,
 * `.dragHandle`; every control carries `.noDrag` so a click on a button is a
 * click, not the start of a window move.
 */
function DragHandle() {
  return <div className={styles.dragHandle} data-testid="widget-drag-handle" aria-hidden="true" />;
}

/**
 * The recording dot, the elapsed time and — expanded only — which channels
 * the session is listening to. `data-paused` is what makes "paused" visible
 * as state rather than only as a word, the same way the meters distinguish
 * "off" from "active but silent".
 */
function Timer({
  elapsed,
  paused,
  channelMode,
}: {
  elapsed: string;
  paused: boolean;
  channelMode?: string;
}) {
  const t = useTranslations();
  return (
    <div className={styles.timer} data-testid="widget-timer" data-paused={paused || undefined}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.elapsed}>{elapsed}</span>
      {paused && <span className={styles.pausedTag}>{t("widget.paused")}</span>}
      {channelMode && <span className={styles.channelMode}>{channelMode}</span>}
    </div>
  );
}

function PauseControl({
  paused,
  onPause,
  onResume,
  iconOnly,
}: {
  paused: boolean;
  onPause(): void;
  onResume(): void;
  iconOnly: boolean;
}) {
  const t = useTranslations();
  const label = paused ? t("widget.resume") : t("widget.pause");
  return (
    <Button
      variant="ghost"
      iconOnly={iconOnly}
      className={styles.noDrag}
      aria-label={label}
      onClick={paused ? onResume : onPause}
    >
      {iconOnly ? <span aria-hidden="true">{paused ? "▶" : "❙❙"}</span> : label}
    </Button>
  );
}

/**
 * Stop closes the session, so it carries the pending-work count in its own
 * name — the warning Plan 1 put on the base app's Close button, moved onto
 * the control that now does the closing (spec "Pause and Stop").
 */
function StopControl({
  processing,
  onStop,
  iconOnly,
}: {
  processing: number;
  onStop(): void;
  iconOnly: boolean;
}) {
  const t = useTranslations();
  const label = processing > 0 ? t("widget.stopPending", { count: processing }) : t("widget.stop");
  return (
    <Button
      variant="danger"
      iconOnly={iconOnly}
      className={styles.noDrag}
      aria-label={label}
      onClick={onStop}
    >
      {iconOnly ? <span aria-hidden="true">■</span> : label}
    </Button>
  );
}

function CaptureControl({ onCapture, iconOnly }: { onCapture(): void; iconOnly: boolean }) {
  const t = useTranslations();
  const label = t("widget.capture");
  return (
    <Button
      variant="secondary"
      iconOnly={iconOnly}
      className={styles.noDrag}
      aria-label={label}
      onClick={onCapture}
    >
      {iconOnly ? <span aria-hidden="true">◳</span> : label}
    </Button>
  );
}

function PanelToggle({
  panelVisible,
  onTogglePanel,
  shortcut,
  iconOnly,
}: {
  panelVisible: boolean;
  onTogglePanel(): void;
  shortcut: string;
  iconOnly: boolean;
}) {
  const t = useTranslations();
  const label = panelVisible ? t("widget.hidePanel") : t("widget.showPanel");
  return (
    <Button
      variant="ghost"
      iconOnly={iconOnly}
      className={styles.noDrag}
      // No `aria-pressed`: the label already changes with the state, and a
      // toggle button that both renames itself and reports "pressed" says the
      // same thing twice, in opposite directions.
      aria-label={label}
      onClick={onTogglePanel}
    >
      {iconOnly ? (
        <span aria-hidden="true">▤</span>
      ) : (
        <>
          <span>{label}</span>
          <kbd className={styles.shortcut}>{shortcut}</kbd>
        </>
      )}
    </Button>
  );
}

function StateToggle({ collapsed, onToggleState }: { collapsed: boolean; onToggleState(): void }) {
  const t = useTranslations();
  const label = collapsed ? t("widget.expand") : t("widget.collapse");
  return (
    <Button
      variant="ghost"
      iconOnly
      className={styles.noDrag}
      aria-label={label}
      aria-expanded={!collapsed}
      onClick={onToggleState}
    >
      <span aria-hidden="true">{collapsed ? "⌄" : "⌃"}</span>
    </Button>
  );
}

/**
 * The bar the person looks at during the call (spec "Widget — collapsed" and
 * "Widget — expanded"). One component with two states, because the two are
 * the same controls at two densities — the collapsed bar is every action as a
 * glyph, the expanded card is the same actions plus what the session is
 * running on: its profile, its channels, its levels, its screen.
 *
 * The window resizes to whichever state is shown; the sizes live in main
 * (`SESSION_WINDOW_SIZES`) and follow the layout this widget's owner reports,
 * so nothing here measures or positions the window itself.
 *
 * There is no Ask button. It promised something the app does not do — there
 * is no answer without a typed question — so its real meaning was "open the
 * panel and let me type", which is what the panel toggle beside it already
 * says honestly. The panel is a separate window now, so a press here could
 * not have put a caret in it anyway. The composer's own Ask, inside the
 * panel, is untouched (spec "The widget's controls").
 *
 * Everything that is *state of the session* comes from hooks, not props —
 * profile, channel mode, display and the two live levels — while everything
 * that is *an action or a layout decision* is a prop, so the session surface
 * stays the one place that wires them to capture and to main.
 */
export function Widget(props: WidgetProps) {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { captureState, micLevel, systemLevel } = useCapture();
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  const displayLabel = useDisplayLabel(currentSession?.settings.captureDisplayId ?? null);

  const collapsed = props.state === "collapsed";
  const channelMode = currentSession
    ? t(CHANNEL_MODE_KEY[currentSession.settings.audioMode])
    : undefined;

  /* The one thing the person loses by pressing Stop, next to the button that
     does it — in both states, because Stop is in both states (spec §7). */
  const warning = props.processing > 0 && (
    <p className={styles.warning} role="status">
      {t("widget.stopWarning")}
    </p>
  );

  if (collapsed) {
    return (
      <div className={styles.bar} data-testid="widget" data-state="collapsed">
        <div className={styles.barRow}>
          <DragHandle />
          <PauseControl
            paused={props.paused}
            onPause={props.onPause}
            onResume={props.onResume}
            iconOnly
          />
          <StopControl processing={props.processing} onStop={props.onStop} iconOnly />
          <Timer elapsed={props.elapsed} paused={props.paused} />
          <CaptureControl onCapture={props.onCapture} iconOnly />
          <PanelToggle
            panelVisible={props.panelVisible}
            onTogglePanel={props.onTogglePanel}
            shortcut={props.panelShortcut}
            iconOnly
          />
          <span className={styles.divider} aria-hidden="true" />
          <StateToggle collapsed onToggleState={props.onToggleState} />
        </div>
        {warning}
      </div>
    );
  }

  return (
    <div className={styles.card} data-testid="widget" data-state="expanded">
      <div className={styles.barRow}>
        <DragHandle />
        <PauseControl
          paused={props.paused}
          onPause={props.onPause}
          onResume={props.onResume}
          iconOnly={false}
        />
        <StopControl processing={props.processing} onStop={props.onStop} iconOnly={false} />
        <StateToggle collapsed={false} onToggleState={props.onToggleState} />
      </div>
      {warning}

      <section className={styles.row} data-testid="widget-profile">
        <div className={styles.rowText}>
          <div className={styles.rowLabel}>{t("widget.profile")}</div>
          {/* The slug until the snapshot lands — what this session was started
              with, never a placeholder name the profile does not have. */}
          <div className={styles.profileName}>
            {summary?.name ?? currentSession?.profileSlug ?? ""}
          </div>
          {summary && (
            <p className={styles.hint}>
              {t("widget.profileSummary", { documents: summary.documents, items: summary.items })}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          iconOnly
          className={styles.noDrag}
          aria-label={t("widget.openProfile")}
          onClick={props.onOpenProfile}
        >
          <span aria-hidden="true">›</span>
        </Button>
      </section>

      <div className={styles.row}>
        <Timer elapsed={props.elapsed} paused={props.paused} channelMode={channelMode} />
      </div>

      <div className={styles.meters}>
        <Meter label={t("widget.me")} state={captureState.mic} level={micLevel} />
        <Meter label={t("widget.call")} state={captureState.system} level={systemLevel} />
      </div>

      <div className={styles.row} data-testid="widget-display">
        <div className={styles.rowLabel}>{t("widget.display")}</div>
        <div className={styles.rowValue}>{displayLabel}</div>
      </div>

      <div className={styles.actions}>
        <CaptureControl onCapture={props.onCapture} iconOnly={false} />
      </div>

      <PanelToggle
        panelVisible={props.panelVisible}
        onTogglePanel={props.onTogglePanel}
        shortcut={props.panelShortcut}
        iconOnly={false}
      />
    </div>
  );
}
