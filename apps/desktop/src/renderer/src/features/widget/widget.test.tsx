import { DEFAULT_GEMINI_MODEL_ID } from "@invisible-assistant/overlay-core/reasoning-selection";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import {
  captureEngine,
  type CaptureEngineSnapshot,
} from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import type { TranscriptionHealth } from "@shared/types";
import { Widget, type WidgetProps } from "./widget";
import { CAPTURE_FLASH_MS } from "./use-capture-flash";

// These tests are about what each state shows, not the swap's timing
// (`use-shown-rail-state.test.ts`): the rail draws a new state at once here.
vi.mock("@shared/rail-swap", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/rail-swap")>();
  return { RAIL_SWAP: { ...actual.RAIL_SWAP, outMs: 0 } };
});

/** `renderWithProviders` always renders in `en` — read the copy through the same
 * catalog the component does, so a wording change cannot leave a stale test passing. */
const t = messages.en.widget;

/** Ask and the panel toggle carry their shortcut after the name (no native tooltip holds it). */
function withShortcut(name: string): (accessibleName: string) => boolean {
  return (accessibleName) => accessibleName === name || accessibleName.startsWith(`${name} `);
}
const share = messages.en.shareVisibility;

/** `deriveProfileSlug("Acme — renewal call")` — the fake seeds profiles by name only. */
const PROFILE_SLUG = "acme-renewal-call";

const DISPLAY = {
  id: "7",
  label: "Display 2 — Dell U2723",
  isPrimary: false,
  width: 2560,
  height: 1440,
  name: "Dell U2723",
  scaleFactor: 2,
  internal: false,
};

/** Every callback is a spy, so "every callback fires" is one assertion per control. */
function widgetProps(overrides: Partial<WidgetProps> = {}): WidgetProps {
  return {
    state: "expanded",
    onToggleState: vi.fn(),
    side: "right",
    paused: false,
    micMuted: false,
    onToggleMute: vi.fn(),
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
    onAsk: vi.fn(),
    askShortcut: "Ctrl/⌘ + ⇧ + A",
    checklist: { done: 3, total: 12 },
    checklistActive: false,
    onShowChecklist: vi.fn(),
    scriptActive: false,
    onShowScript: vi.fn(),
    ...overrides,
  };
}

/** The session the widget reads its profile, channel mode and display from. */
function installSessionApi(audioMode: "both" | "microphone" | "system" = "both", kind?: "solo") {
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
    // App-wide, not the profile's (ADR-0090): three scripts against two notes,
    // so a count read from the wrong place shows.
    scripts: ["One", "Two", "Three"].map((title, index) => ({
      filename: `${title}.md`,
      title,
      content: title,
      revision: `r${index}`,
      lastUsedAt: index,
    })),
    currentSession: sessionFor(audioMode, kind),
  });
}

function sessionFor(audioMode: "both" | "microphone" | "system" = "both", kind?: "solo") {
  return {
    sessionId: "s1",
    profileSlug: PROFILE_SLUG,
    settings: {
      audioMode,
      ...(kind ? { kind } : {}),
      captureDisplayId: DISPLAY.id,
      transcriptionMode: "local-parakeet" as const,
      answers: {
        version: 1 as const,
        tier: "BYOK" as const,
        vendor: "GEMINI" as const,
        modelId: "gemini-3.8-flash",
        localModelId: "qwen3.5-4b-instruct",
      },
    },
  };
}

/**
 * Renders the widget and lets its own asynchronous reads — the current
 * session, the profile summary, the display list — settle inside `act`, so a
 * synchronous assertion below is never racing a state update that lands after
 * the test has finished.
 */
/** `captureVisible` seeds the share status the rail reads from `CaptureVisibilityProvider` (ADR-0066). */
async function renderWidget(props: WidgetProps, captureVisible = false): Promise<void> {
  renderWithProviders(<Widget {...props} />, undefined, captureVisible);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

// `useCapture` binds to the engine singleton, which outlives the component.
// Wrapped in `act` because this hook runs before Testing Library's own
// cleanup: the widget is still mounted, and stopping the engine is a store
// update it re-renders from.
afterEach(() => act(() => captureEngine.stop()));

describe("Widget — slim", () => {
  it("shows exactly the slim stack: grip, status glyph, elapsed, meters, checklist, Script, Ask, panel, expand, End", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed" }));

    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "collapsed");
    expect(screen.getByTestId("widget-drag-handle")).toBeInTheDocument();
    expect(screen.getByTestId("widget-status")).toHaveAttribute("data-status", "listening");
    expect(screen.getByTestId("widget-timer")).toHaveTextContent("10:04");
    expect(screen.getByRole("meter", { name: t.me })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: t.call })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.checklistOpen })).toHaveTextContent("3/12");
    expect(screen.getByRole("button", { name: t.scriptOpen })).toHaveTextContent("3");
    expect(
      screen.getByRole("button", { name: withShortcut(t.askAboutTheCall) }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: withShortcut(t.hidePanel) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.expand })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.endSession })).toBeInTheDocument();
  });

  it("shows none of the expanded rows", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed" }));

    // Waited out, not merely queried once: the profile name is the one piece
    // that arrives asynchronously, so this proves the rail stays slim after
    // the data the expanded rail would show has actually landed.
    await expect(screen.findByText("Acme — renewal call")).rejects.toThrow();

    expect(screen.queryByRole("button", { name: t.openProfile })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.pause })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.capture })).not.toBeInTheDocument();
    expect(screen.queryByText(t.screenshotsFrom)).not.toBeInTheDocument();
  });

  it("shows a dash instead of a count when there is no checklist", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed", checklist: { done: 0, total: 0 } }));

    expect(screen.getByRole("button", { name: t.checklistOpen })).toHaveTextContent("—");
  });

  it("names the status in the glyph's own accessible name, since there is no room for a label", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed", paused: true }));

    const glyph = screen.getByTestId("widget-status");
    expect(glyph).toHaveAttribute("data-status", "paused");
    expect(glyph).toHaveAttribute("aria-label", expect.stringContaining(t.paused));
    expect(glyph).not.toHaveAttribute("title");
  });

  it("always shows the share state at the top of the stack: Hidden, then Visible", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed" }));
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "hidden");
    expect(screen.getByTestId("share-visibility")).toHaveTextContent(share.hiddenShort);

    cleanup();
    await renderWidget(widgetProps({ state: "collapsed" }), true);
    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "visible");
    expect(screen.getByTestId("share-visibility")).toHaveTextContent(share.visibleShort);
    expect(screen.getByTestId("widget")).toHaveAttribute("data-protection", "visible");
  });

  it("fires its callbacks", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps({ state: "collapsed" });
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: t.checklistOpen }));
    await user.click(screen.getByRole("button", { name: withShortcut(t.askAboutTheCall) }));
    await user.click(screen.getByRole("button", { name: withShortcut(t.hidePanel) }));
    await user.click(screen.getByRole("button", { name: t.expand }));

    expect(props.onShowChecklist).toHaveBeenCalledTimes(1);
    expect(props.onAsk).toHaveBeenCalledTimes(1);
    expect(props.onTogglePanel).toHaveBeenCalledTimes(1);
    expect(props.onToggleState).toHaveBeenCalledTimes(1);
  });

  it("highlights the checklist button while the panel is on its Checklist tab", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed", checklistActive: true }));

    expect(screen.getByRole("button", { name: t.checklistOpen })).toHaveAttribute("data-active");
  });
});

describe("Widget — slim Script button", () => {
  it("counts scripts, not the profile's notes", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: t.scriptOpen })).toHaveTextContent("3"),
    );
  });

  it("shows a dash when there are no scripts, even with profile notes", async () => {
    installFakeApi({
      displays: [DISPLAY],
      profiles: [
        {
          name: "Acme — renewal call",
          notes: [{ filename: "cv.md", content: "x" }],
          checklistText: "",
        },
      ],
      currentSession: sessionFor(),
    });
    await renderWidget(widgetProps({ state: "collapsed" }));

    expect(screen.getByRole("button", { name: t.scriptOpen })).toHaveTextContent("—");
  });

  it("asks for the Script tab when pressed", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps({ state: "collapsed" });
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: t.scriptOpen }));

    expect(props.onShowScript).toHaveBeenCalledTimes(1);
  });

  it("highlights while the panel is on its Script tab", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed", scriptActive: true }));

    expect(screen.getByRole("button", { name: t.scriptOpen })).toHaveAttribute("data-active");
  });
});

describe("Widget — expanded", () => {
  it("shows the profile block with its name, summary and open button", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(await screen.findByText("Acme — renewal call")).toBeInTheDocument();
    expect(await screen.findByText("2 documents · 2 items")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.openProfile })).toBeInTheDocument();
  });

  it("names the model this session's Asks request first", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(await screen.findByTestId("widget-answer-model")).toHaveTextContent(
      `Answers · ${DEFAULT_GEMINI_MODEL_ID}`,
    );
  });

  it("waits for the profile, then names this Mac for a confidential one", async () => {
    installFakeApi({
      profiles: [{ name: "Acme — renewal call", confidential: true }],
      currentSession: {
        sessionId: "s1",
        profileSlug: PROFILE_SLUG,
        settings: {
          audioMode: "both",
          captureDisplayId: DISPLAY.id,
          transcriptionMode: "local-parakeet",
          answers: {
            version: 1,
            tier: "BYOK",
            vendor: "GEMINI",
            modelId: "gemini-3.8-flash",
            localModelId: "qwen3.5-4b-instruct",
          },
        },
      },
    });
    renderWithProviders(<Widget {...widgetProps()} />);
    // Before the profile snapshot lands there is no model to show: guessing
    // without it would read "Answers · gemini-…" for a confidential profile.
    expect(screen.queryByText(/^Answers · /)).toBeNull();

    expect(await screen.findByTestId("widget-answer-model")).toHaveTextContent(
      /^Answers on this Mac · /,
    );
  });

  it("shows the elapsed time in the header", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByTestId("widget-timer")).toHaveTextContent("10:04");
  });

  it("shows the ME and CALL meters as bar rows", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByRole("meter", { name: t.me })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: t.call })).toBeInTheDocument();
    expect(screen.getByText(t.audio)).toBeInTheDocument();
  });

  it("shows the microphone and screenshot selectors, the display by name", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByText(t.micSelectorLabel)).toBeInTheDocument();
    expect(screen.getByText(t.screenshotsFrom)).toBeInTheDocument();
    // The display by its own name, with its resolution class as a chip (2560×1440 at 2x is 5K).
    const row = screen.getByTestId("widget-display");
    expect(await within(row).findByText(DISPLAY.name)).toBeInTheDocument();
    expect(within(row).getByText("5K")).toBeInTheDocument();
  });

  /** The row never vanishes: with capture not running the mic reads "Off", so nothing below it jumps. */
  it("always shows the microphone row, even when capture is not using the mic", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    const row = screen.getByTestId("widget-mic");
    expect(within(row).getByText(t.micOff)).toBeInTheDocument();
  });

  it("shows Capture, Ask with its configured shortcut, and the panel toggle with its shortcut", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByRole("button", { name: t.capture })).toBeInTheDocument();
    const ask = screen.getByRole("button", { name: withShortcut(t.askAboutTheCall) });
    expect(within(ask).getByText("Ctrl/⌘ + ⇧ + A")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide the panel Ctrl/⌘ + \\" })).toBeInTheDocument();
  });

  it("offers Show the panel while the panel is hidden", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ panelVisible: false }));

    expect(screen.getByRole("button", { name: withShortcut(t.showPanel) })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: withShortcut(t.hidePanel) }),
    ).not.toBeInTheDocument();
  });

  it("collapses to slim from its own button", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: t.collapse }));

    expect(props.onToggleState).toHaveBeenCalledTimes(1);
  });

  it("says the rail is on the left or the right from the panel toggle's icon, without changing its name", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ side: "left" }));

    expect(screen.getByTestId("widget")).toHaveAttribute("data-side", "left");
    expect(screen.getByRole("button", { name: withShortcut(t.hidePanel) })).toBeInTheDocument();
  });
});

describe("Widget — the checklist row", () => {
  it("shows done/total with a progress bar", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    const row = screen.getByTestId("widget-checklist");
    expect(row).toHaveTextContent(t.checklist);
    expect(row).toHaveTextContent("3/12");
  });

  it("says Empty when the checklist has no items", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ checklist: { done: 0, total: 0 } }));

    expect(screen.getByTestId("widget-checklist")).toHaveTextContent(t.checklistEmpty);
  });

  it("shows no count while it is unknown", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ checklist: null }));

    expect(screen.getByTestId("widget-checklist")).not.toHaveTextContent(/\d/);
  });

  it("highlights only while the panel is on its Checklist tab", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ checklistActive: false }));
    expect(screen.getByTestId("widget-checklist")).not.toHaveAttribute("data-active");

    cleanup();
    await renderWidget(widgetProps({ checklistActive: true }));
    expect(screen.getByTestId("widget-checklist")).toHaveAttribute("data-active");
  });

  it("asks for the Checklist tab when pressed", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    await user.click(screen.getByTestId("widget-checklist"));

    expect(props.onShowChecklist).toHaveBeenCalledTimes(1);
  });
});

describe("Widget — the Script row", () => {
  it("shows the label and the script count", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    const row = screen.getByTestId("widget-script");
    expect(row).toHaveTextContent(t.script);
    await waitFor(() => expect(row).toHaveTextContent("3"));
  });

  it("says it is empty when there are no scripts", async () => {
    installFakeApi({
      displays: [DISPLAY],
      profiles: [{ name: "Acme — renewal call", notes: [], checklistText: "" }],
      currentSession: sessionFor(),
    });
    await renderWidget(widgetProps());

    expect(screen.getByTestId("widget-script")).toHaveTextContent(t.scriptEmpty);
  });

  it("highlights only while the panel is on its Script tab", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ scriptActive: false }));
    expect(screen.getByTestId("widget-script")).not.toHaveAttribute("data-active");

    cleanup();
    await renderWidget(widgetProps({ scriptActive: true }));
    expect(screen.getByTestId("widget-script")).toHaveAttribute("data-active");
  });

  it("asks for the Script tab when pressed", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    await user.click(screen.getByTestId("widget-script"));

    expect(props.onShowScript).toHaveBeenCalledTimes(1);
  });
});

describe("Widget — Ask", () => {
  it("runs the ask straight away, in both states", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: withShortcut(t.askAboutTheCall) }));

    expect(props.onAsk).toHaveBeenCalledTimes(1);
  });
});

describe("Widget — Saving audio", () => {
  it("says the call's audio is being saved, in hidden mode as well as visible", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ audioRecording: "recording" }), false);
    const hidden = screen.getByTestId("widget-saving-audio");
    expect(hidden).toHaveTextContent(t.savingAudio);
    expect(hidden).toHaveAttribute("data-state", "recording");
    expect(hidden).not.toHaveAttribute("title");
  });

  it("shows the dot alone in the slim rail, still named for assistive tech", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed", audioRecording: "recording" }), true);
    const dot = screen.getByTestId("widget-saving-audio");
    expect(dot).toHaveAccessibleName(t.savingAudio);
    expect(dot).not.toHaveTextContent(t.savingAudio);
  });

  it("dims while paused instead of disappearing", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ paused: true, audioRecording: "paused" }));
    const indicator = screen.getByTestId("widget-saving-audio");
    expect(indicator).toHaveAttribute("data-state", "paused");
    expect(indicator).toHaveAccessibleName(t.savingAudioPaused);
  });

  it("shows nothing when the session does not save audio", async () => {
    installSessionApi();
    await renderWidget(widgetProps());
    expect(screen.queryByTestId("widget-saving-audio")).not.toBeInTheDocument();
  });

  it("shows the first saved call's note under the controls, with Got it", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const onDismissFirstSaveNote = vi.fn();
    await renderWidget(
      widgetProps({ audioRecording: "recording", firstSaveNote: true, onDismissFirstSaveNote }),
    );

    const note = screen.getByTestId("widget-first-save-note");
    expect(note).toHaveTextContent(
      "Saving audio. Say so to the people on the call if you need to.",
    );
    expect(note).not.toHaveAttribute("title");
    await user.click(within(note).getByRole("button", { name: "Got it" }));
    expect(onDismissFirstSaveNote).toHaveBeenCalledTimes(1);
  });

  it("never shows the note on a call that does not save audio", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ audioRecording: "off", firstSaveNote: true }));
    expect(screen.queryByTestId("widget-first-save-note")).not.toBeInTheDocument();
  });

  it("keeps the slim rail to the red dot: no note there", async () => {
    installSessionApi();
    await renderWidget(
      widgetProps({ state: "collapsed", audioRecording: "recording", firstSaveNote: true }),
    );
    expect(screen.getByTestId("widget-saving-audio")).toBeInTheDocument();
    expect(screen.queryByTestId("widget-first-save-note")).not.toBeInTheDocument();
  });
});

describe("Widget — pause and stop", () => {
  it("keeps Pause outside the chips' wrapping block, so chips never push it off the rail", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ audioRecording: "recording" }));

    const chips = screen.getByTestId("widget-chips");
    expect(chips).toContainElement(screen.getByTestId("widget-saving-audio"));
    expect(chips).not.toContainElement(screen.getByRole("button", { name: t.pause }));
  });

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

  /** Said in words, not only in a greyed dot: stopping capture mid-call must not read as a glitch. */
  it("shows the widget as paused, in the status and in a note", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ paused: true }));

    expect(screen.getByTestId("widget-status")).toHaveTextContent(t.paused);
    expect(screen.getByTestId("widget-paused-note")).toHaveTextContent("Paused at 10:04");
    expect(screen.getByTestId("widget-timer")).toHaveAttribute("data-paused");
  });

  /**
   * End session's accessible name still says in full what pressing it would
   * discard — the count is not a visible number on the button.
   */
  it("keeps the pending-count wording on Stop's name, with no visible number on the button", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ processing: 3 }));

    const stop = screen.getByRole("button", { name: "End session (3 processing)" });
    expect(stop).toBeInTheDocument();
    expect(stop).not.toHaveTextContent(/\d/);
  });

  it("shows no processing notice while segments transcribe, so the rail never grows mid-phrase", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ processing: 3 }));

    expect(screen.queryByText(/segments? processing/)).not.toBeInTheDocument();
  });

  it("says once, in fixed words, that ending drops what is still being transcribed — nothing appears or goes as work comes and goes", async () => {
    const user = userEvent.setup();
    installSessionApi();
    await renderWidget(widgetProps({ processing: 2 }));

    await user.click(screen.getByRole("button", { name: "End session (2 processing)" }));

    expect(screen.getByTestId("widget-end-confirm")).toHaveTextContent(t.endConfirmText);
    expect(screen.queryByTestId("widget-end-pending")).not.toBeInTheDocument();
  });
});

describe("Widget — callbacks", () => {
  it("fires every expanded control's callback", async () => {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);

    await user.click(screen.getByRole("button", { name: t.pause }));
    await user.click(screen.getByRole("button", { name: t.endSession }));
    await user.click(screen.getByRole("button", { name: t.endConfirmAction }));
    await user.click(await screen.findByRole("button", { name: t.openProfile }));
    await user.click(screen.getByRole("button", { name: t.capture }));
    await user.click(screen.getByRole("button", { name: withShortcut(t.hidePanel) }));
    await user.click(screen.getByRole("button", { name: t.collapse }));
    await user.click(screen.getByRole("button", { name: withShortcut(t.askAboutTheCall) }));
    await user.click(screen.getByTestId("widget-checklist"));

    expect(props.onPause).toHaveBeenCalledTimes(1);
    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(props.onOpenProfile).toHaveBeenCalledTimes(1);
    expect(props.onCapture).toHaveBeenCalledTimes(1);
    expect(props.onTogglePanel).toHaveBeenCalledTimes(1);
    expect(props.onToggleState).toHaveBeenCalledTimes(1);
    expect(props.onAsk).toHaveBeenCalledTimes(1);
    expect(props.onShowChecklist).toHaveBeenCalledTimes(1);
  });
});

/**
 * The rail has no strip to spare for the banners the main window renders, so
 * it says both states itself: the share indicator (ADR-0066) and a
 * click-through chip.
 */
describe("Widget — what the window is exposing", () => {
  it("says Hidden and Clicks while neither is on", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByTestId("share-visibility")).toHaveAttribute("data-share", "hidden");
    expect(screen.getByTestId("share-visibility")).toHaveTextContent(share.hiddenShort);
    expect(screen.getByTestId("widget")).toHaveAttribute("data-protection", "hidden");
    expect(screen.getByTestId("widget-click-through")).toHaveAttribute("data-click-through", "off");
    expect(screen.getByTestId("widget-click-through")).toHaveTextContent(t.chipClicks);
  });

  it("says Visible once, in the strip, while visible in screen share — and no alarm block", async () => {
    installSessionApi();
    await renderWidget(widgetProps(), true);

    // The strip replaces the controls-row chip, so the top never says it twice.
    expect(screen.getByTestId("share-visible-strip")).toHaveTextContent(share.visible);
    expect(screen.queryByTestId("share-visibility")).not.toBeInTheDocument();
    expect(screen.getByTestId("widget")).toHaveAttribute("data-protection", "visible");
    expect(screen.queryByTestId("widget-protection-off")).not.toBeInTheDocument();
  });

  it("shows the Live Session v2 visible strip only while visible, with no Hide button", async () => {
    installSessionApi();
    await renderWidget(widgetProps());
    expect(screen.queryByTestId("share-visible-strip")).not.toBeInTheDocument();

    cleanup();
    await renderWidget(widgetProps(), true);
    const strip = screen.getByTestId("share-visible-strip");
    expect(strip).toHaveTextContent(share.stripRail);
    expect(within(strip).queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps the indicator status-only: the mode changes in Settings", async () => {
    installSessionApi();
    await renderWidget(widgetProps());
    expect(screen.getByTestId("share-visibility").tagName).not.toBe("BUTTON");
  });

  it("marks click-through when that is on", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ exposure: { clickThrough: true } }));

    expect(screen.getByTestId("widget-click-through")).toHaveAttribute("data-click-through", "on");
    expect(screen.getByTestId("widget-click-through")).toHaveTextContent(t.chipClickThrough);
  });

  /** Both can be true at once and neither hides the other: they answer different questions. */
  it("shows both when both are on", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ exposure: { clickThrough: true } }), true);

    expect(screen.getByTestId("share-visible-strip")).toBeInTheDocument();
    expect(screen.getByTestId("widget-click-through")).toHaveAttribute("data-click-through", "on");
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
  it("shows Listening by default, with no visible number anywhere on the header", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    const status = screen.getByTestId("widget-status");
    expect(status).toHaveAttribute("data-status", "listening");
    expect(status).toHaveTextContent(t.statusListening);
    // The Script row's note count is the one bare number the rail legitimately shows.
    const script = screen.getByTestId("widget-script");
    const bareNumbers = screen.queryAllByText(/^\d+$/).filter((node) => !script.contains(node));
    expect(bareNumbers).toHaveLength(0);
  });

  it("shows Paused", async () => {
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

  it("names a lost microphone in the status label", async () => {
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

describe("Widget — End asks first", () => {
  async function openConfirm() {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps();
    await renderWidget(props);
    await user.click(screen.getByRole("button", { name: t.endSession }));
    return { user, props };
  }

  it("does not end the session when End is pressed: it opens the block with the title, text and both buttons", async () => {
    const { props } = await openConfirm();

    expect(props.onStop).not.toHaveBeenCalled();
    const block = screen.getByTestId("widget-end-confirm");
    expect(block).toHaveTextContent(t.endConfirmTitle);
    expect(block).toHaveTextContent(t.endConfirmText);
    expect(within(block).getByRole("button", { name: t.endKeepGoing })).toBeInTheDocument();
    expect(within(block).getByRole("button", { name: t.endConfirmAction })).toBeInTheDocument();
  });

  it("puts focus on Keep going, so a stray Enter cannot end the call", async () => {
    const { user, props } = await openConfirm();

    expect(screen.getByRole("button", { name: t.endKeepGoing })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(props.onStop).not.toHaveBeenCalled();
    expect(screen.queryByTestId("widget-end-confirm")).not.toBeInTheDocument();
  });

  it("Keep going closes the block and ends nothing", async () => {
    const { user, props } = await openConfirm();

    await user.click(screen.getByRole("button", { name: t.endKeepGoing }));

    expect(screen.queryByTestId("widget-end-confirm")).not.toBeInTheDocument();
    expect(props.onStop).not.toHaveBeenCalled();
  });

  it("Esc closes the block and ends nothing", async () => {
    const { user, props } = await openConfirm();

    await user.keyboard("{Escape}");

    expect(screen.queryByTestId("widget-end-confirm")).not.toBeInTheDocument();
    expect(props.onStop).not.toHaveBeenCalled();
  });

  it("puts End session at the foot, after Ask, and asks in its place", async () => {
    const { user } = await (async () => {
      const user = userEvent.setup();
      installSessionApi();
      await renderWidget(widgetProps());
      return { user };
    })();
    const ask = screen.getByRole("button", { name: withShortcut(t.askAboutTheCall) });
    const end = screen.getByRole("button", { name: t.endSession });
    expect(ask.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(end).toHaveTextContent(t.endSession);

    await user.click(end);

    const block = screen.getByTestId("widget-end-confirm");
    // The only "End session" left is the confirmation's own button.
    const remaining = screen.getAllByRole("button", { name: t.endSession });
    expect(remaining).toHaveLength(1);
    expect(block).toContainElement(remaining[0]);
    expect(ask.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("End session runs the end flow once and closes the block", async () => {
    const { user, props } = await openConfirm();

    await user.click(screen.getByRole("button", { name: t.endConfirmAction }));

    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("widget-end-confirm")).not.toBeInTheDocument();
  });

  /** The rail as the surface wires it: `onToggleState` really flips slim and expanded. */
  function StatefulRail(props: WidgetProps) {
    const [state, setState] = useState(props.state);
    return (
      <Widget
        {...props}
        state={state}
        onToggleState={() => {
          props.onToggleState();
          setState((current) => (current === "collapsed" ? "expanded" : "collapsed"));
        }}
      />
    );
  }

  async function openConfirmFromSlim() {
    const user = userEvent.setup();
    installSessionApi();
    const props = widgetProps({ state: "collapsed" });
    renderWithProviders(<StatefulRail {...props} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await user.click(screen.getByRole("button", { name: t.endSession }));
    return { user, props };
  }

  it("End on the slim rail never ends at once: it expands the rail to ask", async () => {
    const { props } = await openConfirmFromSlim();

    expect(props.onStop).not.toHaveBeenCalled();
    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "expanded");
    expect(screen.getByTestId("widget-end-confirm")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.endKeepGoing })).toHaveFocus();
  });

  it("Keep going after End from the slim rail puts the rail back to slim", async () => {
    const { user, props } = await openConfirmFromSlim();

    await user.click(screen.getByRole("button", { name: t.endKeepGoing }));

    expect(props.onStop).not.toHaveBeenCalled();
    expect(screen.getByTestId("widget")).toHaveAttribute("data-state", "collapsed");
  });

  it("End session after End from the slim rail runs the end flow once", async () => {
    const { user, props } = await openConfirmFromSlim();

    await user.click(screen.getByRole("button", { name: t.endConfirmAction }));

    expect(props.onStop).toHaveBeenCalledTimes(1);
  });

  it("Keep going after End from the expanded rail leaves it expanded", async () => {
    const { user, props } = await openConfirm();

    await user.click(screen.getByRole("button", { name: t.endKeepGoing }));

    expect(props.onToggleState).not.toHaveBeenCalled();
  });
});

describe("Widget — Session ended card", () => {
  it("replaces the controls with Yui, the title, the frozen elapsed time and the saved line", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ ended: { elapsed: "42:17" } }));

    const card = screen.getByTestId("widget-ended");
    expect(card).toHaveTextContent(t.endedTitle);
    expect(card).toHaveTextContent(t.endedText);
    expect(screen.getByTestId("widget-ended-elapsed")).toHaveTextContent("42:17");
    expect(screen.queryByRole("button", { name: t.endSession })).not.toBeInTheDocument();
    expect(screen.queryByTestId("widget-timer")).not.toBeInTheDocument();
  });

  it("drops an open confirmation when the session ends under it", async () => {
    const user = userEvent.setup();
    installSessionApi();
    function Harness() {
      const [ended, setEnded] = useState<{ elapsed: string } | null>(null);
      return (
        <>
          <button type="button" onClick={() => setEnded({ elapsed: "01:00" })}>
            session over
          </button>
          <Widget {...widgetProps({ ended })} />
        </>
      );
    }
    renderWithProviders(<Harness />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await user.click(screen.getByRole("button", { name: t.endSession }));
    expect(screen.getByTestId("widget-end-confirm")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "session over" }));

    expect(screen.queryByTestId("widget-end-confirm")).not.toBeInTheDocument();
    expect(screen.getByTestId("widget-ended")).toBeInTheDocument();
  });
});

describe("Widget — capture flash", () => {
  it("flashes when a screenshot is taken, by any path, and clears after the fade", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const state = installSessionApi();
      await renderWidget(widgetProps());
      expect(screen.getByTestId("widget")).not.toHaveAttribute("data-flash");

      act(() => state.emitScreenshotCaptured());
      expect(screen.getByTestId("widget")).toHaveAttribute("data-flash");

      act(() => {
        vi.advanceTimersByTime(CAPTURE_FLASH_MS + 10);
      });
      expect(screen.getByTestId("widget")).not.toHaveAttribute("data-flash");
    } finally {
      vi.useRealTimers();
    }
  });

  it("restarts the animation when a second capture lands mid-flash", async () => {
    const state = installSessionApi();
    await renderWidget(widgetProps());

    act(() => state.emitScreenshotCaptured());
    const first = screen.getByTestId("widget").getAttribute("data-flash");
    act(() => state.emitScreenshotCaptured());

    expect(screen.getByTestId("widget").getAttribute("data-flash")).not.toBe(first);
  });

  it("flashes the slim rail too", async () => {
    const state = installSessionApi();
    await renderWidget(widgetProps({ state: "collapsed" }));

    act(() => state.emitScreenshotCaptured());

    expect(screen.getByTestId("widget")).toHaveAttribute("data-flash");
  });
});

describe("Widget — selector rows and their popover", () => {
  const rt = messages.en.railPopover;
  const SECOND_DISPLAY = {
    id: "8",
    label: "Display 3 (3024×1964)",
    isPrimary: true,
    width: 1512,
    height: 982,
    name: "Built-in Retina Display",
    scaleFactor: 2,
    internal: true,
  };

  function running(over: Partial<CaptureEngineSnapshot> = {}): CaptureEngineSnapshot {
    return {
      captureState: { mic: "active", system: "active" },
      micLevel: 0,
      systemLevel: 0,
      isRunning: true,
      isStarting: false,
      errors: { mic: null, system: null },
      speakingChannels: [],
      session: { sessionId: "s1", engineRunId: "run" },
      micDeviceId: "usb-mic",
      captureDisplayId: DISPLAY.id,
      micMuted: false,
      ...over,
    };
  }

  let inputs: Array<{ kind: string; deviceId: string; label: string }>;
  beforeEach(() => {
    inputs = [
      { kind: "audioinput", deviceId: "usb-mic", label: "USB Microphone" },
      { kind: "audioinput", deviceId: "built-in", label: "MacBook Pro Microphone" },
      { kind: "audiooutput", deviceId: "speakers", label: "Speakers" },
    ];
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: async () => inputs,
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
  afterEach(() => vi.restoreAllMocks());

  function installRunning(over: Partial<CaptureEngineSnapshot> = {}) {
    const api = installFakeApi({
      displays: [DISPLAY, SECOND_DISPLAY],
      currentSession: {
        sessionId: "s1",
        profileSlug: PROFILE_SLUG,
        settings: {
          audioMode: "both",
          captureDisplayId: DISPLAY.id,
          transcriptionMode: "local-parakeet",
          answers: {
            version: 1,
            tier: "BYOK",
            vendor: "GEMINI",
            modelId: "gemini-3.8-flash",
            localModelId: "qwen3.5-4b-instruct",
          },
        },
      },
    });
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running(over));
    return api;
  }

  it("draws the microphone row as a popup button with the device name and a live level", async () => {
    installRunning();
    await renderWidget(widgetProps());

    const mic = screen.getByTestId("widget-mic");
    expect(mic.tagName).toBe("BUTTON");
    expect(mic).toHaveAttribute("aria-haspopup", "listbox");
    expect(mic).toHaveAttribute("aria-expanded", "false");
    expect(within(mic).getByText("USB Microphone")).toBeInTheDocument();
    expect(within(mic).getByRole("meter", { name: rt.micLevel })).toBeInTheDocument();
  });

  it("draws the display row with the display's name and its resolution class", async () => {
    installRunning();
    await renderWidget(widgetProps());

    const row = screen.getByTestId("widget-display");
    expect(row).toHaveAttribute("aria-haspopup", "listbox");
    expect(within(row).getByText(DISPLAY.name)).toBeInTheDocument();
    expect(within(row).getByText("5K")).toBeInTheDocument();
  });

  it("asks main to open the microphone menu with the content the popover will draw", async () => {
    const user = userEvent.setup();
    const api = installRunning({ micLevel: 0.5 });
    await renderWidget(widgetProps());

    await user.click(screen.getByTestId("widget-mic"));

    await waitFor(() =>
      expect(screen.getByTestId("widget-mic")).toHaveAttribute("aria-expanded", "true"),
    );
    expect(api.railPopoverOpens).toHaveLength(1);
    const request = api.railPopoverOpens[0]!;
    expect(request.anchor).toEqual({ x: 0, y: 0, width: 0, height: 0 }); // jsdom has no layout
    expect(request.content).toEqual({
      menu: "mic",
      devices: [
        { id: "usb-mic", label: "USB Microphone" },
        { id: "built-in", label: "MacBook Pro Microphone" },
      ],
      selectedId: "usb-mic",
      unavailable: null,
      level: 0.5,
      live: true,
      soundSettings: true,
    });
  });

  it("asks for the display menu with only the selection: main owns the display facts", async () => {
    const user = userEvent.setup();
    const api = installRunning();
    await renderWidget(widgetProps());

    await user.click(screen.getByTestId("widget-display"));

    expect(api.railPopoverOpens[0]!.content).toEqual({ menu: "display", selectedId: DISPLAY.id });
  });

  it("closes the menu when its own trigger is pressed again", async () => {
    const user = userEvent.setup();
    const api = installRunning();
    await renderWidget(widgetProps());

    await user.click(screen.getByTestId("widget-mic"));
    await user.click(screen.getByTestId("widget-mic"));

    expect(api.railPopoverCloses).toEqual(["request"]);
    expect(screen.getByTestId("widget-mic")).toHaveAttribute("aria-expanded", "false");
  });

  it("stays closed when main refuses the open (the click only dismissed that menu)", async () => {
    const user = userEvent.setup();
    const api = installFakeApi({ displays: [DISPLAY], railPopoverOpens: false });
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue(running());
    await renderWidget(widgetProps());

    await user.click(screen.getByTestId("widget-mic"));

    expect(api.railPopoverOpens).toHaveLength(1);
    expect(screen.getByTestId("widget-mic")).toHaveAttribute("aria-expanded", "false");
  });

  it("opens from the keyboard with the arrow keys", async () => {
    const user = userEvent.setup();
    const api = installRunning();
    await renderWidget(widgetProps());

    screen.getByTestId("widget-mic").focus();
    await user.keyboard("{ArrowDown}");

    expect(api.railPopoverOpens).toHaveLength(1);
  });

  it("switches the microphone when the popover reports a choice, as the old select did", async () => {
    const api = installRunning();
    const switchMic = vi.spyOn(captureEngine, "switchMic").mockResolvedValue(true);
    await renderWidget(widgetProps());

    act(() => api.emitRailPopoverSelected({ menu: "mic", id: "built-in" }));

    expect(switchMic).toHaveBeenCalledWith("built-in");
  });

  it("switches the display when the popover reports a choice, and says so when it fails", async () => {
    const api = installRunning();
    const switchDisplay = vi.spyOn(captureEngine, "switchDisplay").mockResolvedValue(false);
    await renderWidget(widgetProps());

    act(() => api.emitRailPopoverSelected({ menu: "display", id: SECOND_DISPLAY.id }));

    expect(switchDisplay).toHaveBeenCalledWith(SECOND_DISPLAY.id);
    expect(await screen.findByText(t.sourceSwitchFailed)).toBeInTheDocument();
  });

  it("gives focus back to the trigger when the popover closes on Esc or a selection, not on a click elsewhere", async () => {
    const user = userEvent.setup();
    const api = installRunning();
    await renderWidget(widgetProps());
    const mic = screen.getByTestId("widget-mic");

    await user.click(mic);
    mic.blur();
    act(() => api.emitRailPopoverClosed("blur"));
    expect(mic).not.toHaveFocus();
    expect(mic).toHaveAttribute("aria-expanded", "false");

    await user.click(mic);
    mic.blur();
    act(() => api.emitRailPopoverClosed("escape"));
    expect(mic).toHaveFocus();
  });

  it("sends the menu its new content while it stays open", async () => {
    const user = userEvent.setup();
    const api = installRunning({ micLevel: 0 });
    const spy = vi.spyOn(captureEngine, "getSnapshot");
    let rerenderWidget: () => void = () => {};
    function Harness() {
      const [, setTick] = useState(0);
      rerenderWidget = () => setTick((tick) => tick + 1);
      return <Widget {...widgetProps()} />;
    }
    renderWithProviders(<Harness />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await user.click(screen.getByTestId("widget-mic"));
    expect(api.railPopoverUpdates).toHaveLength(0);

    spy.mockReturnValue(running({ micLevel: 1 }));
    act(() => rerenderWidget());

    await waitFor(() => expect(api.railPopoverUpdates).toHaveLength(1));
    const update = api.railPopoverUpdates[0]!;
    expect(update.menu === "mic" && update.level).toBe(1);
  });

  it("offers a pinned microphone the OS no longer lists as unavailable", async () => {
    const user = userEvent.setup();
    const api = installRunning({ micDeviceId: "gone-mic" });
    await renderWidget(widgetProps());

    const mic = screen.getByTestId("widget-mic");
    expect(within(mic).getByText(rt.micSaved)).toBeInTheDocument();
    await user.click(mic);
    const content = api.railPopoverOpens[0]!.content;
    expect(content.menu === "mic" && content.unavailable).toEqual({ id: "gone-mic" });
  });

  it("is not a menu while capture is not using the channel: the row reads Off and cannot open", async () => {
    installFakeApi({ displays: [DISPLAY] });
    await renderWidget(widgetProps());

    const mic = screen.getByTestId("widget-mic");
    expect(mic).toBeDisabled();
    expect(within(mic).getByText(t.micOff)).toBeInTheDocument();
  });

  it("closes an open menu when the rail unmounts (it collapsed or the session ended)", async () => {
    const user = userEvent.setup();
    const api = installRunning();
    await renderWidget(widgetProps());
    await user.click(screen.getByTestId("widget-mic"));

    cleanup();

    expect(api.railPopoverCloses).toContain("request");
  });
});

describe("Widget — mute microphone", () => {
  it("sits in the ME meter row of the audio section, not in the controls row", async () => {
    installSessionApi();
    const user = userEvent.setup();
    const props = widgetProps();
    await renderWidget(props);

    const audio = screen.getByTestId("widget-audio");
    const button = within(audio).getByTestId("widget-mute");
    expect(button).toHaveAccessibleName(t.mute);
    expect(button).toHaveAttribute("aria-pressed", "false");
    // The row the toggle ends is the ME meter's, so it reads as "my voice".
    expect(button.parentElement).toContainElement(screen.getByRole("meter", { name: t.me }));
    expect(button.parentElement).not.toContainElement(screen.getByRole("meter", { name: t.call }));
    await user.click(button);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
  });

  it("reads Unmute and pressed while muted, and stays enabled while paused", async () => {
    installSessionApi();
    await renderWidget(widgetProps({ micMuted: true, paused: true }));

    const button = screen.getByTestId("widget-mute");
    expect(button).toHaveAccessibleName(t.unmute);
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(button).toBeEnabled();
  });

  it("is disabled when the session does not capture the microphone", async () => {
    installSessionApi("system");
    await renderWidget(widgetProps());

    expect(screen.getByTestId("widget-mute")).toBeDisabled();
  });

  it("shows the muted note under the ME meter only while muted, with a second way to unmute", async () => {
    installSessionApi();
    const user = userEvent.setup();
    await renderWidget(widgetProps());
    expect(screen.queryByTestId("widget-muted-note")).not.toBeInTheDocument();
    cleanup();

    const props = widgetProps({ micMuted: true });
    await renderWidget(props);
    const note = within(screen.getByTestId("widget-audio")).getByTestId("widget-muted-note");
    expect(note).toHaveTextContent(`${t.mutedNote} ${t.mutedNoteCall}`);
    await user.click(within(note).getByRole("button", { name: t.unmuteShort }));
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
  });

  it("does not promise the call is still transcribed when the session has no call audio", async () => {
    installSessionApi("microphone");
    await renderWidget(widgetProps({ micMuted: true }));

    const note = screen.getByTestId("widget-muted-note");
    expect(note).toHaveTextContent(t.mutedNote);
    expect(note).not.toHaveTextContent(t.mutedNoteCall);
  });

  it("has the same toggle on the slim rail, and flags the ME meter as muted", async () => {
    installSessionApi();
    const user = userEvent.setup();
    const props = widgetProps({ state: "collapsed", micMuted: true });
    await renderWidget(props);

    const button = screen.getByTestId("widget-mute");
    expect(button).toHaveAccessibleName(t.unmute);
    await user.click(button);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("meter", { name: t.me })).toHaveAttribute("data-muted", "true");
    expect(screen.getByRole("meter", { name: t.call })).not.toHaveAttribute("data-muted");
  });
});

describe("Widget — a solo session (ADR-0088)", () => {
  it("expanded: the audio header reads ME and there is no CALL meter", async () => {
    installSessionApi("microphone", "solo");
    await renderWidget(widgetProps());

    const audio = screen.getByTestId("widget-audio");
    expect(audio).toHaveTextContent(t.audioChannelsSolo);
    expect(audio).not.toHaveTextContent(t.audioChannels);
    expect(screen.getByRole("meter", { name: t.me })).toBeInTheDocument();
    expect(screen.queryByRole("meter", { name: t.call })).not.toBeInTheDocument();
  });

  it("expanded: the Screenshots from row is still there", async () => {
    installSessionApi("microphone", "solo");
    await renderWidget(widgetProps());

    expect(screen.getByText(t.screenshotsFrom)).toBeInTheDocument();
  });

  it("slim: only the ME mini meter", async () => {
    installSessionApi("microphone", "solo");
    await renderWidget(widgetProps({ state: "collapsed" }));

    expect(screen.getByRole("meter", { name: t.me })).toBeInTheDocument();
    expect(screen.queryByRole("meter", { name: t.call })).not.toBeInTheDocument();
  });

  it("expanded call: the header and the CALL meter are unchanged", async () => {
    installSessionApi();
    await renderWidget(widgetProps());

    expect(screen.getByTestId("widget-audio")).toHaveTextContent(t.audioChannels);
    expect(screen.getByRole("meter", { name: t.call })).toBeInTheDocument();
  });

  it("muted: the note drops the call sentence", async () => {
    installSessionApi("microphone", "solo");
    await renderWidget(widgetProps({ micMuted: true }));

    const note = screen.getByTestId("widget-muted-note");
    expect(note).toHaveTextContent(t.mutedNote);
    expect(note).not.toHaveTextContent(t.mutedNoteCall);
  });
});
