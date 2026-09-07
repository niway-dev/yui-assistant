import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { BaseApp } from "@renderer/features/base/base-app";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SessionSurface } from "./session-surface";

const t = messages.en.widget;

// The surface mounts `useSessionCapture`, which drives the engine singleton.
// `act` because this hook runs before Testing Library's own cleanup: the
// surface is still mounted, and stopping the engine is a store update it
// re-renders from.
afterEach(() => {
  vi.restoreAllMocks();
  act(() => captureEngine.stop());
});

/** Renders the surface with a live session and lets its asynchronous reads settle. */
async function renderSurface(
  overrides: Parameters<typeof installFakeApi>[0] = {},
): Promise<ReturnType<typeof installFakeApi>> {
  vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
  const state = installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "acme" },
    profiles: [{ name: "Acme" }],
    ...overrides,
  });
  renderWithProviders(<SessionSurface />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return state;
}

/**
 * The widget's own control, by name.
 *
 * The panel below it deliberately repeats three of the widget's names — its
 * collapse button is "Hide the panel", its composer's submit is "Ask" and its
 * footer carries a "Capture" — so an unscoped `getByRole` in this window is
 * ambiguous by design. Each of these tests is about the widget's copy of the
 * control, so each one says so.
 */
function widgetButton(name: string): HTMLElement {
  return within(screen.getByTestId("widget")).getByRole("button", { name });
}

/**
 * The session surface is wiring, so these are wiring tests: each control has
 * to reach the one real thing behind it (spec "The session surface"). The
 * widget's own rendering is covered in `features/widget/widget.test.tsx`.
 */
describe("SessionSurface", () => {
  it("renders the widget over the panel", async () => {
    await renderSurface();

    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "collapsed");
    const slot = screen.getByTestId("panel-slot");
    expect(slot).not.toHaveAttribute("hidden");
    expect(within(slot).getByTestId("panel")).toBeInTheDocument();
  });

  it("reports the widget state to main when the widget is expanded", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.expand));

    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "expanded");
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "expanded", panel: true }));
  });

  it("hides the panel slot, and tells main, when the panel toggle is pressed", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(widgetButton(t.hidePanel));

    expect(screen.getByTestId("panel-slot")).toHaveAttribute("hidden");
    await waitFor(() =>
      expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", panel: false }),
    );
  });

  it("brings the panel back, and puts the caret in its composer, when Ask is pressed", async () => {
    const user = userEvent.setup();
    await renderSurface();

    await user.click(widgetButton(t.hidePanel));
    await user.click(widgetButton(t.ask));

    expect(screen.getByTestId("panel-slot")).not.toHaveAttribute("hidden");
    expect(screen.getByPlaceholderText(messages.en.panel.composerPlaceholder)).toHaveFocus();
  });

  it("hides the panel from the panel's own collapse button", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

    await user.click(
      within(screen.getByTestId("panel")).getByRole("button", { name: messages.en.panel.collapse }),
    );

    expect(screen.getByTestId("panel-slot")).toHaveAttribute("hidden");
    await waitFor(() =>
      expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", panel: false }),
    );
  });

  it("feeds the panel the session's own start time and checklist counts", async () => {
    await renderSurface({ profiles: [{ name: "Acme", checklistText: "- one\n- two\n- three\n" }] });

    expect(screen.getByTestId("panel-session-started")).toBeInTheDocument();
    expect(await screen.findByTestId("panel-badge-checklist")).toHaveTextContent("0/3");
  });

  it("captures a screenshot from the widget's Capture", async () => {
    const user = userEvent.setup();
    const state = await renderSurface();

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

    await user.click(widgetButton(t.stop));

    await waitFor(() => expect(state.sessionCloseCalls).toBe(1));
  });

  it("counts queued plus in-flight segments as the work Stop would discard", async () => {
    await renderSurface({ transcriptionState: { queueDepth: 2, inFlight: true } });

    expect(widgetButton("Stop (3 processing)")).toBeInTheDocument();
    expect(screen.getByText(t.stopWarning)).toBeInTheDocument();
  });

  it("shows the bound togglePanel accelerator, not a hardcoded one", async () => {
    const user = userEvent.setup();
    await renderSurface();

    await user.click(widgetButton(t.expand));

    // Cmd+Shift+backslash, not the spec's original Cmd+backslash:
    // `toggleVisibility` has held that one since Phase 3 and two actions
    // cannot share an accelerator (see shortcuts.test.ts's collision guard).
    expect(screen.getByText("Ctrl/⌘ + ⇧ + \\")).toBeInTheDocument();
  });
});

/**
 * There is one current session and two windows that read it, so both have to
 * read the same one — the guarantee `session-shared-state.test.tsx` held while
 * the base app still had a Start button of its own. Deleting the old shell did
 * not retire that guarantee; it moved it onto a real window boundary.
 *
 * Two `renderWithProviders` calls, deliberately: each gets its own
 * `SessionProvider`, exactly as the two windows do. Nothing is shared between
 * them but `window.api`'s `session:changed` broadcast — the channel
 * `session.ipc.ts` publishes on — so this fails the moment the session surface
 * learns about a session through anything else.
 */
describe("a session started from the base app", () => {
  it("reaches the session surface through the session:changed broadcast", async () => {
    const engineStart = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Acme" }] });

    const base = renderWithProviders(<BaseApp onReplayOnboarding={() => {}} />);
    const surface = renderWithProviders(<SessionSurface />);

    // The session window is already up — it is created at boot and stays
    // mounted — with nothing to report yet: no session, so no start time.
    await waitFor(() =>
      expect(within(surface.container).queryByTestId("panel-session-started")).toBeNull(),
    );

    const startButton = await within(base.container).findByRole("button", {
      name: messages.en.home.start,
    });
    await waitFor(() => expect(startButton).not.toBeDisabled());
    await user.click(startButton);

    // Home is what started it…
    await waitFor(() => expect(state.sessionStartCalls).toEqual(["acme"]));
    // …and the session surface, from its own provider, both renders that
    // session's own start time and takes ownership of capture for it.
    expect(await within(surface.container).findByTestId("panel-session-started")).toBeVisible();
    await waitFor(() => expect(engineStart).toHaveBeenCalled());
  });
});
