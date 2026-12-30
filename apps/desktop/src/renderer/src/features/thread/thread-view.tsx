import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import {
  projectThread,
  type ThreadProjectionOptions,
  type ThreadRow,
} from "@invisible-assistant/overlay-core/thread-view";
import type { AskPendingDecision } from "@shared/types/ask";
import type { FreeSessionsRefusal, SessionSpeakers, VoiceId } from "@shared/types";
import { AskBubble } from "./ask-bubble";
import { ChecklistNotice } from "./checklist-notice";
import { GapNotice } from "./gap-notice";
import { PartNotice } from "./part-notice";
import { RecapCard } from "./recap-card";
import { rowKey } from "./row-key";
import { ScreenshotThumbnail } from "./screenshot-thumbnail";
import { SpeechBubble } from "./speech-bubble";
import styles from "./thread-view.module.css";

/** A fixed step, not "one full page" — a shortcut press is a nudge, not a jump. */
const SCROLL_STEP_PX = 240;

/** How close to the bottom still counts as "at the bottom" — a few pixels of rounding, or a half-rendered row, must not release the stick. */
const STICK_TO_BOTTOM_THRESHOLD_PX = 48;

export interface ThreadViewHandle {
  scrollBy(direction: "up" | "down"): void;
  focusPreviousAnswer(): void;
  focusNextAnswer(): void;
}

export interface ThreadViewProps {
  events: readonly SessionEvent[];
  options?: ThreadProjectionOptions;
  /**
   * An extra class on the scroll container, for a caller that owns the height.
   *
   * The default `.thread` caps itself with a `max-height`, which is what makes
   * it scroll inside an unbounded page (History's detail view). The panel is
   * the opposite case: it is a fixed viewport that hands the thread whatever
   * room is left, so it passes a class that releases the cap and takes the
   * remaining space instead. Rendered output is otherwise untouched — this is
   * a styling hook, and the equivalence test's two instances still receive
   * identical props.
   */
  className?: string;
  /** Requests the additional reasoning behind one row's answer (`AskBubble`'s own `onExplain`). Threaded straight through — this component has no opinion on which row owns the request. */
  onExplain?: (askId: string) => void;
  /** The in-flight explanation's text, and which row's `askId` it belongs to — rendered under that one parent row only, never the newest one (spec 2026-09-11 §5.2). */
  pendingExplanation?: { parentAskId: string; text: string } | null;
  /** Which row's own explain run just failed, if any (`AskBubble`'s own `explanationFailed`). */
  failedExplainParentAskId?: string | null;
  /** The specific failure message for the row named above (e.g. `SCREENSHOT_UNAVAILABLE`'s text) — rendered in place of the generic `thread.explainUnavailable` when present. */
  failedExplainMessage?: string | null;
  /** The free-sessions code of a refused explanation, so the row can pick its copy by code. */
  failedExplainCode?: FreeSessionsRefusal | null;
  /**
   * The synthesized pending row's own extra controls/state (composer
   * cleanup plan, PR 1) — matched to the row sharing its `t` rather than its
   * `askId`, since the pending row may not have one yet. `null`/absent when
   * nothing is pending, or the pending exchange is an `explain` (rendered
   * under its parent via `pendingExplanation` instead, never as a row of its
   * own).
   */
  pendingRowControls?: {
    t: number;
    searching: boolean;
    decision?: { pendingSegments: number; reason: string };
    onCancel?: () => void;
    onResolvePending?: (decision: AskPendingDecision) => void;
    /** A settled answer whose durable row could not be written. */
    unsaved?: boolean;
  } | null;
  /**
   * What follows the last row without being one: the live thread's
   * provisional captions. Never an event, so History passes none.
   */
  tail?: ReactNode;
  /** Changes whenever `tail` does, so a growing tail stays in view like a new row. */
  tailKey?: string;
  /** Per-call speaker labels/merges (`speakers.json`, ADR-0096), passed to the projection. */
  speakers?: SessionSpeakers | null;
  /** Saves a speaker name; absent in read-only views such as History. */
  onRenameSpeaker?: (voiceId: VoiceId, name: string | null) => void;
  /** Recent names from the same Thread and Profile, for rename suggestion pills. */
  speakerSuggestions?: readonly string[];
}

type AskRow = Extract<ThreadRow, { kind: "ask" }>;

/**
 * Renders the meeting thread from the raw, durable event array — one
 * component per row kind the projection can produce (`ThreadRowView` below),
 * matching `ThreadRow`'s own discriminated shape rather than one generic row
 * component with internal branching.
 *
 * `projectThread` (`packages/overlay-core/src/thread-view.ts`) is recomputed
 * fresh on every `events` change, and *only* on `events` change — there is
 * no separate "incremental merge" code path here. This is deliberate: it is
 * exactly what makes the live view (events grow one at a time) and a stored
 * session (the whole array, read once) go through the identical code path,
 * with nothing to drift out of sync — see `thread-view.equivalence.test.tsx`,
 * the direct proof of this phase's exit criterion.
 *
 * A `ThreadViewHandle` (scroll, previous/next answer) is exposed
 * imperatively rather than through props specifically so this component's
 * *rendered output* stays a pure function of `events`/`options` alone —
 * calling a handle method never changes what `events` would otherwise
 * render, only transient local state (scroll position, which ask is
 * focused) that starts at the same default in every fresh mount. That is
 * what keeps the equivalence test meaningful: it mounts two instances that
 * never call the handle at all.
 */
export const ThreadView = forwardRef<ThreadViewHandle, ThreadViewProps>(function ThreadView(
  {
    events,
    options,
    className,
    onExplain,
    pendingExplanation,
    failedExplainParentAskId,
    failedExplainMessage,
    failedExplainCode = null,
    pendingRowControls,
    tail,
    tailKey,
    speakers,
    onRenameSpeaker,
    speakerSuggestions,
  },
  ref,
) {
  const t = useTranslations();
  // Read once here and handed down as a prop, rather than each bubble reading
  // `useLocale()` itself: a context subscription re-renders its consumers
  // whenever the provider's value object changes, which bypasses the
  // value-based memo every leaf bubble relies on. A string prop goes through
  // that memo like any other field (`thread-view.performance.test.tsx`).
  const locale = useLocale();
  const rows = useMemo(
    () => projectThread(events, speakers !== undefined ? { ...options, speakers } : options),
    [events, options, speakers],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const [focusedAskKey, setFocusedAskKey] = useState<string | null>(null);

  const completedAskKeys = useMemo(
    () =>
      rows
        .filter(
          (row): row is AskRow =>
            row.kind === "ask" && row.answer.length > 0 && row.outcome === undefined,
        )
        .map((row) => rowKey(row)),
    [rows],
  );

  // A live thread is read from the bottom: a new turn, a streamed token and a
  // just-asked question all have to be on screen without anyone reaching for
  // the scrollbar. But someone who has scrolled up is reading something, and
  // yanking them back mid-sentence is worse than a missed row — so the stick
  // is released as soon as they leave the bottom and re-armed when they
  // return, rather than being unconditional.
  const stickToBottom = useRef(true);
  const rememberScrollIntent = (): void => {
    const container = containerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    stickToBottom.current = distanceFromBottom <= STICK_TO_BOTTOM_THRESHOLD_PX;
  };

  // Layout, not passive: the scroll lands in the same frame the new row does,
  // so the thread never paints one frame at the old offset and jumps after.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !stickToBottom.current) return;
    container.scrollTop = container.scrollHeight;
  }, [rows, tailKey]);

  const focusAsk = (key: string): void => {
    setFocusedAskKey(key);
    const target = containerRef.current?.querySelector<HTMLElement>(`[data-row-key="${key}"]`);
    // jsdom (this project's test environment) does not implement
    // `scrollIntoView` — guarded rather than assumed present, so tests never
    // need to polyfill a method whose *call* is what matters here, not its
    // effect on a real layout engine.
    target?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  };

  useImperativeHandle(
    ref,
    () => ({
      scrollBy: (direction) => {
        const container = containerRef.current;
        if (!container) return;
        container.scrollTop += direction === "down" ? SCROLL_STEP_PX : -SCROLL_STEP_PX;
      },
      focusPreviousAnswer: () => {
        if (completedAskKeys.length === 0) return;
        const currentIndex = focusedAskKey ? completedAskKeys.indexOf(focusedAskKey) : -1;
        const nextIndex = currentIndex <= 0 ? completedAskKeys.length - 1 : currentIndex - 1;
        focusAsk(completedAskKeys[nextIndex]!);
      },
      focusNextAnswer: () => {
        if (completedAskKeys.length === 0) return;
        const currentIndex = focusedAskKey ? completedAskKeys.indexOf(focusedAskKey) : -1;
        const nextIndex =
          currentIndex === -1 || currentIndex === completedAskKeys.length - 1
            ? 0
            : currentIndex + 1;
        focusAsk(completedAskKeys[nextIndex]!);
      },
    }),
    [completedAskKeys, focusedAskKey],
  );

  return (
    <div
      ref={containerRef}
      className={[styles.thread, className].filter(Boolean).join(" ")}
      data-testid="thread-view"
      onScroll={rememberScrollIntent}
    >
      {rows.length === 0
        ? !tail && <p className={styles.empty}>{t("thread.empty")}</p>
        : rows.map((row) => (
            <ThreadRowView
              key={rowKey(row)}
              row={row}
              locale={locale}
              focused={row.kind === "ask" && rowKey(row) === focusedAskKey}
              onExplain={onExplain}
              pendingExplanation={
                row.kind === "ask" &&
                pendingExplanation &&
                pendingExplanation.parentAskId === row.askId
                  ? pendingExplanation.text
                  : undefined
              }
              explanationFailed={
                row.kind === "ask" &&
                failedExplainParentAskId != null &&
                failedExplainParentAskId === row.askId
              }
              explanationFailedMessage={
                row.kind === "ask" && failedExplainParentAskId === row.askId
                  ? failedExplainMessage
                  : undefined
              }
              explanationFailedCode={
                row.kind === "ask" && failedExplainParentAskId === row.askId
                  ? failedExplainCode
                  : null
              }
              pendingRowControls={
                row.kind === "ask" && pendingRowControls && pendingRowControls.t === row.t
                  ? pendingRowControls
                  : undefined
              }
              onRenameSpeaker={onRenameSpeaker}
              speakerSuggestions={speakerSuggestions}
            />
          ))}
      {tail}
    </div>
  );
});

function ThreadRowView({
  row,
  locale,
  focused,
  onExplain,
  pendingExplanation,
  explanationFailed,
  explanationFailedMessage,
  explanationFailedCode,
  pendingRowControls,
  onRenameSpeaker,
  speakerSuggestions,
}: {
  row: ThreadRow;
  locale: string;
  focused: boolean;
  onExplain?: (askId: string) => void;
  pendingExplanation?: string;
  explanationFailed: boolean;
  explanationFailedMessage?: string | null;
  explanationFailedCode?: FreeSessionsRefusal | null;
  pendingRowControls?: {
    searching: boolean;
    decision?: { pendingSegments: number; reason: string };
    onCancel?: () => void;
    onResolvePending?: (decision: AskPendingDecision) => void;
    /** A settled answer whose durable row could not be written. */
    unsaved?: boolean;
  };
  onRenameSpeaker?: (voiceId: VoiceId, name: string | null) => void;
  speakerSuggestions?: readonly string[];
}) {
  switch (row.kind) {
    case "speech":
      return (
        <SpeechBubble
          row={row}
          locale={locale}
          onRenameSpeaker={onRenameSpeaker}
          speakerSuggestions={speakerSuggestions}
        />
      );
    case "screen":
      return <ScreenshotThumbnail row={row} locale={locale} />;
    case "ask":
      return (
        <AskBubble
          row={row}
          focused={focused}
          locale={locale}
          onExplain={onExplain}
          pendingExplanation={pendingExplanation}
          explanationFailed={explanationFailed}
          explanationFailedMessage={explanationFailedMessage}
          explanationFailedCode={explanationFailedCode}
          onCancel={pendingRowControls?.onCancel}
          onResolvePending={pendingRowControls?.onResolvePending}
          searching={pendingRowControls?.searching}
          decision={pendingRowControls?.decision}
          unsaved={pendingRowControls?.unsaved}
        />
      );
    case "checklist":
      return <ChecklistNotice row={row} />;
    case "recap":
      return <RecapCard row={row} />;
    case "gap":
      return <GapNotice row={row} />;
    case "part":
      return <PartNotice row={row} />;
    default: {
      const exhaustive: never = row;
      throw new Error(`thread-view.tsx: unhandled row kind: ${JSON.stringify(exhaustive)}`);
    }
  }
}
