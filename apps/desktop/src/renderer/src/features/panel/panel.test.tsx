import { useState } from "react";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { SessionEvent } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { Panel, type PanelProps, type PanelTab } from "./panel";

/** `renderWithProviders` always renders in `en` — read the copy through the same
 * catalog the component does, so a wording change cannot leave a stale test passing. */
const t = messages.en.panel;

/** Two asks and one speech turn: the Answers badge counts asks, and only asks. */
const EVENTS: SessionEvent[] = [
  { t: 1_000, kind: "speech", speaker: "them", text: "so tell me about the migration" },
  { t: 25_000, kind: "ask", question: "what is D22?", answer: "the length-based cut" },
  { t: 90_000, kind: "ask", question: "what is D23?", answer: "" },
];

const STARTED_AT = Date.UTC(2026, 8, 6, 14, 32, 0);

type HarnessProps = Partial<Omit<PanelProps, "tab" | "onSelectTab">> & {
  initialTab?: PanelTab;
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
      events={overrides.events ?? EVENTS}
      sessionStartedAt={overrides.sessionStartedAt ?? STARTED_AT}
      checklist={overrides.checklist === undefined ? { done: 0, total: 4 } : overrides.checklist}
    />
  );
}

/** Renders the panel and lets `AskPanel`'s own profile read settle inside `act`. */
async function renderPanel(overrides: HarnessProps = {}): Promise<void> {
  renderWithProviders(<PanelHarness {...overrides} />);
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
    await renderPanel({ checklist: { done: 1, total: 4 } });

    expect(screen.getByTestId("panel-badge-checklist")).toHaveTextContent("1/4");
  });

  it("shows no checklist badge while the profile's checklist is unknown", async () => {
    installPanelApi();
    await renderPanel({ checklist: null });

    expect(screen.queryByTestId("panel-badge-checklist")).not.toBeInTheDocument();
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
    expect(screen.queryByText(t.comingSoon)).not.toBeInTheDocument();
  });

  it("draws the Answers tab's own content, not the coming-soon placeholder", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.answers}`) }));

    expect(screen.getByRole("tab", { name: new RegExp(`^${t.answers}`) })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getAllByTestId("answers-row")).toHaveLength(2);
    expect(screen.queryByText(t.comingSoon)).not.toBeInTheDocument();
    expect(screen.queryByTestId("thread-view")).not.toBeInTheDocument();
  });

  it("draws Checklist the same way", async () => {
    const user = userEvent.setup();
    installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${t.checklist}`) }));

    expect(screen.getByText(t.comingSoon)).toBeInTheDocument();
    expect(screen.queryByTestId("thread-view")).not.toBeInTheDocument();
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
    expect(screen.getByPlaceholderText("Processing your question…")).toBeDisabled();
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

  it("captures the screen and starts a Vision Ask from the composer's Capture button", async () => {
    const user = userEvent.setup();
    const state = installPanelApi();
    await renderPanel();

    await user.click(screen.getByRole("button", { name: t.capture }));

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
