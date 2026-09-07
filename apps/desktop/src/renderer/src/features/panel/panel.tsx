import { useEffect, useRef } from "react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import { AskPanel } from "@renderer/features/ask/ask-panel";
import { Button } from "@renderer/ui/button";
import type { SessionEvent } from "@shared/types";
import styles from "./panel.module.css";
import { ThreadTab } from "./thread-tab";

/** Left to right, as the header shows them (spec "The panel"). */
export const PANEL_TABS = ["answers", "thread", "checklist"] as const;

export type PanelTab = (typeof PANEL_TABS)[number];

const TAB_LABEL_KEY: Record<PanelTab, MessageKey> = {
  answers: "panel.answers",
  thread: "panel.thread",
  checklist: "panel.checklist",
};

/** Only the selected tab's body is rendered, so one id is enough to tie the pair together. */
const BODY_ID = "panel-body";
const tabId = (tab: PanelTab): string => `panel-tab-${tab}`;

export interface PanelProps {
  tab: PanelTab;
  onSelectTab(tab: PanelTab): void;
  onCollapse(): void;
  events: readonly SessionEvent[];
  /** `CurrentSession.startedAt`, for the Thread tab's own divider. */
  sessionStartedAt: number | null;
  /** The session profile's checklist, or `null` while the profile has not answered yet. */
  checklist: { done: number; total: number } | null;
  /** A counter, not a boolean: every bump is one request to focus the composer, and a repeat of the same request still has to focus it (spec "Shortcuts": Ask). */
  focusComposerToken: number;
}

/**
 * What the person reads during the call (spec "The panel"): a header of three
 * tabs, the selected tab's body, and the composer along the bottom.
 *
 * Only Thread has content this task — Answers and Checklist render the
 * "coming in the next update" body rather than being hidden, because the
 * header is where a person learns the surface exists at all; a tab that
 * appears later moves everything they had already learned. Their shape is
 * final, so filling them in is a body swap and nothing else.
 *
 * Controlled from `SessionSurface`: the selected tab and the composer's focus
 * token are its owner's state, because both are driven from outside this
 * component — the widget's Ask focuses the composer, and the panel is not
 * always the thing that decided what should be on screen.
 */
export function Panel(props: PanelProps) {
  const t = useTranslations();
  const composerRef = useRef<HTMLInputElement>(null);
  /* Mounting the panel is not a request to type in it — the person may have
     just started the session, or pressed the panel toggle. Only a bump after
     the first render is. */
  const tokenSeen = useRef(props.focusComposerToken);

  useEffect(() => {
    if (tokenSeen.current === props.focusComposerToken) return;
    tokenSeen.current = props.focusComposerToken;
    composerRef.current?.focus();
  }, [props.focusComposerToken]);

  const askCount = props.events.filter((event) => event.kind === "ask").length;

  const badgeFor = (tab: PanelTab): string | null => {
    if (tab === "answers") return String(askCount);
    if (tab === "checklist" && props.checklist)
      return `${props.checklist.done}/${props.checklist.total}`;
    return null;
  };

  return (
    <section className={styles.panel} data-testid="panel">
      <header className={styles.header}>
        {/* The panel's own share of the one draggable region — a leaf element,
            like the widget's, so no control ever becomes a window handle. */}
        <div className={styles.dragHandle} data-testid="panel-drag-handle" aria-hidden="true" />
        <div className={styles.tabs} role="tablist">
          {PANEL_TABS.map((tab) => {
            const badge = badgeFor(tab);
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
                <span>{t(TAB_LABEL_KEY[tab])}</span>
                {badge !== null && (
                  <span className={styles.badge} data-testid={`panel-badge-${tab}`}>
                    {badge}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
        <Button
          variant="ghost"
          iconOnly
          className={styles.noDrag}
          aria-label={t("panel.collapse")}
          onClick={props.onCollapse}
        >
          <span aria-hidden="true">⌃</span>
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
          <ThreadTab events={props.events} sessionStartedAt={props.sessionStartedAt} />
        ) : (
          <p className={styles.comingSoon}>{t("panel.comingSoon")}</p>
        )}
      </div>

      <footer className={styles.footer} data-testid="panel-footer">
        <AskPanel placeholder={t("panel.composerPlaceholder")} composerRef={composerRef} />
        <Button
          variant="secondary"
          className={styles.noDrag}
          onClick={() => void window.api.thread.captureScreenshot()}
        >
          {t("panel.capture")}
        </Button>
      </footer>
    </section>
  );
}
