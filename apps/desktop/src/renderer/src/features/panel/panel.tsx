import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  ArrowRightToLine,
  AudioLines,
  GripVertical,
  ListChecks,
  Minimize2,
  NotebookText,
  ScrollText,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { isAskEvent, isRecapEvent } from "@invisible-assistant/overlay-core/session-context";
import { AskPanel, type PendingAsk } from "@renderer/features/ask/ask-panel";
import { AddReminder, ChecklistTab } from "@renderer/features/checklist/checklist-tab";
import type { SessionChecklist } from "@renderer/features/checklist/use-session-checklist";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import {
  ShareVisibilityIndicator,
  ShareVisibleStrip,
} from "@renderer/features/share-visibility/share-visibility-indicator";
import { Button } from "@renderer/ui/button";
import type { AskPendingDecision } from "@shared/types/ask";
import {
  PANEL_TABS,
  type FreeSessionsRefusal,
  type PanelTab,
  type ScriptDto,
  type SessionEvent,
} from "@shared/types";
import { ScriptTab } from "@renderer/features/script/script-tab";
import { useSessionSpeakers } from "@renderer/features/thread/use-session-speakers";
import { AnswersTab } from "./answers-tab";
import styles from "./panel.module.css";
import { RecapsTab } from "./recaps-tab";
import { ThreadTab } from "./thread-tab";

// Left to right, as the header shows them (spec "The panel"). Shared with
// main, because the rail asks it to open the panel on one of them.
export { PANEL_TABS };
export type { PanelTab };

const TAB_LABEL_KEY: Record<PanelTab, MessageKey> = {
  answers: "panel.answers",
  thread: "panel.thread",
  checklist: "panel.checklist",
  script: "panel.script",
  recaps: "panel.recaps",
};

/** One icon per tab, so the strip is readable at a glance and not four words of the same weight. */
const TAB_ICON: Record<PanelTab, LucideIcon> = {
  answers: Sparkles,
  thread: AudioLines,
  checklist: ListChecks,
  script: ScrollText,
  recaps: NotebookText,
};

/** Only the selected tab's body is rendered, so one id is enough to tie the pair together. */
const BODY_ID = "panel-body";
const tabId = (tab: PanelTab): string => `panel-tab-${tab}`;

export interface PanelProps {
  tab: PanelTab;
  onSelectTab(tab: PanelTab): void;
  onCollapse(): void;
  /** The person placed the panel by hand: the header then offers "Return beside rail". */
  moved: boolean;
  onReturnToRail(): void;
  events: readonly SessionEvent[];
  /** `CurrentSession.startedAt`, for the Thread tab's own divider. */
  sessionStartedAt: number | null;
  /** The session's checklist, or `null` while it has not answered yet. */
  checklist: SessionChecklist | null;
  /** The session profile's name, shown beside the checklist's title. */
  profileName: string | null;
  /** Every script, most recently used first (ADR-0090); `undefined` while loading. */
  scripts: ScriptDto[] | undefined;
  /** The running session, so the Script tab opens each new one on the last-used script. */
  sessionId: string | null;
  /** The session's Profile slug, for speaker rename suggestions (ADR-0096). */
  profileSlug?: string | null;
  /** The session's Thread slug, when it has one, for rename suggestions. */
  meetingSlug?: string | null;
  onToggleChecklistItem(itemId: string): void;
  onAddChecklistItem(text: string): void;
}

/**
 * What the person reads during the call (spec "The panel"): a header of three
 * tabs, the selected tab's body, and the composer along the bottom.
 *
 * On the Checklist tab the composer gives way to a small "Add a reminder"
 * input. The composer is hidden, not unmounted: it owns the in-flight ask
 * (`useAsk`) and whatever the person had typed, and unmounting it would drop
 * both the moment they glanced at the checklist.
 *
 * Still controlled from its surface (`PanelSurface`) rather than holding its
 * own tab: the selected tab is what the window comes back to, and keeping it
 * one level up is what let this component be driven by plain props in tests.
 *
 * It used to also take a `focusComposerToken`, bumped by the widget's Ask so
 * that pressing Ask put the caret in this composer. That was the app's only
 * control that reached across from one surface into another; the widget's Ask
 * is gone (spec "The widget's controls") and the panel is a different OS
 * window besides, so nothing bumps it and nothing could. The composer is
 * reached by clicking into it.
 */
export function Panel(props: PanelProps) {
  const t = useTranslations();
  const { captureVisible } = useCaptureVisibility();
  const {
    speakers,
    suggestions: speakerSuggestions,
    rename: onRenameSpeaker,
  } = useSessionSpeakers(
    props.sessionId,
    props.profileSlug
      ? { profileSlug: props.profileSlug, meetingSlug: props.meetingSlug ?? null }
      : null,
  );
  // The in-flight exchange, owned here so the thread can render it and the
  // composer stays a fixed height. `t` is stamped once, when the ask starts:
  // re-reading the clock on every streamed token would change the row's key
  // and remount the bubble mid-answer. Mirrored in a ref so the callback can
  // tell a new ask from the continuation of the current one without being
  // recreated on every token.
  const [pendingAsk, setPendingAsk] = useState<(PendingAsk & { t: number }) | null>(null);
  const pendingRef = useRef<(PendingAsk & { t: number }) | null>(null);
  const [askStartCount, setAskStartCount] = useState(0);
  // The seam an Explain control (`AskBubble`'s `onExplain`, threaded through
  // `ThreadTab`/`ThreadView`) reaches into the composer's own `useAsk`
  // instance through — see `AskPanel`'s `explainRequestRef` doc comment for
  // why this has to be one instance rather than a second hook.
  const explainRequestRef = useRef<((parentAskId: string) => void) | null>(null);
  // The pending row's own Cancel/decision controls (`AskBubble`'s
  // `onCancel`/`onResolvePending`, threaded through `ThreadTab`/
  // `ThreadView`) reach into the composer's single `useAsk` instance through
  // these — the exact same imperative-ref pattern `explainRequestRef` above
  // already uses, and for the same reason.
  const cancelRequestRef = useRef<(() => void) | null>(null);
  const resolvePendingRef = useRef<((decision: AskPendingDecision) => void) | null>(null);
  // Which row's own explain run just failed, and with what specific message
  // (`AskPanel`'s `onExplanationFailed`) — at most one at a time, since a new
  // ask (explain or otherwise) starting clears it below, exactly like
  // `askStartCount` marks a fresh exchange.
  const [failedExplain, setFailedExplain] = useState<{
    parentAskId: string;
    message: string | null;
    code: FreeSessionsRefusal | null;
  } | null>(null);
  // Stable identity, on purpose: `AskPanel`'s own effect depends on this
  // callback, and a fresh arrow function on every Panel render would rerun
  // that effect every time, which calls `onPendingAskChange` with a new
  // object every time, which sets state here, which rerenders Panel, which
  // creates a new arrow — an infinite render loop from a single
  // non-memoized prop, not merely a wasted render.
  const onExplanationFailed = useCallback(
    (parentAskId: string, message: string | null, code: FreeSessionsRefusal | null) =>
      setFailedExplain({ parentAskId, message, code }),
    [],
  );
  const onPendingAskChange = useCallback((pending: PendingAsk | null): void => {
    const previous = pendingRef.current;
    let next: (PendingAsk & { t: number }) | null;
    if (!pending) {
      // The composer has moved on. A settled answer stays until its durable
      // event arrives (the effect below), because "the provider finished" and
      // "the log has it" are different moments, and the row must not blink
      // out in between — nor vanish for good if the save fails.
      next = previous?.settled ? previous : null;
    } else {
      const isNewAsk = !previous || (previous.settled && !pending.settled);
      next = { ...pending, t: isNewAsk && previous ? Date.now() : (previous?.t ?? Date.now()) };
      if (isNewAsk) {
        setAskStartCount((count) => count + 1);
        setFailedExplain(null);
      }
    }
    pendingRef.current = next;
    setPendingAsk(next);
  }, []);

  // A retried explain that succeeds replaces the failure with the same
  // durable event any other explain lands through — no separate success path
  // needed, just clearing the stale failure once that row has one.
  useEffect(() => {
    if (!failedExplain) return;
    const landed = props.events.some(
      (event) => event.kind === "explanation" && event.parentAskId === failedExplain.parentAskId,
    );
    if (landed) setFailedExplain(null);
  }, [props.events, failedExplain]);

  // The durable event replaces the provisional row: once the log holds an ask
  // that says the same thing, from this ask's own moment or later, the copy
  // the composer reported has done its job.
  //
  // Matched by `askId` when both the pending row and the durable event carry
  // one — the reliable match, since it survives a cancel whose accumulated
  // streamed text (`pending.answer`) would never equal a durable outcome
  // row's always-empty `answer` (composer cleanup plan, PR 1). Falls back to
  // the older `question`/`answer` comparison only for a pending row with no
  // `askId` yet (the round trip has not resolved) — `useAsk`'s own state
  // always has one by the time a real terminal event can land, so this
  // fallback exists for that narrow startup window, not as the steady state.
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    const landed =
      pending.action === "explain"
        ? props.events.some(
            (event) =>
              event.kind === "explanation" &&
              event.parentAskId === pending.parentAskId &&
              event.text === pending.answer,
          )
        : pending.askId
          ? props.events.some((event) => isAskEvent(event) && event.askId === pending.askId)
          : props.events.some(
              (event) =>
                event.kind === "ask" &&
                event.t >= pending.t &&
                event.question === pending.question &&
                event.answer === pending.answer,
            );
    if (!landed) return;
    pendingRef.current = null;
    setPendingAsk(null);
  }, [props.events, pendingAsk]);

  // Asking takes you to the thread. The composer is reachable from every tab,
  // but the exchange it starts lives in one place; from Answers or Checklist
  // the answer would otherwise stream somewhere the person cannot see.
  const tabRef = useRef(props.tab);
  tabRef.current = props.tab;
  const selectTabRef = useRef(props.onSelectTab);
  selectTabRef.current = props.onSelectTab;
  useEffect(() => {
    if (askStartCount > 0 && tabRef.current !== "thread") selectTabRef.current("thread");
  }, [askStartCount]);

  // A row with `outcome` is a failed attempt, not an answer (composer
  // cleanup plan, PR 1) — excluded from the Answers badge exactly like the
  // Answers tab itself excludes it.
  const askCount = props.events.filter(
    (event) => isAskEvent(event) && (!event.outcome || event.outcome.kind === "interrupted"),
  ).length;
  const recapCount = props.events.filter(isRecapEvent).length;

  const badgeFor = (tab: PanelTab): string | null => {
    if (tab === "answers") return String(askCount);
    if (tab === "checklist" && props.checklist)
      return `${props.checklist.done}/${props.checklist.total}`;
    if (tab === "script" && props.scripts) return String(props.scripts.length);
    if (tab === "recaps") return String(recapCount);
    return null;
  };

  return (
    <section
      className={styles.panel}
      data-testid="panel"
      // Whether a screen share can see this window comes from the one copy of
      // what main applied (ADR-0066): the header's indicator says it in both
      // states, and the edge turns violet while visible.
      data-protection={captureVisible ? "visible" : "hidden"}
    >
      <ShareVisibleStrip surface="panel" />
      <header className={styles.header}>
        {/* The panel's own share of the one draggable region — a leaf element,
            like the widget's, so no control ever becomes a window handle. */}
        <div className={styles.dragHandle} data-testid="panel-drag-handle" aria-hidden="true">
          <GripVertical className={styles.dragIcon} />
        </div>
        <div className={styles.tabs} role="tablist">
          {PANEL_TABS.map((tab) => {
            const badge = badgeFor(tab);
            const Icon = TAB_ICON[tab];
            return (
              <Button
                key={tab}
                variant="ghost"
                role="tab"
                id={tabId(tab)}
                aria-selected={props.tab === tab}
                aria-controls={BODY_ID}
                className={`${styles.tab} ${styles.noDrag}`}
                data-testid={`panel-tab-${tab}`}
                onClick={() => props.onSelectTab(tab)}
              >
                <Icon className={styles.tabIcon} aria-hidden="true" />
                <span className={styles.tabLabel}>{t(TAB_LABEL_KEY[tab])}</span>
                {badge !== null && (
                  <span className={styles.badge} data-testid={`panel-badge-${tab}`}>
                    {badge}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
        {props.moved && (
          // Icon only at every width, like the collapse button beside it: a
          // text label read as a fifth tab and crowded "Recaps" in a live test.
          // No `title`: the OS draws that tooltip as its own popup, which
          // can sit outside this window and its capture protection, like the
          // native menus the rail popovers replace.
          <Button
            variant="ghost"
            iconOnly
            className={`${styles.returnButton} ${styles.noDrag}`}
            data-testid="panel-return-to-rail"
            aria-label={t("panel.returnBesideRail")}
            onClick={props.onReturnToRail}
          >
            <ArrowRightToLine size={15} aria-hidden="true" />
          </Button>
        )}
        {/* Hidden: the chip says so. Visible: the strip above says it instead. */}
        {!captureVisible && <ShareVisibilityIndicator variant="pill" />}
        <Button
          variant="ghost"
          iconOnly
          className={styles.noDrag}
          aria-label={t("panel.collapse")}
          onClick={props.onCollapse}
        >
          <Minimize2 size={15} aria-hidden="true" />
        </Button>
      </header>

      <div
        className={styles.body}
        role="tabpanel"
        id={BODY_ID}
        aria-labelledby={tabId(props.tab)}
        data-testid="panel-body"
      >
        {props.tab === "thread" ? (
          <ThreadTab
            events={props.events}
            sessionId={props.sessionId}
            sessionStartedAt={props.sessionStartedAt}
            speakers={speakers}
            onRenameSpeaker={onRenameSpeaker}
            speakerSuggestions={speakerSuggestions}
            pendingAsk={pendingAsk}
            onExplain={(id) => explainRequestRef.current?.(id)}
            pendingExplanation={
              pendingAsk?.action === "explain" && pendingAsk.parentAskId
                ? { parentAskId: pendingAsk.parentAskId, text: pendingAsk.answer }
                : null
            }
            failedExplainParentAskId={failedExplain?.parentAskId ?? null}
            failedExplainMessage={failedExplain?.message ?? null}
            failedExplainCode={failedExplain?.code ?? null}
            onCancelPending={() => cancelRequestRef.current?.()}
            onResolvePending={(decision) => resolvePendingRef.current?.(decision)}
          />
        ) : props.tab === "answers" ? (
          <AnswersTab events={props.events} />
        ) : props.tab === "recaps" ? (
          <RecapsTab events={props.events} />
        ) : props.tab === "checklist" ? (
          <ChecklistTab
            checklist={props.checklist}
            profileName={props.profileName}
            onToggle={props.onToggleChecklistItem}
          />
        ) : null}
        {/* Kept mounted while hidden so the reader's script, size and scroll survive a visit to another tab. */}
        <ScriptTab
          hidden={props.tab !== "script"}
          scripts={props.scripts}
          sessionId={props.sessionId}
        />
      </div>

      <footer className={styles.footer} data-testid="panel-footer">
        <div className={styles.composerSlot} hidden={props.tab === "checklist"}>
          <AskPanel
            placeholder={t("panel.composerPlaceholder")}
            onPendingAskChange={onPendingAskChange}
            explainRequestRef={explainRequestRef}
            onExplanationFailed={onExplanationFailed}
            cancelRequestRef={cancelRequestRef}
            resolvePendingRef={resolvePendingRef}
          />
        </div>
        {props.tab === "checklist" && (
          <div className={styles.composerSlot}>
            <AddReminder onAdd={props.onAddChecklistItem} />
          </div>
        )}
      </footer>
    </section>
  );
}
