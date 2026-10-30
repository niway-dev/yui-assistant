import { useState } from "react";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { ScriptDto, SessionEvent } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import type { SessionChecklist } from "@renderer/features/checklist/use-session-checklist";
import { Panel, type PanelProps, type PanelTab } from "./panel";

/** `renderWithProviders` always renders in `en` — read the copy through the same
 * catalog the component does, so a wording change cannot leave a stale test passing. */
const t = messages.en.panel;
const askT = messages.en.ask;

/** Two asks and one speech turn: the Answers badge counts asks, and only asks. */
const EVENTS: SessionEvent[] = [
  { t: 1_000, kind: "speech", speaker: "them", text: "so tell me about the migration" },
  { t: 25_000, kind: "ask", question: "what is D22?", answer: "the length-based cut" },
  { t: 90_000, kind: "ask", question: "what is D23?", answer: "" },
];

const SCRIPTS: ScriptDto[] = [
  {
    filename: "Intro.md",
    title: "Intro",
    content: "# Intro\n\nHello **world**",
    revision: "r1",
    lastUsedAt: 2,
  },
  { filename: "Demo.md", title: "Demo", content: "Second script", revision: "r2", lastUsedAt: 1 },
];

const STARTED_AT = Date.UTC(2026, 8, 6, 14, 32, 0);

/** A checklist of `total` items, the first `done` of them ticked. */
function checklistOf(done: number, total: number): SessionChecklist {
  return {
    items: Array.from({ length: total }, (_, index) => ({
      id: `p-${index}`,
      text: `Item ${index + 1}`,
      done: index < done,
      source: "profile" as const,
    })),
    done,
    total,
  };
}

type HarnessProps = Partial<Omit<PanelProps, "tab" | "onSelectTab">> & {
  initialTab?: PanelTab;
  /** Seeds the share status the panel reads from `CaptureVisibilityProvider`. */
  captureVisible?: boolean;
};

/**
 * The panel is controlled — its owner holds the selected tab
 * (`PanelSurface`) — so the tests drive it through a stand-in owner rather
 * than by re-rendering with hand-written props.
 */
function PanelHarness({ initialTab = "thread", ...overrides }: HarnessProps) {
  const [tab, setTab] = useState<PanelTab>(initialTab);
  return (
    <Panel
      tab={tab}
      onSelectTab={setTab}
      onCollapse={overrides.onCollapse ?? vi.fn()}
      moved={overrides.moved ?? false}
      onReturnToRail={overrides.onReturnToRail ?? vi.fn()}
      events={overrides.events ?? EVENTS}
      sessionStartedAt={overrides.sessionStartedAt ?? STARTED_AT}
      checklist={overrides.checklist === undefined ? checklistOf(0, 4) : overrides.checklist}
      profileName={overrides.profileName ?? "Acme"}
      scripts={"scripts" in overrides ? overrides.scripts : SCRIPTS}
      sessionId={overrides.sessionId ?? "s1"}
      onToggleChecklistItem={overrides.onToggleChecklistItem ?? vi.fn()}
      onAddChecklistItem={overrides.onAddChecklistItem ?? vi.fn()}
    />
  );
}

/** Renders the panel and lets `AskPanel`'s own profile read settle inside `act`. */
async function renderPanel(overrides: HarnessProps = {}): Promise<void> {
  const { captureVisible = false, ...rest } = overrides;
  renderWithProviders(<PanelHarness {...rest} />, undefined, captureVisible);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** A session on the "acme" profile, so the composer is enabled — `AskPanel` disables it with no session active. */
function installPanelApi(overrides: Parameters<typeof installFakeApi>[0] = {}) {
  return installFakeApi({
    profiles: [{ name: "Acme" }],
    currentSession: { sessionId: "s1", profileSlug: "acme" },
    ...overrides,
  });
}

/**
 * A harness whose `events` prop can be changed from the test, standing in
 * for main's `thread:event-appended` broadcast reaching the panel's owner.
 */
function LiveEventsHarness({
  handle,
  initialTab = "thread",
}: {
  handle: { setEvents?: (events: SessionEvent[]) => void };
  initialTab?: PanelTab;
}) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [tab, setTab] = useState<PanelTab>(initialTab);
  handle.setEvents = setEvents;
  return (
    <Panel
      tab={tab}
      onSelectTab={setTab}
      onCollapse={vi.fn()}
      moved={false}
      onReturnToRail={vi.fn()}
      events={events}
      sessionStartedAt={STARTED_AT}
      checklist={null}
      profileName={null}
      scripts={[]}
      sessionId="s1"
      onToggleChecklistItem={vi.fn()}
      onAddChecklistItem={vi.fn()}
    />
  );
}

/**
 * The layout defect these guard: the streaming answer used to render inside
 * the composer, which lives in the footer. The footer never shrinks and the
 * body can shrink to nothing, so a long answer pushed the composer to the top
 * of the window and the thread out of existence. jsdom measures no pixels;
 * what it can prove is the containment that makes the pixels come out right —
 * the answer is a child of the scroll container, never of the footer.
 */
describe("Panel — the in-flight exchange", () => {
  const LONG_ANSWER = "A line of the answer. ".repeat(200).trim();

  it("streams the answer inside the thread's scroll container, never inside the footer", async () => {
    const user = userEvent.setup();
    installPanelApi({ askEvents: [{ type: "text-delta", text: LONG_ANSWER }] });
    await renderPanel({ events: [] });

    await user.type(screen.getByPlaceholderText(t.composerPlaceholder), "Explain this{Enter}");

    const thread = await screen.findByTestId("thread-view");
    await waitFor(() => expect(thread).toHaveTextContent("A line of the answer."));
    expect(screen.getByTestId("panel-footer")).not.toHaveTextContent("A line of the answer.");
    // The question is in the same row as its answer, not in the footer either.
    expect(within(thread).getByText("Explain this")).toBeInTheDocument();
  });

  it("switches to the Thread tab when an ask starts from another tab", async () => {
    const user = userEvent.setup();
    installPanelApi({ askEvents: [{ type: "text-delta", text: "Streaming…" }] });
    await renderPanel({ events: [], initialTab: "answers" });
    expect(screen.getByRole("tab", { name: new RegExp(`^${t.answers}`) })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.type(screen.getByPlaceholderText(t.composerPlaceholder), "Where am I?{Enter}");

    await waitFor(() =>
      expect(screen.getByRole("tab", { name: t.thread })).toHaveAttribute("aria-selected", "true"),
    );
    expect(await screen.findByTestId("thread-view")).toHaveTextContent("Streaming…");
  });

  it("keeps a finished answer on screen until its durable event lands, then shows exactly one copy", async () => {
    const user = userEvent.setup();
    installPanelApi({
      askEvents: [{ type: "done", model: "gemini-2.5-flash", text: "Four.", finishReason: "stop" }],
    });
    const handle: { setEvents?: (events: SessionEvent[]) => void } = {};
    renderWithProviders(<LiveEventsHarness handle={handle} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await user.type(screen.getByPlaceholderText(t.composerPlaceholder), "2 + 2?{Enter}");
    await waitFor(() => expect(screen.getAllByText("Four.")).toHaveLength(1));

    // Main emits `done` before it writes the event. Nothing has landed yet,
    // and the answer must not blink out in the gap.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getAllByText("Four.")).toHaveLength(1);

    // The durable event arrives: the provisional row yields to it, and there
    // is never a frame with two copies or with none. `askId` matches the
    // fake API's own convention (`fake-ask-1`, the first `ask.ask()` call) —
    // the landed check matches by it when both sides have one.
    act(() =>
      handle.setEvents?.([
        {
          t: Date.now() + 1,
          kind: "ask",
          question: "2 + 2?",
          answer: "Four.",
          mode: "general",
          askId: "fake-ask-1",
        },
      ]),
    );
    expect(screen.getAllByText("Four.")).toHaveLength(1);
    // Only the durable row carries a source badge; its presence proves the
    // copy on screen is the log's, not the composer's.
    expect(screen.getByRole("list", { name: messages.en.thread.sourcesLabel })).toBeInTheDocument();
  });
});

describe("Panel — header", () => {
  it("renders the three tabs the spec names, with Thread selected", async () => {
    installPanelApi();
    await renderPanel();

    expect(screen.getByRole("tab", { name: new RegExp(`^${t.answers}`) })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: t.thread })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("counts the ask events on the Answers tab", async () => {
    installPanelApi();
    await renderPanel();

    expect(screen.getByTestId("panel-badge-answers")).toHaveTextContent("2");
  });

  it("reads done over total on the Checklist tab", async () => {
    installPanelApi();
    await renderPanel({ checklist: checklistOf(1, 4) });

    expect(screen.getByTestId("panel-badge-checklist")).toHaveTextContent("1/4");
  });

  it("shows no checklist badge while the session's checklist is unknown", async () => {
    installPanelApi();
    await renderPanel({ checklist: null });

    expect(screen.queryByTestId("panel-badge-checklist")).not.toBeInTheDocument();
  });

  it("shows five tabs with Script between Checklist and Recaps, badged with the script count", async () => {
    installPanelApi();
    await renderPanel();

    const names = screen.getAllByRole("tab").map((tab) => tab.textContent ?? "");
    expect(names).toHaveLength(5);
    [t.answers, t.thread, t.checklist, t.script, t.recaps].forEach((label, index) =>
      expect(names[index]).toContain(label),
    );
    expect(screen.getByTestId("panel-badge-script")).toHaveTextContent("2");
  });

  it("renders the Script tab's body and keeps the composer when Script is selected", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.script}`) }));

    expect(screen.getByTestId("script-tab")).toBeInTheDocument();
    const footer = screen.getByTestId("panel-footer");
    expect(within(footer).getByPlaceholderText(t.composerPlaceholder)).toBeVisible();
    expect(within(footer).queryByTestId("add-reminder")).not.toBeInTheDocument();
  });

  it("keeps the script's scroll position and text size after a visit to another tab", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();
    const scriptTab = () => screen.getByRole("tab", { name: new RegExp(`^${t.script}`) });

    await user.click(scriptTab());
    await user.click(screen.getByTestId("script-size"));
    const pane = screen.getByTestId("script-pane");
    pane.scrollTop = 240;
    pane.dispatchEvent(new Event("scroll"));

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.thread}`) }));
    expect(screen.getByTestId("script-tab")).not.toBeVisible();
    // Chromium drops a scroll container's offset under display: none; jsdom does not, so do it by hand.
    pane.scrollTop = 0;
    await user.click(scriptTab());

    expect(screen.getByTestId("script-pane")).toHaveAttribute("data-size", "l");
    expect(screen.getByTestId("script-pane").scrollTop).toBe(240);
  });

  it("has a Recaps tab, badged with the recap count", async () => {
    installPanelApi();
    await renderPanel({
      events: [
        ...EVENTS,
        {
          t: 200_000,
          kind: "recap",
          recapId: "r1",
          coverageStartMs: 0,
          coverageEndMs: 200_000,
          text: "## Summary\nA recap.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
      ],
    });

    expect(screen.getByTestId("panel-tab-recaps")).toBeInTheDocument();
    expect(screen.getByTestId("panel-badge-recaps")).toHaveTextContent("1");
  });

  it("offers the drag handle and the collapse button", async () => {
    const user = userEvent.setup();
    const onCollapse = vi.fn();
    installPanelApi();
    await renderPanel({ onCollapse });

    expect(screen.getByTestId("panel-drag-handle")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.collapse }));

    expect(onCollapse).toHaveBeenCalledTimes(1);
  });
});

describe("Panel — body", () => {
  it("shows the live thread on the Thread tab", async () => {
    installPanelApi({ threadEvents: EVENTS });
    await renderPanel();

    expect(screen.getByTestId("thread-view")).toHaveTextContent("what is D22?");
    expect(screen.getByTestId("engine-status")).toBeInTheDocument();
  });

  /**
   * The tab's label is a product name now, not a description of its contents,
   * so it is pinned literally here. Every other assertion in this file reads
   * the label through `t.answers` and would follow a rename silently — which
   * is exactly how the Playwright spec that matches the tab by name got left
   * behind the last time this string changed.
   */
  it("names the answers tab after the mascot", async () => {
    installPanelApi();
    await renderPanel();

    expect(screen.getByRole("tab", { name: /^Ask Yui/ })).toBeInTheDocument();
  });

  it("gives every tab an icon", async () => {
    installPanelApi();
    await renderPanel();

    for (const tab of ["answers", "thread", "checklist", "script", "recaps"]) {
      expect(screen.getByTestId(`panel-tab-${tab}`).querySelector("svg")).not.toBeNull();
    }
  });

  it("draws the Answers tab's own content", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.answers}`) }));

    expect(screen.getByRole("tab", { name: new RegExp(`^${t.answers}`) })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getAllByTestId("answers-row")).toHaveLength(2);
    expect(screen.queryByTestId("thread-view")).not.toBeInTheDocument();
  });

  it("draws the Checklist view on the Checklist tab", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel({ checklist: checklistOf(1, 4) });

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) }));

    expect(screen.getByTestId("checklist-tab")).toBeInTheDocument();
    expect(screen.getAllByTestId("checklist-row")).toHaveLength(4);
    expect(screen.queryByTestId("thread-view")).not.toBeInTheDocument();
  });
});

describe("Panel — placement and exposure", () => {
  it("offers no Return beside rail while the panel sits beside the rail", async () => {
    installPanelApi();
    await renderPanel({ moved: false });

    expect(screen.queryByTestId("panel-return-to-rail")).not.toBeInTheDocument();
  });

  it("offers Return beside rail once the panel was moved by hand, and asks for it when pressed", async () => {
    const user = userEvent.setup();
    installPanelApi();
    const onReturnToRail = vi.fn();
    await renderPanel({ moved: true, onReturnToRail });

    await user.click(screen.getByRole("button", { name: t.returnBesideRail }));

    expect(onReturnToRail).toHaveBeenCalledTimes(1);
  });

  /** ADR-0066: the header always says whether a share can see the panel, in both states. */
  it("says it is hidden from screen share while protected", async () => {
    installPanelApi();
    await renderPanel({ captureVisible: false });

    const indicator = within(screen.getByTestId("panel")).getByTestId("share-visibility");
    expect(indicator).toHaveAttribute("data-share", "hidden");
    expect(indicator).toHaveTextContent(messages.en.shareVisibility.hiddenShort);
    expect(screen.getByTestId("panel")).toHaveAttribute("data-protection", "hidden");
    expect(screen.queryByTestId("share-visible-strip")).not.toBeInTheDocument();
  });

  it("says visible, with the strip and the solid material, while visible in screen share", async () => {
    installPanelApi({ captureVisible: true });
    await renderPanel({ captureVisible: true });

    // The strip says it, once: the header chip steps aside while visible.
    expect(within(screen.getByTestId("panel")).queryByTestId("share-visibility")).toBeNull();
    expect(screen.getByTestId("share-visible-strip")).toHaveTextContent(
      messages.en.shareVisibility.visible,
    );
    expect(screen.getByTestId("share-visible-strip")).toHaveTextContent(
      messages.en.shareVisibility.stripPanel,
    );
    expect(screen.getByTestId("panel")).toHaveAttribute("data-protection", "visible");
  });

  it("offers no way to change the mode: only Settings does", async () => {
    installPanelApi();
    await renderPanel({ captureVisible: false });

    const indicator = within(screen.getByTestId("panel")).getByTestId("share-visibility");
    expect(indicator.tagName).not.toBe("BUTTON");
    expect(within(indicator).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("Panel — composer", () => {
  it("puts a submitted question in the thread immediately while the composer processes it", async () => {
    const user = userEvent.setup();
    installPanelApi({ askEvents: [] });
    await renderPanel({ events: [] });

    const composer = screen.getByPlaceholderText(t.composerPlaceholder);
    await user.type(composer, "What did we agree?");
    await user.click(
      within(screen.getByTestId("panel-footer")).getByRole("button", { name: "Ask" }),
    );

    expect(await screen.findByText("What did we agree?")).toBeInTheDocument();
    // The composer stays quiet while asking (composer cleanup plan, PR 1):
    // same placeholder, just disabled — the in-flight status is the thread's
    // pending row now.
    expect(screen.getByPlaceholderText(t.composerPlaceholder)).toBeDisabled();
  });

  it("is the existing AskPanel, asking with the panel's own placeholder", async () => {
    const user = userEvent.setup();
    const state = installPanelApi();
    await renderPanel();

    const composer = screen.getByPlaceholderText(t.composerPlaceholder);
    await user.type(composer, "what did they just say?");
    await user.click(
      within(screen.getByTestId("panel-footer")).getByRole("button", { name: "Ask" }),
    );

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.question).toBe("what did they just say?");
  });

  it("captures the screen and starts a Vision Ask from the composer's Analyze screen button", async () => {
    const user = userEvent.setup();
    const state = installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("button", { name: askT.analyzeScreen }));

    await waitFor(() => expect(state.captureScreenshotForAskCalls).toBe(1));
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]?.imageRef).toBe("screenshots/ask-capture.png");
    expect(state.threadEvents).toHaveLength(0);
  });

  /**
   * The panel window is shown without focus (spec "Focus": the panel
   * appearing never moves the keyboard away from the call), so its composer
   * must not take it either — the person reaches it by clicking into it.
   */
  it("does not steal focus when the panel first mounts", async () => {
    installPanelApi();
    await renderPanel();

    expect(screen.getByPlaceholderText(t.composerPlaceholder)).not.toHaveFocus();
  });
});

describe("Panel — composer and the Checklist tab", () => {
  it("swaps the composer for the reminder input on the Checklist tab, and back", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) }));

    expect(screen.getByPlaceholderText(messages.en.checklist.addPlaceholder)).toBeVisible();
    expect(screen.getByPlaceholderText(t.composerPlaceholder)).not.toBeVisible();

    await user.click(screen.getByRole("tab", { name: t.thread }));

    expect(screen.queryByPlaceholderText(messages.en.checklist.addPlaceholder)).toBeNull();
    expect(screen.getByPlaceholderText(t.composerPlaceholder)).toBeVisible();
  });

  it("keeps what was typed in the composer while the checklist is open", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();

    await user.type(screen.getByPlaceholderText(t.composerPlaceholder), "half a question");
    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) }));
    await user.click(screen.getByRole("tab", { name: t.thread }));

    expect(screen.getByPlaceholderText(t.composerPlaceholder)).toHaveValue("half a question");
  });

  it("hands a typed reminder to onAddChecklistItem on Enter and clears the input", async () => {
    const user = userEvent.setup();
    const onAddChecklistItem = vi.fn();
    installPanelApi();
    await renderPanel({ initialTab: "checklist", onAddChecklistItem });

    const input = screen.getByPlaceholderText(messages.en.checklist.addPlaceholder);
    await user.type(input, "  Ask about SSO{Enter}");

    expect(onAddChecklistItem).toHaveBeenCalledWith("Ask about SSO");
    expect(input).toHaveValue("");
  });
});

describe("Panel — the askAboutTheCall shortcut", () => {
  it("runs an ask with no typed question against the session's profile when the shortcut broadcasts", async () => {
    const state = installPanelApi({ askEvents: [] });
    await renderPanel();

    act(() => state.emitAskAboutTheCall());

    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({ profileSlug: "acme", question: null });
  });

  /**
   * A held shortcut fires the broadcast repeatedly. Without this guard each
   * press would start a new ask against the same conversation and stack up.
   */
  it("ignores the broadcast while an ask is already streaming, so holding the shortcut cannot queue five of them", async () => {
    const state = installPanelApi({ askEvents: [] });
    await renderPanel();

    act(() => state.emitAskAboutTheCall());
    await waitFor(() => expect(state.askCalls).toHaveLength(1));

    act(() => state.emitAskAboutTheCall());
    act(() => state.emitAskAboutTheCall());

    expect(state.askCalls).toHaveLength(1);
  });

  /**
   * A global shortcut never moves focus — the person asked to be told, not
   * to type. Asserted both before and after the broadcast, so this cannot
   * pass merely because the composer was never focused to begin with.
   */
  it("does not move focus into the composer when the shortcut fires", async () => {
    const state = installPanelApi({ askEvents: [] });
    await renderPanel();

    const composer = screen.getByPlaceholderText(t.composerPlaceholder);
    expect(composer).not.toHaveFocus();

    act(() => state.emitAskAboutTheCall());
    await waitFor(() => expect(state.askCalls).toHaveLength(1));

    expect(composer).not.toHaveFocus();
  });
});

/**
 * The explain control is threaded from the thread's own row, through
 * `ThreadTab`, to `AskPanel`'s imperative `explain` — the composer's single
 * `useAsk` instance runs it, exactly like any other ask.
 */
describe("Panel — Explain solution", () => {
  it("Explain solution on a thread answer sends an explain action for that askId", async () => {
    const user = userEvent.setup();
    const state = installPanelApi({ askEvents: [] });
    const explainRow: SessionEvent = {
      kind: "ask",
      t: 1,
      question: "q",
      answer: "a",
      askId: "a1",
      evidenceRef: "evidence/a1.json",
      action: "ask",
    };
    await renderPanel({ events: [explainRow] });

    await user.click(
      await screen.findByRole("button", { name: messages.en.thread.explainSolution }),
    );
    await waitFor(() => expect(state.askCalls).toHaveLength(1));
    expect(state.askCalls[0]).toMatchObject({
      action: "explain",
      parentAskId: "a1",
      question: null,
    });
    expect(state.askCalls[0]!.captureCutoff).toBeNull();
  });

  /**
   * A failed explain must be findable on the row it was about — the
   * composer's own generic error banner carries no link back to which
   * answer it was explaining, and this is exactly the case a screen full of
   * older answers makes that ambiguity real.
   */
  it("shows the specific failure message on the parent row when Explain fails, and clears it when a new ask starts", async () => {
    const user = userEvent.setup();
    // The specific message (what `SCREENSHOT_UNAVAILABLE` actually reads) is
    // what must reach the row — the vague `thread.explainUnavailable` is
    // only a fallback for a failure that carries no message at all.
    const specificMessage =
      "The original screenshot is no longer available, so this explanation cannot see what the original answer saw.";
    const state = installPanelApi({ askEvents: [{ type: "error", message: specificMessage }] });
    const explainRow: SessionEvent = {
      kind: "ask",
      t: 1,
      question: "q",
      answer: "a",
      askId: "a1",
      evidenceRef: "evidence/a1.json",
      action: "ask",
    };
    await renderPanel({ events: [explainRow] });

    await user.click(
      await screen.findByRole("button", { name: messages.en.thread.explainSolution }),
    );
    await waitFor(() => expect(state.askCalls).toHaveLength(1));

    const thread = await screen.findByTestId("thread-view");
    await waitFor(() => expect(within(thread).getByText(specificMessage)).toBeInTheDocument());
    expect(within(thread).queryByText(messages.en.thread.explainUnavailable)).toBeNull();
    // Still shown only under its own row, and the control is gone rather
    // than inviting a click on a request that just failed.
    expect(screen.queryByRole("button", { name: messages.en.thread.explainSolution })).toBeNull();

    // A new ask starting (any ask, not necessarily another explain) clears
    // the stale failure — the row's state must not lie once something else
    // is in flight.
    await user.type(screen.getByPlaceholderText(t.composerPlaceholder), "2 + 2?{Enter}");
    await waitFor(() =>
      expect(within(thread).queryByText(specificMessage)).not.toBeInTheDocument(),
    );
  });

  it("falls back to the generic explainUnavailable message when the failure carries none", async () => {
    const user = userEvent.setup();
    const state = installPanelApi({ askEvents: [{ type: "error", message: "" }] });
    const explainRow: SessionEvent = {
      kind: "ask",
      t: 1,
      question: "q",
      answer: "a",
      askId: "a1",
      evidenceRef: "evidence/a1.json",
      action: "ask",
    };
    await renderPanel({ events: [explainRow] });

    await user.click(
      await screen.findByRole("button", { name: messages.en.thread.explainSolution }),
    );
    await waitFor(() => expect(state.askCalls).toHaveLength(1));

    const thread = await screen.findByTestId("thread-view");
    await waitFor(() =>
      expect(within(thread).getByText(messages.en.thread.explainUnavailable)).toBeInTheDocument(),
    );
  });
});
