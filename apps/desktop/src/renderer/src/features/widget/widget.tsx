import type { MessageKey } from "@invisible-assistant/i18n";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { useEffect } from "react";
import {
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  GripVertical,
  PanelRight,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { Meter } from "@renderer/features/capture/meter";
import { DisplayPicker, MicPicker } from "@renderer/features/capture/source-picker";
import { useCapture } from "@renderer/features/capture/use-capture";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import {
  HEALTH_ACTION_KEY,
  HEALTH_REASON_KEY,
  lostSeconds,
} from "@renderer/features/transcription/health-copy";
import type { AudioMode, HealthAction, TranscriptionHealth, WidgetState } from "@shared/types";
import {
  deriveSessionStatusKind,
  SESSION_STATUS_YUI_STATE,
  sessionStatusLabelKey,
  type SessionStatusKind,
} from "./session-status";
import { useAskWidgetStatus } from "./use-ask-widget-status";
import { useContentHeight } from "./use-content-height";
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
  /**
   * Transcription health (ADR-0035), main's one answer to "is this session
   * really being transcribed". Absent where no engine state is wired (the
   * dev preview), and then the widget reads as it always did.
   */
  health?: TranscriptionHealth;
  /** Runs the health action the expanded notice offers (Download, Permissions, Settings, Retry). */
  onHealthAction?(action: HealthAction): void;
  /** Stop was pressed: the last words are being transcribed before the session closes. */
  saving?: boolean;
  /** Whether the panel window is on screen — main's answer, not this window's belief (the panel is a different window now). */
  panelVisible: boolean;
  onTogglePanel(): void;
  /** Display form of the `togglePanel` accelerator, e.g. "Ctrl/⌘ + \". */
  panelShortcut: string;
  onCapture(): void;
  onOpenProfile(): void;
  /**
   * How tall the expanded card's content measures, reported whenever it
   * changes so main can size the window to it. Absent in tests, where there is
   * no layout to measure.
   */
  onContentHeight?: (height: number) => void;
  /**
   * The two window states the other surfaces render as a banner across the
   * bottom: content protection deliberately suspended (ADR-0008) and
   * click-through on.
   *
   * This window is the doc's 52px bar and nothing else, so a strip would
   * either cover the controls or push them out of the window — and it is the
   * surface a demo recording is most likely to be pointed at, so dropping the
   * indicator was not an option either. It shows as a small badge instead
   * (`ExposureBadge`), deliberately not as a coloured shell edge: this is the
   * mode you are in while hunting visual defects, and an edge is the one thing
   * that makes the edges impossible to judge.
   */
  exposure?: { captureVisible: boolean; clickThrough: boolean };
}

type ExposureState = "capture-visible" | "click-through";

/**
 * Which state the widget reports, when both can be true at once.
 * Capture-visible wins: one is about who can see this window, the other about
 * where clicks land, and only the first is a privacy statement.
 */
function exposureState(exposure: WidgetProps["exposure"]): ExposureState | undefined {
  if (exposure?.captureVisible) return "capture-visible";
  if (exposure?.clickThrough) return "click-through";
  return undefined;
}

const EXPOSURE_LABEL_KEY: Record<ExposureState, MessageKey> = {
  "capture-visible": "widget.badgeVisible",
  "click-through": "widget.badgeClickThrough",
};

/**
 * A badge, not a coloured edge. The edge was the first answer and it was the
 * wrong one: capture-visible is the mode you are in *while looking for visual
 * defects*, and a red rectangle around the whole shell is precisely what makes
 * the shell impossible to judge. This says the same thing and leaves the
 * design alone.
 */
function ExposureBadge({ state }: { state: ExposureState | undefined }) {
  const t = useTranslations();
  if (!state) return null;
  return (
    <span className={styles.exposureBadge} data-exposure={state} data-testid="widget-exposure">
      {t(EXPOSURE_LABEL_KEY[state])}
    </span>
  );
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
  return (
    <div className={styles.dragHandle} data-testid="widget-drag-handle" aria-hidden="true">
      <GripVertical className={styles.dragIcon} />
    </div>
  );
}

/**
 * Yui, her status dot and the short label beside it — one control (spec
 * "Yui becomes the session's status indicator"), replacing the bare
 * `stopCount` that used to be the only account of "what is happening right
 * now" on the bar.
 *
 * A click always means "show me what that is": it opens the panel when it
 * is not already showing, and does nothing when it is — Yui is never the
 * control that hides the panel, only the one that offers to open it.
 *
 * `aria-label`/`title` carry the fuller context the bare number used to
 * give (e.g. how many segments are transcribing); the visible label stays
 * short, in a `role="status"`/`aria-live="polite"` span so a screen reader
 * hears every change without anyone having to refocus it.
 */
function SessionStatus({
  kind,
  label,
  ariaLabel,
  panelVisible,
  onOpenPanel,
}: {
  kind: SessionStatusKind;
  label: string;
  ariaLabel: string;
  panelVisible: boolean;
  onOpenPanel(): void;
}) {
  return (
    <button
      type="button"
      className={[styles.noDrag, styles.statusButton].join(" ")}
      // `data-status` is this control's own state, queried directly by tests
      // rather than through a CSS module class name — the dot's colour is
      // the stylesheet's business, but "which status is showing" is not.
      data-testid="widget-status"
      data-status={kind}
      aria-label={ariaLabel}
      title={ariaLabel}
      onClick={() => {
        if (!panelVisible) onOpenPanel();
      }}
    >
      <YuiFace
        size={20}
        state={SESSION_STATUS_YUI_STATE[kind]}
        className={[styles.mascot, kind === "paused" && styles.mascotDimmed]
          .filter(Boolean)
          .join(" ")}
      />
      <span className={styles.statusDot} data-status={kind} aria-hidden="true" />
      <span className={styles.statusLabel} role="status" aria-live="polite">
        {label}
      </span>
    </button>
  );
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
  large = false,
}: {
  elapsed: string;
  paused: boolean;
  channelMode?: string;
  /** The expanded card gives the reading its own line, at 22px (doc §7.2). */
  large?: boolean;
}) {
  const t = useTranslations();
  return (
    <div className={styles.timer} data-testid="widget-timer" data-paused={paused || undefined}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={[styles.elapsed, large && styles.elapsedLarge].filter(Boolean).join(" ")}>
        {elapsed}
      </span>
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
      // Pause is loud (doc §7.3): while paused, the button that resumes takes
      // the brand fill, so the state cannot be mistaken for a glitch — and a
      // glitch cannot be mistaken for a pause.
      variant={paused ? "primary" : "ghost"}
      iconOnly={iconOnly}
      className={styles.noDrag}
      aria-label={label}
      onClick={paused ? onResume : onPause}
    >
      {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
      {!iconOnly && label}
    </Button>
  );
}

/**
 * Stop closes the session, so it carries the pending-work count in its own
 * accessible name — the warning Plan 1 put on the base app's Close button,
 * moved onto the control that now does the closing (spec "Pause and Stop").
 *
 * It used to also show the count inline, on the button itself, while
 * collapsed. That context now lives on Yui's status label instead (spec
 * "Yui becomes the session's status indicator": "a bare number without
 * context is useless"), so Stop stays a plain icon button in both states —
 * its name still says exactly what pressing it would discard.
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
      <Square size={13} fill="currentColor" aria-hidden="true" />
      {!iconOnly && label}
    </Button>
  );
}

/**
 * The one action the widget can genuinely complete on its own — it takes the
 * shot and opens the panel on Answers with it attached — so it is the one
 * control here that carries a fill (doc §7.4). Pink, not the brand violet:
 * Capture is the one control that does something to your screen, and pink is
 * the Chicha accent that means exactly that. An `Ask` button beside it could
 * not ask anything: there is no question until something is typed.
 */
function CaptureControl({
  onCapture,
  fullWidth,
}: {
  onCapture(): void;
  /** The expanded card gives it the whole row; the collapsed bar sizes it to its label. */
  fullWidth: boolean;
}) {
  const t = useTranslations();
  const label = t("widget.capture");
  return (
    <Button
      variant="screen"
      className={[styles.noDrag, fullWidth && styles.captureButton].filter(Boolean).join(" ")}
      aria-label={label}
      onClick={onCapture}
    >
      <Camera size={15} aria-hidden="true" />
      {label}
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
      variant={iconOnly ? "ghost" : "secondary"}
      iconOnly={iconOnly}
      className={[styles.noDrag, !iconOnly && styles.panelButton].filter(Boolean).join(" ")}
      // No `aria-pressed`: the label already changes with the state, and a
      // toggle button that both renames itself and reports "pressed" says the
      // same thing twice, in opposite directions.
      aria-label={label}
      onClick={onTogglePanel}
    >
      {iconOnly ? (
        <PanelRight size={15} aria-hidden="true" />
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
      {collapsed ? (
        <ChevronDown size={15} aria-hidden="true" />
      ) : (
        <ChevronUp size={15} aria-hidden="true" />
      )}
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
/** The microphone the session captures, switchable while it runs. */
function MicRow() {
  const t = useTranslations();
  const { isRunning, captureState } = useCapture();
  if (!isRunning || captureState.mic === "available") return null;
  return (
    <div className={styles.row} data-testid="widget-mic">
      <div className={styles.rowLabel}>{t("widget.sourceMic")}</div>
      <div className={styles.rowValue}>
        <MicPicker />
      </div>
    </div>
  );
}

const HEALTH_NOTICE_STATES = new Set(["down", "degraded", "recovering"]);

/**
 * Expanded only: what transcription health is reporting, in plain words, and
 * the one action that fixes it. "Listening" over a dead engine is the failure
 * this exists for — the collapsed label says that something is wrong, this
 * says what and what to do.
 */
function HealthNotice({
  health,
  onAction,
}: {
  health: TranscriptionHealth;
  onAction?: (action: HealthAction) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  if (!HEALTH_NOTICE_STATES.has(health.state)) return null;
  const sentences: string[] = [];
  if (health.reason) sentences.push(capitalise(t(HEALTH_REASON_KEY[health.reason])));
  if (health.lost.ms > 0) {
    sentences.push(t("widget.healthLost", { seconds: lostSeconds(health.lost.ms) }));
  }
  if (health.state === "down" && health.lastSpeechAt !== null) {
    sentences.push(
      t("widget.healthTranscriptStopped", { time: formatClockTime(locale, health.lastSpeechAt) }),
    );
  }
  return (
    <div
      className={styles.health}
      role="status"
      data-testid="widget-health"
      data-health={health.state}
    >
      <p className={styles.healthText}>{sentences.join(". ")}</p>
      {health.action && onAction && (
        <Button variant="ghost" className={styles.noDrag} onClick={() => onAction(health.action!)}>
          {t(HEALTH_ACTION_KEY[health.action])}
        </Button>
      )}
    </div>
  );
}

function capitalise(text: string): string {
  return text.length > 0 ? text[0]!.toUpperCase() + text.slice(1) : text;
}

export function Widget(props: WidgetProps) {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { captureState, micLevel, systemLevel } = useCapture();
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  const displayLabel = useDisplayLabel(currentSession?.settings.captureDisplayId ?? null);

  const collapsed = props.state === "collapsed";
  const measureCard = useContentHeight(!collapsed, props.onContentHeight ?? (() => {}));
  const channelMode = currentSession
    ? t(CHANNEL_MODE_KEY[currentSession.settings.audioMode])
    : undefined;

  // Yui's status (spec "Yui becomes the session's status indicator"): read
  // off the same `ask:chunk` broadcast every window already gets, folded
  // together with the transcription count and the pause flag this component
  // already has as props. `ready` is sticky until the panel is actually
  // shown — the effect below is the one place that clears it, the instant
  // `panelVisible` says the person can see the answer.
  const { status: askStatus, clearReady } = useAskWidgetStatus(currentSession?.sessionId ?? null);
  useEffect(() => {
    if (props.panelVisible) clearReady();
  }, [props.panelVisible, clearReady]);
  const statusKind = deriveSessionStatusKind({
    askStatus,
    processing: props.processing,
    paused: props.paused,
    health: props.health?.state,
    saving: props.saving,
  });
  const statusLabel = t(sessionStatusLabelKey(statusKind, props.health));
  // Only "transcribing" carries the extra context the bare count used to —
  // the other states are already fully said by their short label.
  const statusAriaLabel =
    statusKind === "transcribing"
      ? t("widget.statusTranscribingHint", { count: props.processing })
      : statusLabel;

  /* The one thing the person loses by pressing Stop, next to the button that
     does it — in both states, because Stop is in both states (spec §7). */
  /**
   * Expanded only. The collapsed bar is 52px of window and nothing else, and
   * a second line of prose there does not shrink the bar — it grows past the
   * window and gets clipped, which is worse than not showing it: a half-cut
   * sentence under a control reads as a rendering fault, not as a warning.
   * Collapsed carries the same fact as a count on Stop itself, and Stop's
   * accessible name says it in full on both states.
   */
  const warning = props.processing > 0 && (
    <p className={styles.warning} role="status">
      {t("widget.stopWarning")}
    </p>
  );

  if (collapsed) {
    return (
      <div
        className={styles.bar}
        data-testid="widget"
        data-state="collapsed"
        data-exposure={exposureState(props.exposure)}
      >
        <div className={styles.barRow}>
          <DragHandle />
          <SessionStatus
            kind={statusKind}
            label={statusLabel}
            ariaLabel={statusAriaLabel}
            panelVisible={props.panelVisible}
            onOpenPanel={props.onTogglePanel}
          />
          <ExposureBadge state={exposureState(props.exposure)} />
          <PauseControl
            paused={props.paused}
            onPause={props.onPause}
            onResume={props.onResume}
            iconOnly
          />
          <StopControl processing={props.processing} onStop={props.onStop} iconOnly />
          <Timer elapsed={props.elapsed} paused={props.paused} />
          {/* Labelled even collapsed (doc §7.1): it is the one action on this
              bar that completes something, and a bare camera glyph beside six
              other glyphs is exactly where a person hesitates. */}
          <CaptureControl onCapture={props.onCapture} fullWidth={false} />
          <PanelToggle
            panelVisible={props.panelVisible}
            onTogglePanel={props.onTogglePanel}
            shortcut={props.panelShortcut}
            iconOnly
          />
          <span className={styles.divider} aria-hidden="true" />
          <StateToggle collapsed onToggleState={props.onToggleState} />
        </div>
      </div>
    );
  }

  return (
    <div ref={measureCard} className={styles.card} data-testid="widget" data-state="expanded">
      <div className={styles.barRow}>
        <DragHandle />
        <SessionStatus
          kind={statusKind}
          label={statusLabel}
          ariaLabel={statusAriaLabel}
          panelVisible={props.panelVisible}
          onOpenPanel={props.onTogglePanel}
        />
        <ExposureBadge state={exposureState(props.exposure)} />
        <PauseControl
          paused={props.paused}
          onPause={props.onPause}
          onResume={props.onResume}
          iconOnly={false}
        />
        {/* Icon-only, as the doc's own header list has it: "grip · Pause
            (labelled) · End · collapse chevron". Two labelled buttons plus the
            exposure badge do not fit 272px, and a header that overflows
            sideways is what gave this card a scrollbar in both directions. */}
        <StopControl processing={props.processing} onStop={props.onStop} iconOnly />
        <StateToggle collapsed={false} onToggleState={props.onToggleState} />
      </div>
      {warning}
      {props.health && <HealthNotice health={props.health} onAction={props.onHealthAction} />}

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
          <ChevronRight size={15} aria-hidden="true" />
        </Button>
      </section>

      <div className={styles.session}>
        <Timer elapsed={props.elapsed} paused={props.paused} channelMode={channelMode} large />
      </div>

      {/* Says it in words, not only in a greyed dot: stopping capture mid-call
          must be impossible to mistake for a glitch (doc §7.3). */}
      {props.paused && (
        <p className={styles.pausedNote} role="status">
          {t("widget.pausedNote", { time: props.elapsed })}
        </p>
      )}

      <div className={styles.meters}>
        <Meter label={t("widget.me")} state={captureState.mic} level={micLevel} />
        <Meter label={t("widget.call")} state={captureState.system} level={systemLevel} />
      </div>

      {/* The session toolbar's source picker (owner decision 2026-10-13):
          both inputs switch mid-session; each renders as plain text whenever
          capture is not running with that input. */}
      <MicRow />

      <div className={styles.row} data-testid="widget-display">
        <div className={styles.rowLabel}>{t("widget.display")}</div>
        <div className={styles.rowValue}>
          <DisplayPicker fallbackLabel={displayLabel} />
        </div>
      </div>

      <div className={styles.actions}>
        <CaptureControl onCapture={props.onCapture} fullWidth />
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
