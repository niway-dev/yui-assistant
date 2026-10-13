import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import type { TranscriptionHealth } from "@shared/types";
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

    // Two places say "Paused" now — the timer's own tag and Yui's status
    // label (`Widget — Yui's status` covers the latter directly) — so this
    // scopes to the timer, which is what the test originally meant.
    expect(within(screen.getByTestId("widget-timer")).getByText(t.paused)).toBeInTheDocument();
  });

  /**
   * The count used to also ride inline on Stop itself while collapsed. That
   * bare number is gone now — Yui's status label carries the context instead
   * (spec "Yui becomes the session's status indicator") — but Stop's
   * accessible name still says in full what pressing it would discard.
   */
  it("keeps the pending-count wording on Stop's name, with no visible number on the button", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ processing: 3 }));

    const stop = screen.getByRole("button", { name: "Stop (3 processing)" });
    expect(stop).toBeInTheDocument();
    expect(stop).not.toHaveTextContent(/\d/);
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

/**
 * Yui replaces the bare pending count as the bar's status indicator (spec
 * "Yui becomes the session's status indicator"). Deriving the right status
 * from `askStatus`/`processing`/`paused` is `session-status.test.ts`'s own
 * job in isolation; these prove the widget actually wires that derivation up
 * and renders it, and that clicking it does what the spec says.
 */
describe("Widget — Yui's status", () => {
  it("shows Listening by default, with no visible number anywhere on the bar", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    const status = screen.getByTestId("widget-status");
    expect(status).toHaveAttribute("data-status", "listening");
    expect(status).toHaveTextContent(t.statusListening);
    expect(screen.queryByText(/^\d+$/)).not.toBeInTheDocument();
  });

  it("shows Paused, reusing the same word the timer's own paused tag uses", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ paused: true }));

    const status = screen.getByTestId("widget-status");
    expect(status).toHaveAttribute("data-status", "paused");
    expect(status).toHaveTextContent(t.paused);
  });

  it("shows Transcribing while segments are queued or in flight, with the count moved to its accessible name", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ processing: 3 }));

    const status = screen.getByTestId("widget-status");
    expect(status).toHaveAttribute("data-status", "transcribing");
    expect(status).toHaveTextContent(t.statusTranscribing);
    // Stop no longer discards them: it waits, bounded, for the last words (spec D10).
    expect(status).toHaveAccessibleName(
      "Transcribing 3 segments — Stop waits up to 3 seconds for them",
    );
  });

  it("shows Thinking once an ask starts streaming, even while segments are also transcribing", async () => {
    const state = installSessionApi();
    await renderWidget(widgetProps({ processing: 2 }));

    act(() => state.emitAskChunk("ask-1", { type: "text-delta", text: "Hi" }));

    const status = screen.getByTestId("widget-status");
    await waitFor(() => expect(status).toHaveAttribute("data-status", "thinking"));
    expect(status).toHaveTextContent(t.statusThinking);
  });

  it("shows Something failed once the ask errors", async () => {
    const state = installSessionApi();
    await renderWidget(widgetProps());

    act(() => state.emitAskChunk("ask-1", { type: "error", message: "boom" }));

    const status = screen.getByTestId("widget-status");
    await waitFor(() => expect(status).toHaveAttribute("data-status", "failed"));
    expect(status).toHaveTextContent(t.statusFailed);
  });

  describe("clicking it", () => {
    it("opens the panel when it is not already visible", async () => {
      const user = userEvent.setup();
      installSessionApi();
      const props = widgetProps({ panelVisible: false });
      await renderWidget(props);

      await user.click(screen.getByTestId("widget-status"));

      expect(props.onTogglePanel).toHaveBeenCalledTimes(1);
    });

    it("does nothing when the panel is already visible", async () => {
      const user = userEvent.setup();
      installSessionApi();
      const props = widgetProps({ panelVisible: true });
      await renderWidget(props);

      await user.click(screen.getByTestId("widget-status"));

      expect(props.onTogglePanel).not.toHaveBeenCalled();
    });
  });

  /**
   * A small harness that keeps `panelVisible` as its own state, flipped by a
   * plain button — so the *same* `Widget` instance receives the new prop,
   * exactly as `WidgetSurface` re-rendering it with main's broadcast would.
   * Remounting a fresh `Widget` per `panelVisible` value would reset its
   * internal ask status along with it, which is not what happens for real.
   */
  function PanelVisibilityHarness(props: Omit<WidgetProps, "panelVisible">) {
    const [panelVisible, setPanelVisible] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setPanelVisible(true)}>
          simulate-panel-shown
        </button>
        <Widget {...props} panelVisible={panelVisible} />
      </>
    );
  }

  it("shows Answer ready once the ask completes, and clears it once the panel is shown", async () => {
    const user = userEvent.setup();
    const state = installSessionApi();
    renderWithProviders(<PanelVisibilityHarness {...widgetProps()} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    act(() =>
      state.emitAskChunk("ask-1", {
        type: "done",
        model: "gemini-2.5-flash",
        text: "42",
        finishReason: "stop",
      }),
    );

    const status = screen.getByTestId("widget-status");
    await waitFor(() => expect(status).toHaveAttribute("data-status", "ready"));
    expect(status).toHaveTextContent(t.statusReady);

    await user.click(screen.getByRole("button", { name: "simulate-panel-shown" }));

    await waitFor(() => expect(status).toHaveAttribute("data-status", "listening"));
  });
});

describe("Widget — transcription health (ADR-0035)", () => {
  const health = (over: Partial<TranscriptionHealth>): TranscriptionHealth => ({
    ...STOPPED_HEALTH,
    channels: { mic: "live", system: "live" },
    ...over,
  });

  it("never says Listening over a down engine", async () => {
    installSessionApi();
    await renderWidget(
      widgetProps({ health: health({ state: "down", reason: "engine-crashed" }) }),
    );

    const status = screen.getByTestId("widget-status");
    expect(status).toHaveAttribute("data-status", "down");
    expect(status).toHaveTextContent(t.statusDown);
    expect(status).not.toHaveTextContent(t.statusListening);
  });

  it("names a lost microphone in the collapsed label", async () => {
    installSessionApi();
    await renderWidget(
      widgetProps({
        health: health({
          state: "degraded",
          reason: "input-lost",
          channels: { mic: "lost", system: "live" },
        }),
      }),
    );

    expect(screen.getByTestId("widget-status")).toHaveTextContent(t.statusMicLost);
  });

  it("explains a down state in plain words, with the one action that fixes it", async () => {
    installSessionApi();
    const onHealthAction = vi.fn();
    const user = userEvent.setup();
    await renderWidget(
      widgetProps({
        state: "expanded",
        health: health({ state: "down", reason: "model-missing", action: "download-model" }),
        onHealthAction,
      }),
    );

    const notice = screen.getByTestId("widget-health");
    expect(notice).toHaveTextContent(messages.en.transcription.reason.modelMissing);
    await user.click(within(notice).getByRole("button", { name: t.healthActionDownload }));
    expect(onHealthAction).toHaveBeenCalledWith("download-model");
  });

  it("says how much audio was missed while degraded", async () => {
    installSessionApi();
    await renderWidget(
      widgetProps({
        state: "expanded",
        health: health({
          state: "degraded",
          reason: "falling-behind",
          lost: { segments: 1, ms: 12_000, lastAt: 1 },
        }),
      }),
    );

    expect(screen.getByTestId("widget-health")).toHaveTextContent("Missed 12 s of audio");
  });

  it("says it is saving the last words after Stop", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ saving: true }));
    expect(screen.getByTestId("widget-status")).toHaveTextContent(t.statusSaving);
  });

  it("shows no notice while live", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "expanded", health: health({ state: "live" }) }));

    expect(screen.queryByTestId("widget-health")).not.toBeInTheDocument();
  });
});
