import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  GripHorizontal,
  GripVertical,
  ListChecks,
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
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Meter } from "@renderer/features/capture/meter";
import { useCapture } from "@renderer/features/capture/use-capture";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { useSession } from "@renderer/features/session/session-context";
import { YuiFace } from "@renderer/ui/yui-face";
import {
  HEALTH_ACTION_KEY,
  HEALTH_REASON_KEY,
  lostSeconds,
} from "@renderer/features/transcription/health-copy";
import type {
  CaptureChannelState,
  HealthAction,
  RailSide,
  TranscriptionHealth,
  WidgetState,
} from "@shared/types";
import {
  deriveSessionStatusKind,
  SESSION_STATUS_YUI_STATE,
  sessionStatusLabelKey,
  type SessionStatusKind,
} from "./session-status";
import { useAskWidgetStatus } from "./use-ask-widget-status";
import { useHeldStatusKind } from "./use-held-status-kind";
import { useCaptureFlash } from "./use-capture-flash";
import { useContentHeight } from "./use-content-height";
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
  /** The protection-off block's "Open Settings": brings the base app forward, the session keeps running. */
  onOpenSettings(): void;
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
  /**
   * How tall the rail's content measures, reported whenever it changes so
   * main can size the window to it, in both states. Absent in tests, where
   * there is no layout to measure.
   */
  onContentHeight?: (height: number) => void;
  /**
   * The two window states the other surfaces render as a banner across the
   * bottom: content protection deliberately suspended (ADR-0008) and
   * click-through on. The rail has no strip to spare, so it says both in
   * chips, and says the first one loudly (a red block, a red edge) because it
   * is a privacy statement.
   */
  exposure?: { captureVisible: boolean; clickThrough: boolean };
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

/** Slim: the status as one 28px glyph — the label lives in its name, since the rail is 60px wide. */
const SLIM_GLYPH: Partial<Record<SessionStatusKind, LucideIcon>> = {
  paused: Pause,
  degraded: TriangleAlert,
  down: TriangleAlert,
  recovering: TriangleAlert,
  failed: TriangleAlert,
  stopped: TriangleAlert,
};

function SlimStatus({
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
  const Glyph = SLIM_GLYPH[kind] ?? Radio;
  return (
    <button
      type="button"
      className={[styles.noDrag, styles.slimGlyph].join(" ")}
      data-testid="widget-status"
      data-status={kind}
      aria-label={ariaLabel}
      title={label}
      onClick={() => {
        if (!panelVisible) onOpenPanel();
      }}
    >
      <Glyph size={14} aria-hidden="true" />
    </button>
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
function RailButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={[styles.noDrag, className].filter(Boolean).join(" ")}
      {...props}
    />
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
      title={label}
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
        title={label}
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
      title={label}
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
function EndConfirm({
  processing,
  onKeepGoing,
  onEnd,
}: {
  processing: number;
  onKeepGoing(): void;
  onEnd(): void;
}) {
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
      {/* What ending would cost, said only when it is being decided: the rail
          no longer carries a processing notice that grows and shrinks with
          every phrase. */}
      {processing > 0 && (
        <div className={styles.endConfirmText} data-testid="widget-end-pending">
          {t("widget.stopWarning")}
        </div>
      )}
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

/** Whether capture is hidden from a share, said as a chip. Red and loud when it is not. */
function ProtectionChip({ visible }: { visible: boolean }) {
  const t = useTranslations();
  const Icon = visible ? Eye : ShieldCheck;
  return (
    <span
      className={styles.chip}
      data-testid="widget-protection"
      data-protection={visible ? "visible" : "hidden"}
      title={visible ? t("widget.chipVisibleTitle") : t("widget.chipHiddenTitle")}
    >
      <Icon size={12} aria-hidden="true" />
      {visible ? t("widget.badgeVisible") : t("widget.chipHidden")}
    </span>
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
      title={on ? t("widget.chipClickThroughTitle") : t("widget.chipClicksTitle")}
    >
      <MousePointer2 size={12} aria-hidden="true" />
      {on ? t("widget.chipClickThrough") : t("widget.chipClicks")}
    </span>
  );
}

/** Expanded: the red block that says, in the rail itself, that a share can see it. */
function ProtectionOffBlock({ onOpenSettings }: { onOpenSettings(): void }) {
  const t = useTranslations();
  return (
    <div className={styles.protectionBlock} role="status" data-testid="widget-protection-off">
      <div className={styles.protectionHead}>
        <span className={styles.visibleTag}>{t("widget.badgeVisible")}</span>
        <span className={styles.protectionTitle}>{t("widget.protectionOffTitle")}</span>
      </div>
      <div className={styles.protectionBody}>
        {t("widget.protectionOffBody")}{" "}
        <button type="button" className={styles.linkButton} onClick={onOpenSettings}>
          {t("widget.protectionOffAction")}
        </button>
      </div>
    </div>
  );
}

/** Slim: the same statement as a 48px red block at the top of the stack. */
function SlimProtectionBlock() {
  const t = useTranslations();
  return (
    <div className={styles.slimVisible} role="status" data-testid="widget-protection-off">
      <Eye size={13} aria-hidden="true" />
      <span>{t("widget.badgeVisible")}</span>
    </div>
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
}: {
  label: string;
  tone: "me" | "call";
  state: CaptureChannelState;
  level: number;
}) {
  const active = state === "active";
  const percent = active ? Math.round(Math.min(1, Math.max(0, level)) * 100) : 0;
  return (
    <div
      className={styles.miniMeter}
      data-tone={tone}
      data-state={state}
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
/**
 * How long the rail hides its content after slim <-> expanded: main waits
 * `GROW_COALESCE_MS` (60ms) for the new height, then macOS animates the frame
 * for about a quarter of a second. Text clipped and revealed frame by frame is
 * what made the grow look choppy, so only the glass and a small Yui move.
 */
export const RAIL_SETTLE_MS = 340;

/** True from the frame the state flips until the window has finished growing; never on first mount. */
function useRailSettling(state: WidgetState): boolean {
  const [settling, setSettling] = useState(false);
  const previous = useRef(state);
  // Layout effect: hidden before the first paint of the new content, not a frame after it.
  useLayoutEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), RAIL_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [state]);
  return settling;
}

/** What shows while the window grows: Yui at work, where the slim rail's centre is. */
function SettleVeil() {
  return (
    <div className={styles.settleVeil} aria-hidden="true" data-testid="widget-settling">
      <YuiFace size={18} state="thinking" />
    </div>
  );
}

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
  const summary = useProfileSummary(currentSession?.profileSlug ?? null);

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

  const slim = props.state === "collapsed";
  const settling = useRailSettling(props.state);
  const captureVisible = props.exposure?.captureVisible === true;
  const measure = useContentHeight(true, props.onContentHeight ?? (() => {}), props.state);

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
    "data-state": props.state,
    "data-side": props.side,
    "data-protection": captureVisible ? "visible" : "hidden",
    "data-settling": settling || undefined,
    // Alternating a/b restarts the CSS animation when a second capture lands
    // while the first is still fading, without remounting the rail.
    "data-flash": flash.flashing ? (flash.count % 2 === 0 ? "b" : "a") : undefined,
    "aria-label": t("widget.rail"),
  } as const;

  if (ended) {
    return (
      <div {...rootProps}>
        {settling && <SettleVeil />}
        <EndedCard elapsed={ended.elapsed} />
      </div>
    );
  }

  if (slim) {
    const SlimIcon = props.side === "right" ? ChevronsLeft : ChevronsRight;
    return (
      <div {...rootProps}>
        {settling && <SettleVeil />}
        <div className={styles.slimStack}>
          {captureVisible && <SlimProtectionBlock />}
          <DragHandle horizontal />
          <SlimStatus
            kind={statusKind}
            label={statusLabel}
            ariaLabel={statusAriaLabel}
            panelVisible={props.panelVisible}
            onOpenPanel={props.onTogglePanel}
          />
          <Elapsed elapsed={props.elapsed} paused={props.paused} slim />
          <div className={styles.miniMeters}>
            <MiniMeter label={t("widget.me")} tone="me" state={captureState.mic} level={micLevel} />
            <MiniMeter
              label={t("widget.call")}
              tone="call"
              state={captureState.system}
              level={systemLevel}
            />
          </div>
          <span className={styles.slimDivider} aria-hidden="true" />
          <RailButton
            className={styles.slimChecklist}
            data-active={props.checklistActive || undefined}
            aria-label={t("widget.checklistOpen")}
            title={t("widget.checklist")}
            onClick={props.onShowChecklist}
          >
            <ListChecks size={14} aria-hidden="true" />
            <span className={styles.slimCount}>{props.checklist?.total ? count : "—"}</span>
          </RailButton>
          <RailButton
            className={styles.slimAsk}
            aria-label={askLabel}
            title={`${askLabel} ${props.askShortcut}`}
            onClick={props.onAsk}
          >
            <Sparkles size={16} aria-hidden="true" />
          </RailButton>
          <RailButton
            className={styles.slimToggle}
            data-active={props.panelVisible || undefined}
            aria-label={panelLabel}
            title={panelTip}
            onClick={props.onTogglePanel}
          >
            <PanelIcon size={15} aria-hidden="true" />
          </RailButton>
          <RailButton
            className={styles.slimToggle}
            aria-label={t("widget.expand")}
            aria-expanded={false}
            title={t("widget.expand")}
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
      {settling && <SettleVeil />}
      {captureVisible && <ProtectionOffBlock onOpenSettings={props.onOpenSettings} />}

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
        <ProtectionChip visible={captureVisible} />
        <ClickThroughChip on={props.exposure?.clickThrough === true} />
        <span className={styles.spacer} />
        <PauseControl paused={props.paused} onPause={props.onPause} onResume={props.onResume} />
      </div>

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
        </div>
        <RailButton
          className={styles.smallSquare}
          aria-label={t("widget.openProfile")}
          title={t("widget.openProfile")}
          onClick={props.onOpenProfile}
        >
          <ArrowUpRight size={14} aria-hidden="true" />
        </RailButton>
      </section>

      <section className={styles.audio} data-testid="widget-audio">
        <div className={styles.sectionHead}>
          <span className={styles.sectionLabel}>{t("widget.audio")}</span>
          <span className={styles.sectionMono}>{t("widget.audioChannels")}</span>
        </div>
        <Meter
          variant="bars"
          tone="me"
          label={t("widget.me")}
          state={captureState.mic}
          level={micLevel}
        />
        <Meter
          variant="bars"
          tone="call"
          label={t("widget.call")}
          state={captureState.system}
          level={systemLevel}
        />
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

      <div className={styles.footer}>
        <RailButton
          className={styles.askButton}
          aria-label={askLabel}
          title={`${askLabel} ${props.askShortcut}`}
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
            aria-label={panelLabel}
            title={panelTip}
            onClick={props.onTogglePanel}
          >
            <PanelIcon size={15} aria-hidden="true" />
          </RailButton>
          <RailButton
            className={styles.bottomSquare}
            aria-label={t("widget.collapse")}
            aria-expanded
            title={t("widget.collapse")}
            onClick={props.onToggleState}
          >
            <SlimToggleIcon size={15} aria-hidden="true" />
          </RailButton>
        </div>
        {/* End lives at the foot, outlined rather than filled so Ask stays the
            one violet action; it asks in place, where the button was. */}
        {confirmingEnd ? (
          <EndConfirm
            processing={props.processing}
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
