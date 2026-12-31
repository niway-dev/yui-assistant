import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  GripHorizontal,
  GripVertical,
  ListChecks,
  Mic,
  MicOff,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PhoneOff,
  Play,
  Radio,
  Scan,
  ScrollText,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Meter } from "@renderer/features/capture/meter";
import { useCapture } from "@renderer/features/capture/use-capture";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { useSession } from "@renderer/features/session/session-context";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import {
  ShareVisibilityIndicator,
  ShareVisibleStrip,
} from "@renderer/features/share-visibility/share-visibility-indicator";
import { YuiFace } from "@renderer/ui/yui-face";
import {
  HEALTH_ACTION_KEY,
  HEALTH_REASON_KEY,
  lostSeconds,
} from "@renderer/features/transcription/health-copy";
import {
  audioModeWantsChannel,
  type CaptureChannelState,
  type HealthAction,
  type RailSide,
  sessionKindOf,
  type TranscriptionHealth,
  type WidgetState,
} from "@shared/types";
import {
  deriveSessionStatusKind,
  SESSION_STATUS_YUI_STATE,
  sessionStatusLabelKey,
  type SessionStatusKind,
} from "./session-status";
import { useAskWidgetStatus } from "./use-ask-widget-status";
import { useShownRailState } from "./use-shown-rail-state";
import { useHeldStatusKind } from "./use-held-status-kind";
import { useCaptureFlash } from "./use-capture-flash";
import { useContentHeight } from "./use-content-height";
import { useSessionAnswerModel } from "@renderer/features/models/use-session-answer-model";
import { useScripts } from "@renderer/features/scripts/use-scripts";
import { useProfileSummary } from "./use-profile-summary";
import { RailSelectors } from "./rail-selectors";
import styles from "./widget.module.css";

export interface WidgetProps {
  /** `collapsed` is the design's Slim rail, `expanded` the full one. Explicit (a button), never on hover. */
  state: WidgetState;
  onToggleState(): void;
  /** The display edge the rail is flush to: it rounds only its inner corners and points its icons from it. */
  side: RailSide;
  paused: boolean;
  /** The microphone is muted from the rail: its input stays open but nothing from it is transcribed. */
  micMuted: boolean;
  onToggleMute(): void;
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
  /**
   * This call's audio is being saved (`features/recording/`): a red dot, with
   * "Saving audio" in the expanded rail; dimmed while capture is paused.
   * Absent or `off` when the session does not save audio.
   */
  audioRecording?: "off" | "recording" | "paused";
  /**
   * The one-time note under the controls on the first call that saves audio
   * (`useFirstSaveNote`): "Saving audio. Say so to the people on the call if
   * you need to." with Got it. Expanded rail only; the slim rail keeps the dot.
   */
  firstSaveNote?: boolean;
  onDismissFirstSaveNote?(): void;
  /** Whether the panel window is on screen — main's answer, not this window's belief (the panel is a different window now). */
  panelVisible: boolean;
  onTogglePanel(): void;
  /** Display form of the `togglePanel` accelerator, e.g. "Ctrl/⌘ + \". */
  panelShortcut: string;
  onCapture(): void;
  onOpenProfile(): void;
  /**
   * Ask runs immediately with the call as context — the same path as the
   * `askAboutTheCall` shortcut — and shows the panel.
   */
  onAsk(): void;
  /** Display form of the configured `askAboutTheCall` accelerator. */
  askShortcut: string;
  /**
   * The checklist's progress, or `null` while it is not known. The one seam
   * the count comes through (`use-rail-checklist.ts`): the rail renders
   * `{ done, total }` and does not care which checklist it came from.
   */
  checklist: { done: number; total: number } | null;
  /** The panel is showing and is on its Checklist tab: the row highlights. */
  checklistActive: boolean;
  /** Shows the panel and selects its Checklist tab. */
  onShowChecklist(): void;
  /** The panel is showing and is on its Script tab: the row highlights. */
  scriptActive: boolean;
  /** Shows the panel and selects its Script tab. */
  onShowScript(): void;
  /**
   * How tall the rail's content measures, reported whenever it changes so
   * main can size the window to it, in both states. Absent in tests, where
   * there is no layout to measure.
   */
  onContentHeight?: (height: number) => void;
  /**
   * Click-through, which the main window says in a banner across the bottom.
   * The rail has no strip to spare, so it says it in a chip. Whether a screen
   * share can see the rail is not a prop: the rail reads it from
   * `useCaptureVisibility`, the one copy of what main applied, and shows it in
   * the share indicator (hidden) or the strip (visible), and in its material (ADR-0066).
   */
  exposure?: { clickThrough: boolean };
  /**
   * Set for a few seconds after the session ends: the rail shows its
   * "Session ended" card instead of its controls. `elapsed` is the reading
   * frozen at the end (the live timer has gone back to zero by then).
   */
  ended?: { elapsed: string } | null;
}

/**
 * The one region the OS window can be dragged by (spec "The session
 * surface"). `-webkit-app-region: drag` appears in exactly one CSS rule,
 * `.dragHandle`; every control carries `.noDrag` so a click on a button is a
 * click, not the start of a window move. Dropping the rail anywhere snaps it
 * to the nearest display edge (main, `rail-controller.ts`).
 */
function DragHandle({ horizontal = false }: { horizontal?: boolean }) {
  const Icon = horizontal ? GripHorizontal : GripVertical;
  return (
    <div
      className={[styles.dragHandle, horizontal && styles.dragHandleSlim].filter(Boolean).join(" ")}
      data-testid="widget-drag-handle"
      aria-hidden="true"
    >
      <Icon className={styles.dragIcon} />
    </div>
  );
}

/**
 * Yui, her status dot and the short label beside it — one control (spec
 * "Yui becomes the session's status indicator").
 *
 * A click always means "show me what that is": it opens the panel when it
 * is not already showing, and does nothing when it is — Yui is never the
 * control that hides the panel, only the one that offers to open it.
 *
 * `aria-label`/`title` carry the fuller context (e.g. how many segments are
 * transcribing); the visible label stays short, in a `role="status"`/
 * `aria-live="polite"` span so a screen reader hears every change.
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
      data-testid="widget-status"
      data-status={kind}
      aria-label={ariaLabel}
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

/** Slim: the status as one 28px glyph — the label lives in its name, since the rail is 60px wide. */
const SLIM_GLYPH: Partial<Record<SessionStatusKind, LucideIcon>> = {
  paused: Pause,
  muted: MicOff,
  degraded: TriangleAlert,
  down: TriangleAlert,
  recovering: TriangleAlert,
  failed: TriangleAlert,
  stopped: TriangleAlert,
};

function SlimStatus({
  kind,
  ariaLabel,
  panelVisible,
  onOpenPanel,
}: {
  kind: SessionStatusKind;
  ariaLabel: string;
  panelVisible: boolean;
  onOpenPanel(): void;
}) {
  const Glyph = SLIM_GLYPH[kind] ?? Radio;
  return (
    <button
      type="button"
      className={[styles.noDrag, styles.slimGlyph].join(" ")}
      data-testid="widget-status"
      data-status={kind}
      aria-label={ariaLabel}
      onClick={() => {
        if (!panelVisible) onOpenPanel();
      }}
    >
      <Glyph size={14} aria-hidden="true" />
    </button>
  );
}

/**
 * "Saving audio": the call's audio is being written to this Mac. Pixels
 * only — no tooltip, no cursor (ADR-0073, ADR-0080) — so it reads the same
 * in hidden mode. Slim shows the dot alone; the label stays for assistive tech.
 */
function SavingAudioIndicator({
  state,
  slim = false,
}: {
  state: "recording" | "paused";
  slim?: boolean;
}) {
  const t = useTranslations();
  const label = state === "paused" ? t("widget.savingAudioPaused") : t("widget.savingAudio");
  return (
    <span
      className={[styles.savingAudio, slim && styles.savingAudioSlim].filter(Boolean).join(" ")}
      data-testid="widget-saving-audio"
      data-state={state}
      role="status"
      aria-label={label}
    >
      <span className={styles.savingAudioDot} aria-hidden="true" />
      {!slim && <span aria-hidden="true">{t("widget.savingAudio")}</span>}
    </span>
  );
}

/**
 * The first saved call's one-time note. In-DOM, no tooltip (ADR-0073); Got it
 * is a plain button, so hidden mode keeps the arrow cursor (ADR-0080).
 */
function FirstSaveNote({ onDismiss }: { onDismiss?: () => void }) {
  const t = useTranslations();
  return (
    <div className={styles.firstSaveNote} role="status" data-testid="widget-first-save-note">
      <span className={styles.savingAudioDot} aria-hidden="true" />
      <p className={styles.firstSaveNoteText}>
        {t("widget.firstSaveNote")}{" "}
        <button type="button" className={styles.firstSaveNoteLink} onClick={onDismiss}>
          {t("widget.firstSaveNoteGotIt")}
        </button>
      </p>
    </div>
  );
}

/** The elapsed reading, mono. `data-paused` makes "paused" state and not only a word. */
function Elapsed({
  elapsed,
  paused,
  slim = false,
}: {
  elapsed: string;
  paused: boolean;
  slim?: boolean;
}) {
  return (
    <span
      className={[styles.elapsed, slim && styles.elapsedSlim].filter(Boolean).join(" ")}
      data-testid="widget-timer"
      data-paused={paused || undefined}
    >
      {elapsed}
    </span>
  );
}

/** A rail button: plain element, fully styled here, so nothing about it depends on another stylesheet's order. */
function RailButton({ className, ...props }: Omit<ComponentProps<"button">, "title">) {
  return (
    <button
      type="button"
      className={[styles.noDrag, className].filter(Boolean).join(" ")}
      {...props}
    />
  );
}

/**
 * The mute toggle (Live Session v2 design, `YuiRailScene2`): on the expanded
 * rail it sits at the end of the ME meter row, so what it mutes — my voice,
 * never the call — is said by where it is; the slim rail has the same toggle
 * after the mini meters. Pressed, it goes solid light, not the warn tint: the
 * person chose this, nothing is wrong.
 */
function MuteControl({
  muted,
  disabled,
  slim = false,
  onToggle,
}: {
  muted: boolean;
  disabled: boolean;
  slim?: boolean;
  onToggle(): void;
}) {
  const t = useTranslations();
  const label = muted ? t("widget.unmute") : t("widget.mute");
  const Icon = muted ? MicOff : Mic;
  return (
    <RailButton
      className={[slim ? styles.slimToggle : styles.muteInline, muted && styles.mutedButton]
        .filter(Boolean)
        .join(" ")}
      data-testid="widget-mute"
      aria-label={label}
      aria-pressed={muted}
      disabled={disabled}
      onClick={onToggle}
    >
      <Icon size={slim ? 15 : 13} aria-hidden="true" />
    </RailButton>
  );
}

/**
 * Under the ME meter while muted: says in words what the struck-through label
 * and the flat bars show, and that the call — when the session captures it —
 * is still transcribed. Its action is a second way to unmute.
 */
function MutedNote({ wantsCall, onUnmute }: { wantsCall: boolean; onUnmute(): void }) {
  const t = useTranslations();
  return (
    <div className={styles.mutedCard} role="status" data-testid="widget-muted-note">
      <span className={styles.mutedCardIcon}>
        <MicOff size={13} aria-hidden="true" />
      </span>
      <p className={styles.mutedCardText}>
        <strong className={styles.mutedCardStrong}>{t("widget.mutedNote")}</strong>
        {wantsCall && <> {t("widget.mutedNoteCall")}</>}
      </p>
      <RailButton className={styles.mutedCardAction} onClick={onUnmute}>
        {t("widget.unmuteShort")}
      </RailButton>
    </div>
  );
}

function PauseControl({
  paused,
  onPause,
  onResume,
}: {
  paused: boolean;
  onPause(): void;
  onResume(): void;
}) {
  const t = useTranslations();
  const label = paused ? t("widget.resume") : t("widget.pause");
  return (
    <RailButton
      // Pause is loud (doc §7.3): while paused, the button that resumes takes
      // the brand fill, so the state cannot be mistaken for a glitch.
      className={[styles.squareButton, paused && styles.resumeButton].filter(Boolean).join(" ")}
      aria-label={label}
      onClick={paused ? onResume : onPause}
    >
      {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
    </RailButton>
  );
}

/**
 * End session closes the session, so it carries the pending-work count in its
 * own accessible name (spec "Pause and Stop") — the context the bare number
 * used to give, on the control that does the closing.
 */
function StopControl({
  slim = false,
  processing,
  onStop,
}: {
  slim?: boolean;
  processing: number;
  onStop(): void;
}) {
  const t = useTranslations();
  const label =
    processing > 0 ? t("widget.stopPending", { count: processing }) : t("widget.endSession");
  if (slim) {
    return (
      <RailButton
        className={[styles.slimToggle, styles.endOutline].join(" ")}
        aria-label={label}
        onClick={onStop}
      >
        <PhoneOff size={14} aria-hidden="true" />
      </RailButton>
    );
  }
  return (
    <RailButton
      className={[styles.endSessionButton, styles.endOutline].join(" ")}
      aria-label={label}
      onClick={onStop}
    >
      <PhoneOff size={14} aria-hidden="true" />
      {t("widget.endSession")}
    </RailButton>
  );
}

/**
 * The inline "End this session?" block under the controls. End is the one
 * button on the rail that cannot be undone, so it asks first, in place: no
 * dialog window, the rail simply grows (`useContentHeight`).
 *
 * Focus lands on "Keep going", so a stray Enter cancels instead of ending the
 * call; Esc cancels too. The global end-session shortcut, if any, is
 * deliberate and does not come through here.
 */
function EndConfirm({ onKeepGoing, onEnd }: { onKeepGoing(): void; onEnd(): void }) {
  const t = useTranslations();
  const keepGoingRef = useRef<HTMLButtonElement>(null);
  const keepGoingHandler = useRef(onKeepGoing);
  keepGoingHandler.current = onKeepGoing;

  useEffect(() => {
    keepGoingRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") keepGoingHandler.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      className={styles.endConfirm}
      role="alertdialog"
      aria-labelledby="widget-end-title"
      aria-describedby="widget-end-text"
      data-testid="widget-end-confirm"
    >
      <div className={styles.endConfirmTitle} id="widget-end-title">
        {t("widget.endConfirmTitle")}
      </div>
      <div className={styles.endConfirmText} id="widget-end-text">
        {t("widget.endConfirmText")}
      </div>
      <div className={styles.endConfirmActions}>
        <RailButton
          ref={keepGoingRef}
          className={[styles.endConfirmButton, styles.endKeepGoing].join(" ")}
          onClick={onKeepGoing}
        >
          {t("widget.endKeepGoing")}
        </RailButton>
        <RailButton
          className={[styles.endConfirmButton, styles.endConfirmAction].join(" ")}
          onClick={onEnd}
        >
          {t("widget.endConfirmAction")}
        </RailButton>
      </div>
    </div>
  );
}

/** What the rail says for a few seconds once the session is over. */
function EndedCard({ elapsed }: { elapsed: string }) {
  const t = useTranslations();
  return (
    <div className={styles.endedCard} role="status" data-testid="widget-ended">
      <div className={styles.endedHead}>
        <YuiFace size={20} state="idle" className={styles.mascot} />
        <span className={styles.endedTitle}>{t("widget.endedTitle")}</span>
        <span className={styles.spacer} />
        <span className={styles.endedElapsed} data-testid="widget-ended-elapsed">
          {elapsed}
        </span>
      </div>
      <div className={styles.endedText}>{t("widget.endedText")}</div>
    </div>
  );
}

/** Where clicks land: on Yui, or through her. Orthogonal to protection, and can be on at the same time. */
function ClickThroughChip({ on }: { on: boolean }) {
  const t = useTranslations();
  return (
    <span
      className={styles.chip}
      data-testid="widget-click-through"
      data-click-through={on ? "on" : "off"}
      role="note"
      aria-description={on ? t("widget.chipClickThroughTitle") : t("widget.chipClicksTitle")}
    >
      <MousePointer2 size={12} aria-hidden="true" />
      {on ? t("widget.chipClickThrough") : t("widget.chipClicks")}
    </span>
  );
}

type NoticeTone = "quiet" | "warn";

/** A row in the notice stack: an icon, a title and text, and optionally the one action that fixes it. */
function Notice({
  tone,
  icon: Icon,
  title,
  text,
  extra,
  action,
  testId,
  dataHealth,
}: {
  tone: NoticeTone;
  icon: LucideIcon;
  title?: string;
  text?: string;
  extra?: ReactNode;
  action?: { label: string; onClick(): void };
  testId?: string;
  dataHealth?: string;
}) {
  return (
    <div
      className={styles.notice}
      data-tone={tone}
      role="status"
      data-testid={testId}
      data-health={dataHealth}
    >
      <div className={styles.noticeRow}>
        <span className={styles.noticeIcon}>
          <Icon size={14} aria-hidden="true" />
        </span>
        <div className={styles.noticeBody}>
          {title && <div className={styles.noticeTitle}>{title}</div>}
          {text && <div className={styles.noticeText}>{text}</div>}
          {extra}
        </div>
      </div>
      {action && (
        <RailButton className={styles.noticeAction} onClick={action.onClick}>
          {action.label}
        </RailButton>
      )}
    </div>
  );
}

const HEALTH_NOTICE_STATES = new Set(["down", "degraded", "recovering"]);

/**
 * What transcription health is reporting, in plain words, and the one action
 * that fixes it. "Listening" over a dead engine is the failure this exists for
 * — the status label says that something is wrong, this says what and what to
 * do.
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
  const action = health.action;
  return (
    <Notice
      tone="warn"
      icon={TriangleAlert}
      text={sentences.join(". ")}
      testId="widget-health"
      dataHealth={health.state}
      action={
        action && onAction
          ? { label: t(HEALTH_ACTION_KEY[action]), onClick: () => onAction(action) }
          : undefined
      }
    />
  );
}

function capitalise(text: string): string {
  return text.length > 0 ? text[0]!.toUpperCase() + text.slice(1) : text;
}

/** The slim rail's two mini meters: three bars each, scaled by the live level. */
const MINI_SHAPE = [0.6, 1, 0.75] as const;

function MiniMeter({
  label,
  tone,
  state,
  level,
  muted = false,
}: {
  label: string;
  tone: "me" | "call";
  state: CaptureChannelState;
  level: number;
  muted?: boolean;
}) {
  const active = state === "active" && !muted;
  const percent = active ? Math.round(Math.min(1, Math.max(0, level)) * 100) : 0;
  return (
    <div
      className={styles.miniMeter}
      data-tone={tone}
      data-state={state}
      data-muted={muted ? "true" : undefined}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      {MINI_SHAPE.map((shape, index) => (
        <span
          key={index}
          className={styles.miniBar}
          style={{
            height: `${active ? Math.max(2, Math.round((percent / 100) * shape * 20)) : 2}px`,
          }}
        />
      ))}
    </div>
  );
}

/** The checklist's count as the rail words it: "3/12", "Empty", or nothing while unknown. */
function checklistCount(
  checklist: { done: number; total: number } | null,
  emptyLabel: string,
): string | null {
  if (!checklist) return null;
  return checklist.total > 0 ? `${checklist.done}/${checklist.total}` : emptyLabel;
}

function ProgressBar({ checklist }: { checklist: { done: number; total: number } | null }) {
  if (!checklist || checklist.total === 0) return null;
  const complete = checklist.done >= checklist.total;
  return (
    <span className={styles.progressTrack} aria-hidden="true">
      <span
        className={styles.progressFill}
        data-complete={complete || undefined}
        style={{ width: `${Math.round((checklist.done / checklist.total) * 100)}%` }}
      />
    </span>
  );
}

/** Left-edge rails open the panel to their right and vice versa, so the icon points where the panel is. */
function panelIcon(side: RailSide, panelVisible: boolean): LucideIcon {
  if (side === "right") return panelVisible ? PanelLeftClose : PanelLeftOpen;
  return panelVisible ? PanelRightClose : PanelRightOpen;
}

/**
 * The rail the person looks at during the call: flush to a display edge, in
 * two explicit states — Slim (60px, icons) and expanded (280px, everything).
 * Slim ↔ expanded is a button and never hover: a rail that grows under the
 * cursor is a rail that covers the call.
 *
 * The window is exactly this: main sizes it to the width of the state and the
 * height this measures (`useContentHeight`), seats it on the edge and docks
 * the panel beside it (`windows/rail-controller.ts`). Nothing here measures
 * or positions the window.
 *
 * Everything that is *state of the session* comes from hooks, not props —
 * profile, display and the two live levels — while everything that is *an
 * action or a layout decision* is a prop, so the session surface stays the one
 * place that wires them to capture and to main.
 */
export function Widget(props: WidgetProps) {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { captureState, micLevel, systemLevel } = useCapture();
  // The mute only means something while the session captures the microphone;
  // whether the note can promise "the call is still transcribed" depends on
  // the session capturing the call at all.
  const wantsMic = currentSession
    ? audioModeWantsChannel(currentSession.settings.audioMode, "mic")
    : true;
  const wantsCall = currentSession
    ? audioModeWantsChannel(currentSession.settings.audioMode, "system")
    : true;
  // A solo session has no "Them": no CALL meter, one voice (ADR-0088).
  const solo = currentSession ? sessionKindOf(currentSession.settings) === "solo" : false;
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);
  // The Script row counts scripts, which belong to no profile (ADR-0090).
  const { scripts } = useScripts();
  // The model this session's Asks request first. Each answer in the panel
  // names the model that actually answered (ADR-0034 fallback).
  const answerModel = useSessionAnswerModel();

  // End asks first: the button only opens the block, the block's own button
  // runs the end flow. Closed again whenever the session is over.
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  // End from the slim rail expands it to ask at the foot (the 60px rail has no
  // room for the block); Keep going then puts the rail back to slim.
  const expandedForEnd = useRef(false);
  const ended = props.ended ?? null;
  useEffect(() => {
    if (ended) setConfirmingEnd(false);
  }, [ended]);
  const flash = useCaptureFlash();

  const shownState = useShownRailState(props.state);
  const slim = shownState === "collapsed";
  const audioRecording = props.audioRecording ?? "off";
  const { captureVisible } = useCaptureVisibility();
  const measure = useContentHeight(true, props.onContentHeight ?? (() => {}), shownState);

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
  const liveStatusKind = deriveSessionStatusKind({
    askStatus,
    processing: props.processing,
    paused: props.paused,
    health: props.health?.state,
    saving: props.saving,
    muted: props.micMuted && captureState.system !== "active",
  });
  // A phrase is transcribed in half a second; held, Yui visibly works on it.
  const statusKind = useHeldStatusKind(liveStatusKind);
  const statusLabel = t(sessionStatusLabelKey(statusKind, props.health));
  // Only "transcribing" carries the extra context the bare count used to —
  // the other states are already fully said by their short label.
  const statusAriaLabel =
    statusKind === "transcribing"
      ? t("widget.statusTranscribingHint", { count: props.processing })
      : statusLabel;

  const PanelIcon = panelIcon(props.side, props.panelVisible);
  const panelLabel = props.panelVisible ? t("widget.hidePanel") : t("widget.showPanel");
  const panelTip = `${panelLabel} ${props.panelShortcut}`;
  const askLabel = t("widget.askAboutTheCall");
  const count = checklistCount(props.checklist, t("widget.checklistEmpty"));

  const rootProps = {
    ref: measure,
    className: styles.rail,
    "data-testid": "widget",
    "data-state": shownState,
    "data-side": props.side,
    "data-protection": captureVisible ? "visible" : "hidden",
    // Alternating a/b restarts the CSS animation when a second capture lands
    // while the first is still fading, without remounting the rail.
    "data-flash": flash.flashing ? (flash.count % 2 === 0 ? "b" : "a") : undefined,
    "aria-label": t("widget.rail"),
  } as const;

  if (ended) {
    return (
      <div {...rootProps}>
        <EndedCard elapsed={ended.elapsed} />
      </div>
    );
  }

  if (slim) {
    const SlimIcon = props.side === "right" ? ChevronsLeft : ChevronsRight;
    return (
      <div {...rootProps}>
        <div className={styles.slimStack}>
          <ShareVisibilityIndicator variant="slim" />
          <DragHandle horizontal />
          <SlimStatus
            kind={statusKind}
            ariaLabel={statusAriaLabel}
            panelVisible={props.panelVisible}
            onOpenPanel={props.onTogglePanel}
          />
          <Elapsed elapsed={props.elapsed} paused={props.paused} slim />
          {audioRecording !== "off" && <SavingAudioIndicator state={audioRecording} slim />}
          <div className={styles.miniMeters}>
            <MiniMeter
              label={t("widget.me")}
              tone="me"
              state={captureState.mic}
              level={micLevel}
              muted={props.micMuted}
            />
            {!solo && (
              <MiniMeter
                label={t("widget.call")}
                tone="call"
                state={captureState.system}
                level={systemLevel}
              />
            )}
          </div>
          <MuteControl
            slim
            muted={props.micMuted}
            disabled={!wantsMic}
            onToggle={props.onToggleMute}
          />
          <span className={styles.slimDivider} aria-hidden="true" />
          <RailButton
            className={styles.slimChecklist}
            data-active={props.checklistActive || undefined}
            aria-label={t("widget.checklistOpen")}
            onClick={props.onShowChecklist}
          >
            <ListChecks size={14} aria-hidden="true" />
            <span className={styles.slimCount}>{props.checklist?.total ? count : "—"}</span>
          </RailButton>
          <RailButton
            className={styles.slimChecklist}
            data-active={props.scriptActive || undefined}
            aria-label={t("widget.scriptOpen")}
            onClick={props.onShowScript}
          >
            <ScrollText size={14} aria-hidden="true" />
            <span className={styles.slimCount}>
              {scripts?.length ? String(scripts.length) : "—"}
            </span>
          </RailButton>
          <RailButton
            className={styles.slimAsk}
            aria-label={`${askLabel} ${props.askShortcut}`}
            onClick={props.onAsk}
          >
            <Sparkles size={16} aria-hidden="true" />
          </RailButton>
          <RailButton
            className={styles.slimToggle}
            data-active={props.panelVisible || undefined}
            aria-label={panelTip}
            onClick={props.onTogglePanel}
          >
            <PanelIcon size={15} aria-hidden="true" />
          </RailButton>
          <RailButton
            className={styles.slimToggle}
            aria-label={t("widget.expand")}
            aria-expanded={false}
            onClick={props.onToggleState}
          >
            <SlimIcon size={15} aria-hidden="true" />
          </RailButton>
          <StopControl
            slim
            processing={props.processing}
            onStop={() => {
              expandedForEnd.current = true;
              setConfirmingEnd(true);
              props.onToggleState();
            }}
          />
        </div>
      </div>
    );
  }

  const SlimToggleIcon = props.side === "right" ? ChevronsRight : ChevronsLeft;
  return (
    <div {...rootProps}>
      {/* The Live Session v2 "visible" strip: only while visible (ADR-0066). */}
      <ShareVisibleStrip surface="rail" />
      <div className={styles.header}>
        <DragHandle />
        <SessionStatus
          kind={statusKind}
          label={statusLabel}
          ariaLabel={statusAriaLabel}
          panelVisible={props.panelVisible}
          onOpenPanel={props.onTogglePanel}
        />
        <Elapsed elapsed={props.elapsed} paused={props.paused} />
      </div>

      <div className={styles.controls}>
        {/* The chips share one wrapping block, so three of them (Hidden,
            click-through, Saving audio) break onto a second line instead of
            pushing Pause past the rail's edge. Pause stays at the right of
            the first line whatever the chips do. */}
        <div className={styles.chips} data-testid="widget-chips">
          {/* Hidden: the chip says so. Visible: the strip above says it instead. */}
          {!captureVisible && <ShareVisibilityIndicator variant="pill" />}
          <ClickThroughChip on={props.exposure?.clickThrough === true} />
          {audioRecording !== "off" && <SavingAudioIndicator state={audioRecording} />}
        </div>
        <PauseControl paused={props.paused} onPause={props.onPause} onResume={props.onResume} />
      </div>
      {audioRecording !== "off" && props.firstSaveNote && (
        <FirstSaveNote onDismiss={props.onDismissFirstSaveNote} />
      )}

      {props.health && <HealthNotice health={props.health} onAction={props.onHealthAction} />}
      {/* Says it in words, not only in a greyed dot: stopping capture mid-call
          must be impossible to mistake for a glitch (doc §7.3). */}
      {props.paused && (
        <Notice
          tone="warn"
          icon={Pause}
          text={t("widget.pausedNote", { time: props.elapsed })}
          testId="widget-paused-note"
        />
      )}

      <section className={styles.profile} data-testid="widget-profile">
        <div className={styles.profileText}>
          {/* The slug until the snapshot lands — what this session was started
              with, never a placeholder name the profile does not have. */}
          <div className={styles.profileName}>
            {summary?.name ?? currentSession?.profileSlug ?? ""}
          </div>
          {summary && (
            <p className={styles.profileSummary}>
              {t("widget.profileSummary", { documents: summary.documents, items: summary.items })}
            </p>
          )}
          {answerModel && (
            <p className={styles.answerModel} data-testid="widget-answer-model">
              {t(
                answerModel.where === "local"
                  ? "widget.answerModelLocal"
                  : "widget.answerModelCloud",
                { model: answerModel.modelId },
              )}
            </p>
          )}
        </div>
        <RailButton
          className={styles.smallSquare}
          aria-label={t("widget.openProfile")}
          onClick={props.onOpenProfile}
        >
          <ArrowUpRight size={14} aria-hidden="true" />
        </RailButton>
      </section>

      <section className={styles.audio} data-testid="widget-audio">
        <div className={styles.sectionHead}>
          <span className={styles.sectionLabel}>{t("widget.audio")}</span>
          <span className={styles.sectionMono}>
            {t(solo ? "widget.audioChannelsSolo" : "widget.audioChannels")}
          </span>
        </div>
        <div className={styles.meterRow}>
          <Meter
            variant="bars"
            tone="me"
            label={t("widget.me")}
            state={captureState.mic}
            level={micLevel}
            muted={props.micMuted}
          />
          <MuteControl muted={props.micMuted} disabled={!wantsMic} onToggle={props.onToggleMute} />
        </div>
        {props.micMuted && <MutedNote wantsCall={wantsCall} onUnmute={props.onToggleMute} />}
        {!solo && (
          <Meter
            variant="bars"
            tone="call"
            label={t("widget.call")}
            state={captureState.system}
            level={systemLevel}
          />
        )}
      </section>

      {/* The session toolbar's source pickers (owner decision 2026-10-13): both
          inputs switch mid-session, from menus that open beside the rail. */}
      <RailSelectors />

      <div className={styles.checklistWrap}>
        <RailButton
          className={styles.checklistRow}
          data-active={props.checklistActive || undefined}
          data-testid="widget-checklist"
          aria-label={t("widget.checklistOpen")}
          onClick={props.onShowChecklist}
        >
          <ListChecks size={15} aria-hidden="true" />
          <span className={styles.checklistLabel}>{t("widget.checklist")}</span>
          {count && <span className={styles.checklistCount}>{count}</span>}
          <span className={styles.spacer} />
          <ProgressBar checklist={props.checklist} />
          <ChevronRight size={14} className={styles.selectChevron} aria-hidden="true" />
        </RailButton>
      </div>

      <div className={styles.checklistWrap}>
        <RailButton
          className={styles.checklistRow}
          data-active={props.scriptActive || undefined}
          data-testid="widget-script"
          aria-label={t("widget.scriptOpen")}
          onClick={props.onShowScript}
        >
          <ScrollText size={15} aria-hidden="true" />
          <span className={styles.checklistLabel}>{t("widget.script")}</span>
          {scripts && (
            <span className={styles.checklistCount}>
              {scripts.length > 0 ? String(scripts.length) : t("widget.scriptEmpty")}
            </span>
          )}
          <span className={styles.spacer} />
          <ChevronRight size={14} className={styles.selectChevron} aria-hidden="true" />
        </RailButton>
      </div>

      <div className={styles.footer}>
        <RailButton
          className={styles.askButton}
          aria-label={`${askLabel} ${props.askShortcut}`}
          onClick={props.onAsk}
        >
          <Sparkles size={15} aria-hidden="true" />
          {t("widget.ask")}
          <span className={styles.askShortcut}>{props.askShortcut}</span>
        </RailButton>
        <div className={styles.bottomRow}>
          <RailButton
            className={styles.captureButton}
            aria-label={t("widget.capture")}
            onClick={props.onCapture}
          >
            <Scan size={14} className={styles.captureIcon} aria-hidden="true" />
            {t("widget.capture")}
          </RailButton>
          <RailButton
            className={styles.bottomSquare}
            data-active={props.panelVisible || undefined}
            aria-label={panelTip}
            onClick={props.onTogglePanel}
          >
            <PanelIcon size={15} aria-hidden="true" />
          </RailButton>
          <RailButton
            className={styles.bottomSquare}
            aria-label={t("widget.collapse")}
            aria-expanded
            onClick={props.onToggleState}
          >
            <SlimToggleIcon size={15} aria-hidden="true" />
          </RailButton>
        </div>
        {/* End lives at the foot, outlined rather than filled so Ask stays the
            one violet action; it asks in place, where the button was. */}
        {confirmingEnd ? (
          <EndConfirm
            onKeepGoing={() => {
              setConfirmingEnd(false);
              if (expandedForEnd.current) {
                expandedForEnd.current = false;
                props.onToggleState();
              }
            }}
            onEnd={() => {
              expandedForEnd.current = false;
              setConfirmingEnd(false);
              props.onStop();
            }}
          />
        ) : (
          <StopControl processing={props.processing} onStop={() => setConfirmingEnd(true)} />
        )}
      </div>
    </div>
  );
}
