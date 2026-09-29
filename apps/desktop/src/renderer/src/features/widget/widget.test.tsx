import { act, cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { Widget, type WidgetProps } from "./widget";

/** `renderWithProviders` always renders in `en` — read the copy through the same
 * catalog the component does, so a wording change cannot leave a stale test passing. */
const t = messages.en.widget;

/** `deriveProfileSlug("Acme — renewal call")` — the fake seeds profiles by name only. */
const PROFILE_SLUG = "acme-renewal-call";

const DISPLAY = {
  id: "7",
  label: "Display 2 — Dell U2723",
  isPrimary: false,
  width: 2560,
  height: 1440,
};

/** Every callback is a spy, so "every callback fires" is one assertion per control. */
function widgetProps(overrides: Partial<WidgetProps> = {}): WidgetProps {
  return {
    state: "collapsed",
    onToggleState: vi.fn(),
    paused: false,
    onPause: vi.fn(),
    onResume: vi.fn(),
    onStop: vi.fn(),
    elapsed: "10:04",
    processing: 0,
    panelVisible: true,
    onTogglePanel: vi.fn(),
    panelShortcut: "Ctrl/⌘ + \\",
    onCapture: vi.fn(),
    onOpenProfile: vi.fn(),
    ...overrides,
  };
}

/** The session the widget reads its profile, channel mode and display from. */
function installSessionApi(audioMode: "both" | "microphone" | "system" = "both") {
  return installFakeApi({
    displays: [DISPLAY],
    profiles: [
      {
        name: "Acme — renewal call",
        notes: [
          { filename: "notes-1.md", content: "a" },
          { filename: "notes-2.md", content: "b" },
        ],
        checklistText: "- Ask about budget\n- Confirm timeline\n\n",
      },
    ],
    currentSession: {
      sessionId: "s1",
      profileSlug: PROFILE_SLUG,
      settings: {
        audioMode,
        captureDisplayId: DISPLAY.id,
        transcriptionMode: "local-parakeet",
        reasoningMode: "gemini",
      },
    },
  });
}

/**
 * Renders the widget and lets its own asynchronous reads — the current
 * session, the profile summary, the display list — settle inside `act`, so a
 * synchronous assertion below is never racing a state update that lands after
 * the test has finished.
 */
async function renderWidget(props: WidgetProps): Promise<void> {
  renderWithProviders(<Widget {...props} />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

// `useCapture` binds to the engine singleton, which outlives the component.
// Wrapped in `act` because this hook runs before Testing Library's own
// cleanup: the widget is still mounted, and stopping the engine is a store
// update it re-renders from.
afterEach(() => act(() => captureEngine.stop()));

describe("Widget — collapsed", () => {
  it("shows exactly the bar's controls", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByTestId("widget-drag-handle")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.pause })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.stop })).toBeInTheDocument();
    expect(screen.getByTestId("widget-timer")).toHaveTextContent("10:04");
    expect(screen.getByRole("button", { name: t.capture })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.hidePanel })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.expand })).toBeInTheDocument();
  });

  it("shows none of the expanded rows", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    // Waited out, not merely queried once: the profile name is the one piece
    // that arrives asynchronously, so this proves the bar stays a bar after
    // the data the expanded card would show has actually landed.
    await expect(screen.findByText("Acme — renewal call")).rejects.toThrow();

    expect(screen.queryByRole("button", { name: t.openProfile })).not.toBeInTheDocument();
    expect(screen.queryByText("2 documents · 2 items")).not.toBeInTheDocument();
    expect(screen.queryByText(t.channelsBoth)).not.toBeInTheDocument();
    expect(screen.queryByText(t.display)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("meter")).toHaveLength(0);
  });
});

describe("Widget — expanded", () => {
  it("shows the profile block with its name, summary and open button", async () => {
    installSessionApi();
    const props = widgetProps({ state: "expanded" });
    await renderWidget(props);

    expect(await screen.findByText("Acme — renewal call")).toBeInTheDocument();
    expect(await screen.findByText("2 documents · 2 items")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.openProfile })).toBeInTheDocument();
  });

  it("shows the timer with the session's channel mode", async () => {
    installSessionApi("microphone");
    await renderWidget(widgetProps({ state: "expanded" }));

    const timer = screen.getByTestId("widget-timer");
    expect(timer).toHaveTextContent("10:04");
    await within(timer).findByText(t.channelsMic);
  });

  it("shows the ME and CALL meters", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "expanded" }));

    expect(screen.getByRole("meter", { name: t.me })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: t.call })).toBeInTheDocument();
  });

  it("shows the display being captured", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "expanded" }));

    expect(screen.getByText(t.display)).toBeInTheDocument();
    expect(await screen.findByText(DISPLAY.label)).toBeInTheDocument();
  });

  it("shows Capture and the hide-panel button with its shortcut", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "expanded" }));

    expect(screen.getByRole("button", { name: t.capture })).toBeInTheDocument();

    const panelToggle = screen.getByRole("button", { name: t.hidePanel });
    expect(within(panelToggle).getByText("Ctrl/⌘ + \\")).toBeInTheDocument();
  });

  it("offers Show the panel while the panel is hidden", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "expanded", panelVisible: false }));

    expect(screen.getByRole("button", { name: t.showPanel })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.hidePanel })).not.toBeInTheDocument();
  });
});

/**
 * Ask left the widget together with the panel: the composer lives in the
 * panel's own window now, and a button here could neither reach it nor focus
 * it across an OS window boundary (spec "Widget — collapsed", "Widget —
 * expanded").
 */
describe("Widget — Ask is gone", () => {
  it("has no Ask button in either state — the composer's Ask is the only one", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed" }));

    expect(screen.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();

    cleanup();
    await renderWidget(widgetProps({ state: "expanded" }));

    expect(screen.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();
  });
});

describe("Widget — pause and stop", () => {
  it("offers Pause, and only Pause, while running", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    expect(screen.queryByRole("button", { name: t.resume })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.pause }));

    expect(props.onPause).toHaveBeenCalledTimes(1);
    expect(props.onResume).not.toHaveBeenCalled();
  });

  it("offers Resume, and only Resume, while paused", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps({ paused: true });
    await renderWidget(props);

    expect(screen.queryByRole("button", { name: t.pause })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.resume }));

    expect(props.onResume).toHaveBeenCalledTimes(1);
    expect(props.onPause).not.toHaveBeenCalled();
  });

  it("shows the widget as paused", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ paused: true }));

    expect(screen.getByText(t.paused)).toBeInTheDocument();
  });

  /**
   * Collapsed, the count is all that fits: the sentence is a second line, and
   * a second line does not fit a 52px window — it grew the bar past its own
   * bounds and came out clipped. Stop's accessible name still carries the
   * whole thing, on both states.
   */
  it("reads the pending count on Stop, without the sentence that will not fit", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ processing: 3 }));

    const stop = screen.getByRole("button", { name: "Stop (3 processing)" });
    expect(stop).toBeInTheDocument();
    expect(stop).toHaveTextContent("3");
    expect(screen.queryByText(t.stopWarning)).not.toBeInTheDocument();
  });

  /** Expanded has the room, so it says it in words. */
  it("warns what closing discards, in full, once expanded", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "expanded", processing: 3 }));

    expect(screen.getByText(t.stopWarning)).toBeInTheDocument();
  });

  it("shows no count and no warning when nothing is processing", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByRole("button", { name: t.stop })).not.toHaveTextContent(/\d/);
    expect(screen.queryByText(t.stopWarning)).not.toBeInTheDocument();
  });
});

describe("Widget — callbacks", () => {
  it("fires every collapsed control's callback", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: t.stop }));
    await user.click(screen.getByRole("button", { name: t.capture }));
    await user.click(screen.getByRole("button", { name: t.hidePanel }));
    await user.click(screen.getByRole("button", { name: t.expand }));

    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(props.onCapture).toHaveBeenCalledTimes(1);
    expect(props.onTogglePanel).toHaveBeenCalledTimes(1);
    expect(props.onToggleState).toHaveBeenCalledTimes(1);
  });

  it("fires every expanded control's callback", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps({ state: "expanded" });
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: t.pause }));
    await user.click(screen.getByRole("button", { name: t.stop }));
    await user.click(await screen.findByRole("button", { name: t.openProfile }));
    await user.click(screen.getByRole("button", { name: t.capture }));
    await user.click(screen.getByRole("button", { name: t.hidePanel }));
    await user.click(screen.getByRole("button", { name: t.collapse }));

    expect(props.onPause).toHaveBeenCalledTimes(1);
    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(props.onOpenProfile).toHaveBeenCalledTimes(1);
    expect(props.onCapture).toHaveBeenCalledTimes(1);
    expect(props.onTogglePanel).toHaveBeenCalledTimes(1);
    expect(props.onToggleState).toHaveBeenCalledTimes(1);
  });
});

/**
 * The widget window is the doc's 52px bar and nothing else, so it cannot hold
 * the banner the other two surfaces render across their bottom edge
 * (`app.module.css`). It carries the same two states on its own shell instead
 * — which is what keeps ADR-0008's promise intact on the surface a demo
 * recording is most likely to be pointed at.
 */
describe("Widget — what the window is exposing", () => {
  it("shows no badge when neither override is on", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.queryByTestId("widget-exposure")).not.toBeInTheDocument();
  });

  it.each(["collapsed", "expanded"] as const)(
    "marks %s as capture-visible while content protection is suspended",
    async (state) => {
      installSessionApi();
      await renderWidget(
        widgetProps({ state, exposure: { captureVisible: true, clickThrough: false } }),
      );

      expect(screen.getByTestId("widget-exposure")).toHaveAttribute(
        "data-exposure",
        "capture-visible",
      );
    },
  );

  it("marks click-through when only that is on", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ exposure: { captureVisible: false, clickThrough: true } }));

    expect(screen.getByTestId("widget-exposure")).toHaveAttribute("data-exposure", "click-through");
  });

  /**
   * Both can be true at once. Capture-visible wins: one says who can see this
   * window and the other says where clicks land, and only the first is a
   * privacy statement — so it is the one that must never be the state hidden
   * behind the other.
   */
  it("shows capture-visible over click-through when both are on", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ exposure: { captureVisible: true, clickThrough: true } }));

    expect(screen.getByTestId("widget-exposure")).toHaveAttribute(
      "data-exposure",
      "capture-visible",
    );
  });
});
