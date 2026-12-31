import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { SESSION_ENDED_CARD_MS } from "@shared/types";
import { BaseApp } from "@renderer/features/base/base-app";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { WidgetSurface } from "./widget-surface";

// These tests are about what each state shows, not the swap's timing
// (`use-shown-rail-state.test.ts`): the rail draws a new state at once here.
vi.mock("@shared/rail-swap", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/rail-swap")>();
  return { RAIL_SWAP: { ...actual.RAIL_SWAP, outMs: 0 } };
});

const t = messages.en.widget;

// The surface mounts `useSessionCapture`, which drives the engine singleton.
// `act` because this hook runs before Testing Library's own cleanup: the
// surface is still mounted, and stopping the engine is a store update it
// re-renders from.
afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    void captureEngine.stop();
  });
});

/** Renders the surface with a live session and lets its asynchronous reads settle. */
async function renderSurface(
  overrides: Parameters<typeof installFakeApi>[0] = {},
): Promise<ReturnType<typeof installFakeApi>> {
  vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
  const state = installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "acme" },
    profiles: [{ name: "Acme" }],
    panelVisible: true,
    ...overrides,
  });
  renderWithProviders(<WidgetSurface />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return state;
}

function widgetButton(name: string): HTMLElement {
  // Ask and the panel toggle carry their shortcut after the name.
  return within(screen.getByTestId("widget")).getByRole("button", {
    name: (accessibleName) => accessibleName === name || accessibleName.startsWith(`${name} `),
  });
}

/**
 * The widget surface is wiring, so these are wiring tests: each control has
 * to reach the one real thing behind it (spec "The widget's controls"). The
 * widget's own rendering is covered in `features/widget/widget.test.tsx`.
 */
describe("WidgetSurface", () => {
  it("renders the widget, and nothing else — the panel is its own window", async () => {
    await renderSurface();

    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "collapsed");
    expect(screen.queryByTestId("panel")).not.toBeInTheDocument();
  });

  it("reports the widget state to main when the widget is expanded", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.expand));

    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "expanded");
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "expanded" }));
  });

  /** A measurement belongs to the state it was taken in: toggling drops the other state's number. */
  it("never carries one state's measured height into the other", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.collapse));

    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "collapsed" }));
  });

  /**
   * The panel is an OS window now, so the toggle does not change anything in
   * this window: it asks main, which answers through the one thing that
   * decides what is on screen.
   */
  it("asks main to toggle the panel window, reporting no layout change of its own", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();
    const layoutsBefore = state.layouts.length;

    await user.click(widgetButton(t.hidePanel));

    await waitFor(() => expect(state.panelCollapseCalls).toBe(1));
    expect(state.layouts).toHaveLength(layoutsBefore);
  });

  it("names what the toggle will do, following main rather than its own belief", async () => {
    const state = await renderSurface();

    expect(widgetButton(t.hidePanel)).toBeInTheDocument();

    act(() => state.emitPanelVisibility(false));

    expect(widgetButton(t.showPanel)).toBeInTheDocument();
    expect(within(screen.getByTestId("widget")).queryByRole("button", { name: t.hidePanel })).toBe(
      null,
    );
  });

  it("captures a screenshot from the widget's Capture", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.capture));

    await waitFor(() => expect(state.captureScreenshotCalls).toBe(1));
  });

  it("shows the base app from the widget's profile chevron, without closing the session", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.expand));
    await waitFor(() => expect(widgetButton(t.openProfile)).toBeInTheDocument());
    await user.click(widgetButton(t.openProfile));

    await waitFor(() => expect(state.showBaseCalls).toBe(1));
    expect(state.sessionCloseCalls).toBe(0);
  });

  it("closes the session from the widget's Stop", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.endSession));
    // End asks first: nothing has closed yet.
    expect(state.sessionCloseCalls).toBe(0);
    await user.click(widgetButton(t.endConfirmAction));

    await waitFor(() => expect(state.sessionCloseCalls).toBe(1));
  });

  it("shows the Session ended card after the session closes, then clears it", async () => {
    const user = userEvent.setup();
    await renderSurface();
    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.endSession));

    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await user.click(widgetButton(t.endConfirmAction));
      await waitFor(() => expect(screen.getByTestId("widget-ended")).toBeInTheDocument());
      expect(screen.getByTestId("widget-ended")).toHaveTextContent(t.endedTitle);

      act(() => {
        vi.advanceTimersByTime(SESSION_ENDED_CARD_MS + 50);
      });
      expect(screen.queryByTestId("widget-ended")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a session that started during the card cancels it", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();
    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.endSession));
    await user.click(widgetButton(t.endConfirmAction));
    await waitFor(() => expect(screen.getByTestId("widget-ended")).toBeInTheDocument());

    await act(async () => {
      await window.api.session.start("acme");
    });

    await waitFor(() => expect(screen.queryByTestId("widget-ended")).not.toBeInTheDocument());
    expect(state.currentSession).not.toBeNull();
  });

  it("counts queued plus in-flight segments as the work Stop would discard", async () => {
    const user = userEvent.setup();
    await renderSurface({ transcriptionState: { queueDepth: 2, inFlight: true } });

    // Expanded, End's accessible name carries the count in full; there is no
    // processing notice any more (it grew and shrank the rail mid-phrase).
    await user.click(widgetButton(t.expand));
    const stop = widgetButton("End session (3 processing)");
    expect(stop).toBeInTheDocument();
    expect(stop).not.toHaveTextContent(/\d/);
  });

  it("shows the bound togglePanel accelerator, not a hardcoded one", async () => {
    const user = userEvent.setup();
    await renderSurface();

    await user.click(widgetButton(t.expand));

    // The test harness seeds "mac" by default (`renderWithProviders`'s own
    // doc comment) — no separator, and CommandOrControl reads as ⌘ alone.
    expect(widgetButton("Hide the panel ⌘\\")).toBeInTheDocument();
  });

  it("shows the bound askAboutTheCall accelerator on Ask, not the mock's", async () => {
    const user = userEvent.setup();
    await renderSurface();

    await user.click(widgetButton(t.expand));

    expect(widgetButton(t.askAboutTheCall)).toHaveTextContent("⌘↩");
  });

  it("runs the ask-about-the-call path from Ask, in both states", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.askAboutTheCall));
    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.askAboutTheCall));

    await waitFor(() => expect(state.askRunAboutTheCallCalls).toBe(2));
  });

  it("asks main for the Checklist tab from the checklist button, slim and expanded", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.checklistOpen));
    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.checklistOpen));

    await waitFor(() => expect(state.showTabCalls).toEqual(["checklist", "checklist"]));
  });

  it("highlights the checklist only while the panel is showing its Checklist tab", async () => {
    const state = await renderSurface();
    const checklist = (): HTMLElement => widgetButton(t.checklistOpen);

    expect(checklist()).not.toHaveAttribute("data-active");

    act(() => state.emitPanelTab("checklist"));
    expect(checklist()).toHaveAttribute("data-active");

    act(() => state.emitPanelVisibility(false));
    expect(checklist()).not.toHaveAttribute("data-active");

    act(() => state.emitPanelVisibility(true));
    act(() => state.emitPanelTab("thread"));
    expect(checklist()).not.toHaveAttribute("data-active");
  });

  it("asks main for the Script tab from the Script button, slim and expanded", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.scriptOpen));
    await user.click(widgetButton(t.expand));
    await user.click(widgetButton(t.scriptOpen));

    await waitFor(() => expect(state.showTabCalls).toEqual(["script", "script"]));
  });

  it("highlights the Script row only while the panel is showing its Script tab", async () => {
    const state = await renderSurface();
    const script = (): HTMLElement => widgetButton(t.scriptOpen);

    expect(script()).not.toHaveAttribute("data-active");

    act(() => state.emitPanelTab("script"));
    expect(script()).toHaveAttribute("data-active");

    act(() => state.emitPanelVisibility(false));
    expect(script()).not.toHaveAttribute("data-active");
  });

  it("counts the checklist from the profile, behind the one seam", async () => {
    await renderSurface({
      profiles: [{ name: "Acme", checklistText: "- one\n- two\n- three\n" }],
    });

    expect(widgetButton(t.checklistOpen)).toHaveTextContent("0/3");
  });

  it("follows main's edge for the rail", async () => {
    const state = await renderSurface({ railSide: "left" });
    expect(screen.getByTestId("widget")).toHaveAttribute("data-side", "left");

    act(() => state.emitRailSide("right"));

    expect(screen.getByTestId("widget")).toHaveAttribute("data-side", "right");
  });

  it("follows a visibility change made in Settings, live, keeping the session", async () => {
    const user = userEvent.setup();
    vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    const state = installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "acme" } });
    renderWithProviders(<WidgetSurface />, undefined, false);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await user.click(widgetButton(t.expand));
    expect(screen.getByTestId("widget")).toHaveAttribute("data-protection", "hidden");

    // Settings, in the main window, goes through the same bridge, and main broadcasts.
    await act(() => window.api.overlay.setCaptureVisible(true));

    expect(screen.getByTestId("widget")).toHaveAttribute("data-protection", "visible");
    expect(screen.getByTestId("share-visible-strip")).toBeInTheDocument();
    expect(state.sessionCloseCalls).toBe(0);
  });

  /**
   * The wiring `use-cutoff-requests.test.ts` cannot prove on its own: that this
   * surface actually mounts it. The Ask composer is in the panel window and
   * blocks on main until this window replies, so a hook nobody mounted would
   * put every Ask of the session behind main's deadline.
   *
   * Capture is mocked out here (`renderSurface` stubs `captureEngine.start`),
   * so the engine holds no run — which is exactly the paused/idle case, and
   * `null` is the right answer to it.
   */
  it("answers main's cutoff request, so an Ask in the panel window is never left waiting", async () => {
    const state = await renderSurface();

    act(() => state.emitCutoffRequest({ requestId: "c1" }));

    await waitFor(() => expect(state.cutoffReplies).toHaveLength(1));
    expect(state.cutoffReplies[0]).toEqual({ requestId: "c1", cutoff: null });
  });
});

/**
 * There is one current session and three windows that read it, so all of them
 * have to read the same one — the guarantee `session-shared-state.test.tsx`
 * held while the base app still had a Start button of its own. Deleting the
 * old shell did not retire that guarantee; it moved it onto a real window
 * boundary.
 *
 * Two `renderWithProviders` calls, deliberately: each gets its own
 * `SessionProvider`, exactly as two windows do. Nothing is shared between
 * them but `window.api`'s `session:changed` broadcast — the channel
 * `session.ipc.ts` publishes on — so this fails the moment the widget surface
 * learns about a session through anything else.
 */
describe("a session started from the base app", () => {
  it("reaches the widget surface through the session:changed broadcast", async () => {
    const engineStart = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Acme" }] });

    const base = renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);
    const surface = renderWithProviders(<WidgetSurface />);

    // The widget window is already up — it is created at boot and stays
    // mounted — with nothing to report yet: no session, so a timer at zero.
    await waitFor(() =>
      expect(within(surface.container).getByTestId("widget-timer")).toHaveTextContent("00:00"),
    );

    const startButton = await within(base.container).findByRole("button", {
      name: messages.en.home.start,
    });
    await waitFor(() => expect(startButton).not.toBeDisabled());
    await user.click(startButton);

    // Home is what started it…
    await waitFor(() => expect(state.sessionStartCalls).toEqual(["acme"]));
    // …and the widget surface, from its own provider, takes ownership of
    // capture for that session.
    await waitFor(() => expect(engineStart).toHaveBeenCalled());
  });

  /** The widget's Retry reaches main's supervisor (ADR-0036), not a new session. */
  it("retries a down engine from the expanded widget", async () => {
    const user = userEvent.setup();
    const state = await renderSurface({
      transcriptionState: {
        status: "error",
        engineRunId: "run",
        health: {
          state: "down",
          since: 1,
          reason: "crash-loop",
          action: "retry-engine",
          channels: { mic: "live", system: "live" },
          lost: { segments: 0, ms: 0, lastAt: null },
          lastSpeechAt: null,
        },
      },
    });
    await user.click(widgetButton(t.expand));
    await waitFor(() => expect(screen.getByTestId("widget-health")).toBeInTheDocument());

    await user.click(widgetButton(t.healthActionRetry));

    expect(state.transcriptionRetryCalls).toBe(1);
  });
});
