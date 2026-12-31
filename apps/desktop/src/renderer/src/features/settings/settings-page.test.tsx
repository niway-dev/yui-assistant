import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CURRENT_SETUP_VERSION,
  DEFAULT_LLM_MODEL_ID,
  SHORTCUT_DEFINITIONS,
  selectionFromReasoningMode,
  toReasoningMode,
  type AnswerPreferences,
  type AppSettings,
  type ReasoningMode,
  type SessionSummary,
  type ShortcutSettings,
} from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { expectSelectValue, openSelect, selectOption } from "@renderer/test/select";
import { SettingsPage } from "./settings-page";

/** Answer preferences for a legacy mode: BYOK for a cloud one, LOCAL on the default catalog model for `local-llama`. */
function answersFor(mode: ReasoningMode): AnswerPreferences {
  return {
    version: 1,
    ...selectionFromReasoningMode(mode, DEFAULT_LLM_MODEL_ID),
    localModelId: DEFAULT_LLM_MODEL_ID,
  };
}

const SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

function storedCall(sessionId: string): SessionSummary {
  return {
    sessionId,
    profileSlug: "interview",
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_000_060_000,
    digest: { status: "complete", attempts: 1 },
  };
}

/** The section nav, by its accessible name. */
function sectionNav(): HTMLElement {
  return screen.getByRole("navigation", { name: "Settings sections" });
}

/**
 * Opens one of the page's sections by its nav label — only the active
 * section's controls are in the DOM. Matches the label's start, because a
 * nav item also carries its status pill ("Answers Key") in its name.
 */
async function openSection(user: ReturnType<typeof userEvent.setup>, label: string): Promise<void> {
  await user.click(within(sectionNav()).getByRole("button", { name: new RegExp(`^${label}`) }));
}

function settings(patch: Partial<AppSettings> = {}): AppSettings {
  return {
    locale: "en",
    theme: "system",
    shortcuts: SHORTCUTS,
    audioMode: "both",
    captureDisplayId: null,
    hasCompletedOnboarding: true,
    setupVersion: 1,
    transcriptionMode: "local-parakeet",
    answers: answersFor("gemini"),
    microphoneDeviceId: null,
    saveCallAudio: false,
    liveCaptions: false,
    speakerDiarizationEnabled: true,
    callAudioConsentAcknowledged: false,
    callAudioRetentionDays: 30,
    callAudioPromptSeen: true,
    callAudioFirstStartNoteSeen: true,
    ...patch,
  };
}

/** Both key rows share every button label; these tests are about the Gemini one. */
function geminiRow(): HTMLElement {
  return screen.getByTestId("api-key-row-gemini");
}

describe("SettingsPage", () => {
  beforeEach(() => {
    installFakeApi();
  });

  describe("section nav", () => {
    const SECTIONS = [
      "General",
      "Account",
      "Answers",
      "Audio and screen",
      "Transcription",
      "Shortcuts",
      "Privacy and data",
      "Cloud Sync",
      "Licenses",
    ];

    function navItem(label: string): HTMLElement {
      return within(sectionNav()).getByRole("button", { name: new RegExp(`^${label}`) });
    }

    it("lists the nine sections in order and opens General with its header", async () => {
      installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      const items = within(sectionNav()).getAllByRole("button");
      expect(items.map((item) => item.textContent)).toEqual(SECTIONS);
      expect(navItem("General")).toHaveAttribute("aria-current", "true");
      expect(screen.getByRole("heading", { level: 1, name: "General" })).toBeInTheDocument();
      expect(screen.getByText("How Yui looks and behaves on this Mac.")).toBeInTheDocument();
      await waitFor(() => expect(within(sectionNav()).queryByText("Key")).not.toBeInTheDocument());
    });

    it("switches the section, its header and the current item on click", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Shortcuts");

      expect(navItem("Shortcuts")).toHaveAttribute("aria-current", "true");
      expect(navItem("General")).not.toHaveAttribute("aria-current");
      expect(screen.getByRole("heading", { level: 1, name: "Shortcuts" })).toBeInTheDocument();
      expect(screen.getByText("Global keys for the moments you can’t click.")).toBeInTheDocument();
      expect(screen.queryByLabelText("Language")).not.toBeInTheDocument();
      expect(screen.getByText("Show or hide the panel")).toBeInTheDocument();
    });

    it("opens Answers when a link from another screen names a key row", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      installFakeApi({ openaiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="openaiKey" />,
        settings(),
      );

      expect(navItem("Answers")).toHaveAttribute("aria-current", "true");
      expect(screen.getByRole("heading", { level: 1, name: "Answers" })).toBeInTheDocument();
      expect(
        screen.getByText(
          "Which AI writes Yui's answers. Listening and transcription always stay on this Mac.",
        ),
      ).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText("OpenAI API key")).toHaveFocus());
    });

    it("opens the named section when a link from another screen names one (Home's call tiles)", () => {
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} focusSection="audio" />);

      expect(navItem("Audio and screen")).toHaveAttribute("aria-current", "true");
      expect(
        screen.getByRole("heading", { level: 1, name: "Audio and screen" }),
      ).toBeInTheDocument();
    });

    it("marks General while Yui is visible in screen share", () => {
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings(), true);

      expect(within(navItem("General")).getByText("Visible")).toBeInTheDocument();
    });

    it("marks Answers while the chosen cloud engine has no key, and clears it once one is saved", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("gemini") }),
      );

      await waitFor(() => expect(within(navItem("Answers")).getByText("Key")).toBeInTheDocument());

      await openSection(user, "Answers");
      await user.type(await screen.findByLabelText("Gemini API key"), "a-fake-key");
      await user.click(within(geminiRow()).getByRole("button", { name: "Save" }));

      await waitFor(() =>
        expect(within(navItem("Answers")).queryByText("Key")).not.toBeInTheDocument(),
      );
    });

    it("does not mark Answers when the chosen engine runs on this Mac", async () => {
      installFakeApi({ geminiHasKey: false, openaiHasKey: false, anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );

      await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
      expect(within(navItem("Answers")).queryByText("Key")).not.toBeInTheDocument();
    });

    it("marks Audio and screen with Fix while macOS has not granted screen recording", async () => {
      installFakeApi({ permissionStatus: { microphone: "granted", screen: "denied" } });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await waitFor(() =>
        expect(within(navItem("Audio and screen")).getByText("Fix")).toBeInTheDocument(),
      );
    });

    it("does not mark Audio and screen once screen recording is granted", async () => {
      installFakeApi({ permissionStatus: { microphone: "granted", screen: "granted" } });
      const check = vi.spyOn(window.api.permissions, "check");
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await waitFor(() => expect(check).toHaveBeenCalled());
      await act(async () => {});
      expect(within(navItem("Audio and screen")).queryByText("Fix")).not.toBeInTheDocument();
    });

    it("Privacy and data states where things are kept and offers no folder control or native select", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Privacy and data");

      const section = screen.getByTestId("settings-data");
      expect(section).toHaveTextContent("Stored on this Mac");
      expect(within(section).queryByRole("combobox")).not.toBeInTheDocument();
      expect(within(section).queryByRole("button", { name: /finder/i })).not.toBeInTheDocument();
    });

    it("Delete all calls is disabled with no stored calls", async () => {
      const user = userEvent.setup();
      installFakeApi({ sessionHistory: [] });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Privacy and data");

      const row = screen.getByTestId("settings-data-delete");
      expect(await within(row).findByText("No calls are stored on this Mac.")).toBeInTheDocument();
      expect(within(row).getByRole("button", { name: "Delete…" })).toBeDisabled();
    });

    it("Delete all calls asks first, then deletes every stored call", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        sessionHistory: [storedCall("a"), storedCall("b")],
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Privacy and data");
      const row = screen.getByTestId("settings-data-delete");
      expect(await within(row).findByText(/Removes 2 calls/)).toBeInTheDocument();

      await user.click(within(row).getByRole("button", { name: "Delete…" }));
      expect(state.deleteSessionCalls).toEqual([]);
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
      );

      await waitFor(() => expect(state.deleteSessionCalls).toEqual([["a", "b"]]));
    });
  });

  it("shows the persisted preferences as the selected options", () => {
    renderWithProviders(
      <SettingsPage onReplayOnboarding={vi.fn()} />,
      settings({ locale: "es", theme: "dark" }),
    );

    expectSelectValue(screen.getByLabelText("Idioma"), "es");
    expectSelectValue(screen.getByLabelText("Tema"), "dark");
  });

  /**
   * The whole point of routing the locale through the main process: switching it
   * here has to re-render the UI in the new language, not just persist a value.
   */
  it("re-renders in the new language when the locale changes", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

    await selectOption(user, screen.getByLabelText("Language"), "es");

    expect(await screen.findByLabelText("Idioma")).toBeInTheDocument();
  });

  it("persists a theme change through the bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

    await selectOption(user, screen.getByLabelText("Theme"), "dark");

    expect(state.settings.theme).toBe("dark");
  });

  /**
   * docs/adr/0066-visible-in-screen-share-is-a-product-mode.md: the checkbox
   * round-trips through `overlay:set-capture-visible` like every other
   * setting, and shows the status main answered, not just that it visually
   * toggles.
   */
  it("starts off (hidden from screen share) and toggling it calls the overlay bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

    const toggle = await screen.findByLabelText("Visible in screen share");
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText("On")).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toBeChecked();
    expect(state.captureVisible).toBe(true);
    expect(
      within(screen.getByTestId("settings-share-visibility")).getByText("On"),
    ).toBeInTheDocument();
  });

  it("is a switch whose preview tile and explanation follow the state", async () => {
    const user = userEvent.setup();
    installFakeApi();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

    const toggle = await screen.findByRole("switch", { name: "Visible in screen share" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("share-preview-hidden")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("share-preview-visible")).toHaveAttribute("data-selected", "false");
    expect(screen.getByText(/^Off\. Yui stays out of screen shares/)).toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("share-preview-hidden")).toHaveAttribute("data-selected", "false");
    expect(screen.getByTestId("share-preview-visible")).toHaveAttribute("data-selected", "true");
    expect(screen.getByText(/^On\. Yui’s windows are solid/)).toBeInTheDocument();
  });

  it("uses no debug or demo framing in its copy", async () => {
    installFakeApi();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

    const row = await screen.findByTestId("settings-share-visibility");
    expect(row.textContent).not.toMatch(/debug|demo|bug report/i);
  });

  it("is on and disabled, with the reason, where this system cannot hide the app", async () => {
    installFakeApi({ canHideFromCapture: false });
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings(), {
      visible: true,
      canHide: false,
    });

    const toggle = await screen.findByLabelText("Visible in screen share");
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    expect(screen.getByText(/can’t keep Yui out of screen shares/)).toBeInTheDocument();
    expect(screen.getByTestId("share-preview-visible")).toHaveAttribute("data-selected", "true");
  });

  /**
   * docs/execution-plan.md Phase 3: the click-through checkbox is the direct,
   * mouse-driven alternative to the removed toggleClickThrough shortcut —
   * same round-trip contract as the capture-visibility checkbox above.
   */
  it("starts unchecked and toggling click-through calls the overlay bridge", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

    const toggle = await screen.findByRole("switch", { name: "Click-through" });
    expect(toggle).not.toBeChecked();

    await user.click(toggle);

    expect(toggle).toBeChecked();
    expect(state.clickThrough).toBe(true);
  });

  it("renders a row for every shortcut definition, showing its current binding", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings(), false, false, {
      ...SHORTCUTS,
      togglePanel: "CommandOrControl+K",
    });

    await openSection(user, "Shortcuts");

    expect(screen.getByText("Show or hide the panel")).toBeInTheDocument();
    expect(screen.getByText("Assist me")).toBeInTheDocument();
    expect(screen.getByText("Assist me with a screenshot")).toBeInTheDocument();
    expect(screen.queryByText("Toggle click-through")).not.toBeInTheDocument();
    // The test harness seeds "mac" by default (`renderWithProviders`'s own
    // doc comment) — no separator, and CommandOrControl reads as ⌘ alone.
    expect(screen.getByText("⌘K")).toBeInTheDocument();
    expect(screen.getByText("Global: they work while another app has focus.")).toBeInTheDocument();

    // Lets the permission-status/displays fetch this page also kicks off
    // settle, so it isn't left pending past the end of this test.
    await openSection(user, "Audio and screen");
    await waitFor(() => expect(screen.getAllByText("Allowed")).toHaveLength(2));
  });

  it("shows a warning next to a binding that failed to register", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SettingsPage onReplayOnboarding={vi.fn()} />,
      settings(),
      false,
      false,
      SHORTCUTS,
      {
        togglePanel: false,
        askAboutTheCall: true,
        captureScreenshot: true,
      },
    );

    await openSection(user, "Shortcuts");

    expect(screen.getAllByRole("alert")).toHaveLength(1);

    await openSection(user, "Audio and screen");
    await screen.findByLabelText("Capture display");
  });

  it("turns live captions on from the fixture's explicit off setting and says what it costs", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
    await openSection(user, "Audio and screen");

    const captions = screen.getByRole("switch", { name: "Live captions" });
    expect(captions).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("settings-audio-captions")).toHaveTextContent(
      "They can change until a pause saves the line, and it uses more processing on this Mac.",
    );

    await user.click(captions);

    await waitFor(() => expect(state.settings.liveCaptions).toBe(true));
    await waitFor(() => expect(captions).toHaveAttribute("aria-checked", "true"));
  });

  describe("save call audio", () => {
    const saveSwitch = () => screen.getByRole("switch", { name: "Save call audio" });

    it("is off by default and says Yui keeps no audio", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Audio and screen");

      expect(saveSwitch()).toHaveAttribute("aria-checked", "false");
      expect(screen.getByText("Off: Yui transcribes but keeps no audio.")).toBeInTheDocument();
    });

    it("the first time it is turned on, shows the consent sheet and saves nothing until Turn on", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Audio and screen");

      await user.click(saveSwitch());

      const sheet = screen.getByRole("dialog");
      expect(sheet).toHaveTextContent("Application Support/Yui/sessions/<call>/audio");
      expect(sheet).toHaveTextContent("30 days");
      expect(sheet).toHaveTextContent("Nothing is uploaded");
      expect(sheet).toHaveTextContent("your responsibility");
      expect(state.settings.saveCallAudio).toBe(false);

      await user.click(within(sheet).getByRole("button", { name: "Turn on" }));

      await waitFor(() => expect(state.settings.saveCallAudio).toBe(true));
      expect(state.settings.callAudioConsentAcknowledged).toBe(true);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("Not now closes the sheet and leaves both settings untouched, so it asks again next time", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Audio and screen");

      await user.click(saveSwitch());
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Not now" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(state.settings.saveCallAudio).toBe(false);
      expect(state.settings.callAudioConsentAcknowledged).toBe(false);

      await user.click(saveSwitch());
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("shows no badge while nothing is kept, and still says how long audio would be kept", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Audio and screen");

      const row = screen.getByTestId("settings-audio-save");
      expect(within(row).queryByTestId("save-call-audio-badge")).not.toBeInTheDocument();
      expect(row).toHaveTextContent("Off: Yui transcribes but keeps no audio.");
      expect(row).toHaveTextContent("Kept 30 days (Privacy and data). Nothing is uploaded.");
    });

    it("badges the row On in red and says how long audio is kept, so saving is never silent", async () => {
      const user = userEvent.setup();
      installFakeApi({ settings: { saveCallAudio: true, callAudioConsentAcknowledged: true } });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({
          saveCallAudio: true,
          callAudioConsentAcknowledged: true,
          callAudioRetentionDays: 90,
        }),
      );
      await openSection(user, "Audio and screen");

      const row = screen.getByTestId("settings-audio-save");
      expect(within(row).getByTestId("save-call-audio-badge")).toHaveAttribute("data-on", "true");
      expect(within(row).getByTestId("save-call-audio-badge")).toHaveTextContent("On");
      expect(row).toHaveTextContent("On: Yui keeps both voices of each call on this Mac.");
      expect(row).toHaveTextContent("Kept 90 days (Privacy and data). Nothing is uploaded.");
    });

    it("the consent sheet carries the same four facts, in order, as every other surface", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Audio and screen");

      await user.click(saveSwitch());

      const sheet = screen.getByRole("dialog");
      expect(within(sheet).getByRole("heading")).toHaveTextContent("Save call audio?");
      expect(within(sheet).getByTestId("call-audio-facts")).toHaveTextContent(
        /What is saved.*Where.*How long.*What never happens/,
      );
      // Settings' own switch opened it: the sheet has no second switch.
      expect(within(sheet).queryByRole("switch")).not.toBeInTheDocument();
    });

    it("does not show the sheet again once the consent was acknowledged", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ callAudioConsentAcknowledged: true }),
      );
      await openSection(user, "Audio and screen");

      await user.click(saveSwitch());

      await waitFor(() => expect(state.settings.saveCallAudio).toBe(true));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("turning it off never shows the sheet", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ saveCallAudio: true }),
      );
      await openSection(user, "Audio and screen");

      await user.click(saveSwitch());

      await waitFor(() => expect(state.settings.saveCallAudio).toBe(false));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  describe("keep call audio for", () => {
    it.each([
      ["90 days", 90],
      ["Until I delete it", null],
      ["30 days", 30],
    ] as const)("choosing '%s' stores %s", async (label, days) => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ callAudioRetentionDays: label === "30 days" ? 90 : 30 }),
      );
      await openSection(user, "Privacy and data");

      const group = screen.getByRole("radiogroup", { name: "Keep call audio for" });
      await user.click(within(group).getByRole("radio", { name: label }));

      await waitFor(() => expect(state.settings.callAudioRetentionDays).toBe(days));
      expect(within(group).getByRole("radio", { name: label })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    });

    it("says transcripts are kept until deleted and old audio goes at app start", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Privacy and data");

      expect(
        screen.getByText(
          "Transcripts are kept until you delete them. Audio older than this limit is removed when the app starts.",
        ),
      ).toBeInTheDocument();
    });
  });

  describe("audio mode and capture display", () => {
    it("shows the persisted audio mode and persists a change through the bridge", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ audioMode: "system" }),
      );

      await openSection(user, "Audio and screen");

      expectSelectValue(screen.getByLabelText("Audio mode"), "system");

      await selectOption(user, screen.getByLabelText("Audio mode"), "microphone");

      expect(state.settings.audioMode).toBe("microphone");
    });

    it("lists the real displays and persists the chosen one, using its string id", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        displays: [
          {
            id: "1",
            label: "Display 1 (1920×1080)",
            isPrimary: true,
            width: 1920,
            height: 1080,
            name: "Display 1",
            scaleFactor: 1,
            internal: false,
          },
          {
            id: "2",
            label: "Display 2 (2560×1440)",
            isPrimary: false,
            width: 2560,
            height: 1440,
            name: "Display 2",
            scaleFactor: 1,
            internal: false,
          },
        ],
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Audio and screen");

      const select = await screen.findByLabelText("Capture display");
      const list = await openSelect(user, select);
      await waitFor(() => expect(list.getByText("Display 2 (2560×1440)")).toBeInTheDocument());
      await user.click(list.getByRole("option", { name: "Display 2 (2560×1440)" }));

      expect(state.settings.captureDisplayId).toBe("2");
    });

    it("defaults to the primary-display option when no display has been chosen", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ captureDisplayId: null }),
      );

      await openSection(user, "Audio and screen");

      expectSelectValue(screen.getByLabelText("Capture display"), "");

      await waitFor(() => expect(screen.getAllByText("Allowed")).toHaveLength(2));
    });
  });

  describe("reasoning and transcription (Phase 8; D14's two independent axes)", () => {
    it("keeps a way out of a stored mode that does not run", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ transcriptionMode: "gemini-live" }),
      );

      await openSection(user, "Transcription");
      expectSelectValue(screen.getByLabelText("Transcription mode"), "gemini-live");
      const modes = await openSelect(user, screen.getByLabelText("Transcription mode"));
      expect(modes.getByRole("option", { name: "Gemini Live (not built yet)" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      expect(modes.getByRole("option", { name: "Local model (Parakeet)" })).not.toHaveAttribute(
        "aria-disabled",
      );
      await user.click(modes.getByRole("option", { name: "Local model (Parakeet)" }));
      expect(state.settings.transcriptionMode).toBe("local-parakeet");
      // Once it runs again the row goes away, as in the design.
      expect(screen.queryByLabelText("Transcription mode")).not.toBeInTheDocument();
    });

    it("shows the persisted modes and persists a change to each through the bridge", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ transcriptionMode: "local-parakeet", answers: answersFor("gemini") }),
      );

      await openSection(user, "Transcription");
      // One engine, nothing to choose: no mode select while the stored mode runs.
      expect(screen.queryByLabelText("Transcription mode")).not.toBeInTheDocument();
      expect(await screen.findByText("On this Mac · ready")).toBeInTheDocument();
      expect(screen.getByText("parakeet-tdt-0.6b-v3 · 639 MB · 25 languages")).toBeInTheDocument();
      expect(
        screen.getByText(
          "Transcription always runs on this Mac, whichever answer mode you use. There is nothing to choose.",
        ),
      ).toBeInTheDocument();
      expect(state.settings.transcriptionMode).toBe("local-parakeet");

      await openSection(user, "Answers");
      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
      expect(screen.getByRole("radio", { name: /^This Mac/ })).not.toBeChecked();
      await user.click(screen.getByRole("radio", { name: /^This Mac/ }));
      expect(toReasoningMode(state.settings.answers)).toBe("local-llama");
      expect(screen.getByRole("radio", { name: /^This Mac/ })).toBeChecked();
      expect(screen.getByTestId("language-model-section")).toBeInTheDocument();
      expect(screen.queryByTestId("own-key-panel")).not.toBeInTheDocument();
    });

    it("shows only the chosen engine's details", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("openai") }),
      );
      await openSection(user, "Answers");

      expect(screen.getByTestId("own-key-panel")).toBeInTheDocument();
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "OPENAI");
      expect(screen.getByTestId("api-key-row-openai")).toBeInTheDocument();
      expect(screen.queryByTestId("language-model-section")).not.toBeInTheDocument();
    });

    it("Own key lands on the first provider with a stored key", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ openaiHasKey: true });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );
      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      // No provider was chosen before, so it lands on the first one with a stored key.
      expect(toReasoningMode(state.settings.answers)).toBe("openai");
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "OPENAI");
    });

    it("Own key returns to the provider it last ran on, not to the first with a key", async () => {
      const user = userEvent.setup();
      // Anthropic was chosen under Own key, then answers moved to This Mac. Both keys are stored.
      const state = installFakeApi({ geminiHasKey: true, anthropicHasKey: true });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: { ...answersFor("local-llama"), byokVendor: "ANTHROPIC" } }),
      );
      await openSection(user, "Answers");
      const card = screen.getByRole("radio", { name: /^Own key/ });
      await waitFor(() => expect(card).toHaveTextContent("Anthropic · key saved"));
      await user.click(card);
      expect(toReasoningMode(state.settings.answers)).toBe("anthropic");
      expect(state.settings.answers.byokVendor).toBe("ANTHROPIC");
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
    });

    it("This Mac keeps the Own key provider, so the round trip lands back on it", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true, anthropicHasKey: true });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("anthropic") }),
      );
      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^This Mac/ }));
      expect(state.settings.answers).toMatchObject({ tier: "LOCAL", byokVendor: "ANTHROPIC" });
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      expect(toReasoningMode(state.settings.answers)).toBe("anthropic");
    });

    it("Own key lands on Gemini when no key is stored anywhere", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );
      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      expect(toReasoningMode(state.settings.answers)).toBe("gemini");
    });

    it("the provider select stores the matching reasoning mode and swaps the key panel", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("gemini") }),
      );
      await openSection(user, "Answers");

      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
      expect(toReasoningMode(state.settings.answers)).toBe("anthropic");
      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-gemini")).not.toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
    });

    it("opens the local model list, without changing the engine, when a link names it", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="localModel" />,
        settings({ answers: answersFor("gemini") }),
      );

      expect(screen.getByRole("heading", { level: 1, name: "Answers" })).toBeInTheDocument();
      expect(await screen.findByTestId("language-model-section")).toBeInTheDocument();
      await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
      expect(toReasoningMode(state.settings.answers)).toBe("gemini");
    });

    it("opens the panel of the provider a key link names", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      installFakeApi({ anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="anthropicKey" />,
        settings({ answers: answersFor("anthropic") }),
      );
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
      await waitFor(() => expect(screen.getByLabelText("Anthropic API key")).toHaveFocus());
    });

    it("says on the Own key card whether the provider's key is saved", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("gemini") }),
      );
      await openSection(user, "Answers");
      const card = screen.getByRole("radio", { name: /^Own key/ });
      await waitFor(() => expect(card).toHaveTextContent("Gemini · no key yet"));
      await user.type(screen.getByLabelText("Gemini API key"), "a-fake-key");
      await user.click(within(geminiRow()).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(card).toHaveTextContent("Gemini · key saved"));
    });

    it("states that confidential profiles answer on This Mac", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");
      expect(screen.getByTestId("confidential-note")).toHaveTextContent(
        "Confidential profiles always answer on This Mac",
      );
    });

    it("Own key opens the full form and writes BYOK answers, with no 'Coming soon' on the card or the key row", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { answers: answersFor("local-llama") } });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );

      await openSection(user, "Answers");
      const ownKey = screen.getByRole("radio", { name: /^Own key/ });
      expect(ownKey).not.toHaveTextContent("Coming soon");

      await user.click(ownKey);
      expect(state.settings.answers).toMatchObject({
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
      });
      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(state.settings.answers).toMatchObject({ tier: "BYOK", vendor: "ANTHROPIC" });
      expect(
        within(screen.getByTestId("api-key-row-anthropic")).queryByText("Coming soon"),
      ).toBeNull();
    });

    it("Answers shows three cards; choosing Own key stores tier BYOK with the first vendor's model", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { answers: answersFor("local-llama") } });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );
      await openSection(user, "Answers");

      const group = screen.getByRole("radiogroup", { name: "Where answers run" });
      expect(within(group).getAllByRole("radio")).toHaveLength(3);
      expect(screen.getByTestId("tier-cloud")).toBeDisabled();
      expect(screen.getByTestId("tier-cloud")).toHaveTextContent("Coming soon");
      expect(screen.getByText(/^Yui Cloud is coming soon/)).toBeInTheDocument();

      await user.click(screen.getByTestId("tier-byok"));
      expect(state.settings.answers).toMatchObject({
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
      });
    });

    it("the Provider select switches vendor and the key row shows the full form (field, Save; Test and Remove once saved)", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ openaiHasKey: true, anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("gemini") }),
      );
      await openSection(user, "Answers");

      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "OPENAI");
      expect(state.settings.answers).toMatchObject({
        tier: "BYOK",
        vendor: "OPENAI",
        modelId: "gpt-6.1-sol",
      });
      const saved = within(await screen.findByTestId("api-key-row-openai"));
      expect(await saved.findByRole("button", { name: "Test" })).toBeInTheDocument();
      expect(saved.getByRole("button", { name: "Remove" })).toBeInTheDocument();

      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
      const empty = within(await screen.findByTestId("api-key-row-anthropic"));
      expect(
        await empty.findByPlaceholderText("Paste your key · starts with sk-ant-"),
      ).toBeInTheDocument();
      expect(empty.getByRole("button", { name: "Save" })).toBeInTheDocument();
    });

    it("the Model select lists the vendor's one model, disabled", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("anthropic") }),
      );
      await openSection(user, "Answers");

      const model = screen.getByRole("combobox", { name: "Model" });
      // Disabled, so its list never opens: the trigger alone shows the one model.
      expect(model).toBeDisabled();
      expectSelectValue(model, "claude-sonnet-5-5");
      expect(model).toHaveTextContent("claude-sonnet-5-5");
    });

    it("draws no effort selects: nothing is editable there yet, so Settings does not show them", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("gemini") }),
      );
      await openSection(user, "Answers");
      expect(screen.queryByTestId("effort-fields")).not.toBeInTheDocument();
      expect(screen.queryByRole("combobox", { name: "Short answers" })).not.toBeInTheDocument();
    });

    it("marks Answers with Key while BYOK is chosen and the vendor has no key", async () => {
      installFakeApi({ openaiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("openai") }),
      );
      await waitFor(() =>
        expect(
          within(within(sectionNav()).getByRole("button", { name: /^Answers/ })).getByText("Key"),
        ).toBeInTheDocument(),
      );
    });

    it("draws every API key row as the full form: a place to paste a key, and Save", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false, openaiHasKey: false, anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );

      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      for (const id of ["gemini", "openai", "anthropic"]) {
        await selectOption(
          user,
          screen.getByRole("combobox", { name: "Provider" }),
          id.toUpperCase(),
        );
        const row = within(screen.getByTestId(`api-key-row-${id}`));
        expect(row.queryByText("Coming soon")).toBeNull();
        expect(row.getByPlaceholderText(/^Paste your key · starts with /)).toBeInTheDocument();
        expect(row.getByRole("button", { name: "Save" })).toBeInTheDocument();
      }
    });

    it("says local answers are slower and make the Mac work harder, in the language-model section", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("local-llama") }),
      );

      await openSection(user, "Answers");
      expect(
        within(screen.getByTestId("language-model-section")).getByTestId("local-slow-note"),
      ).toHaveTextContent(/^Local models answer noticeably slower than cloud ones/);
    });

    it("Session recaps: 'Same as answers' drops the stored recap, 'On this Mac' stores a local one", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ answers: answersFor("gemini") }),
      );
      await openSection(user, "Answers");

      const group = within(screen.getByRole("radiogroup", { name: "Session recaps" }));
      expect(group.getByRole("radio", { name: "Same as answers" })).toBeChecked();
      expect(
        screen.getByText("The end-of-session summary uses the same AI as your answers."),
      ).toBeInTheDocument();

      await user.click(group.getByRole("radio", { name: "On this Mac" }));
      expect(state.settings.answers.recap).toEqual({
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: DEFAULT_LLM_MODEL_ID,
      });
      expect(group.getByRole("radio", { name: "On this Mac" })).toBeChecked();
      expect(
        screen.getByText(/^The end-of-session summary is written on this Mac/),
      ).toBeInTheDocument();

      await user.click(group.getByRole("radio", { name: "Same as answers" }));
      expect(state.settings.answers.recap).toBeUndefined();
    });

    it("Session recaps names a cloud recap stored by an earlier build that follows neither option", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({
          answers: {
            ...answersFor("anthropic"),
            recap: { tier: "BYOK", vendor: "GEMINI", modelId: "gemini-3.8-flash" },
          },
        }),
      );
      await openSection(user, "Answers");

      const group = within(screen.getByRole("radiogroup", { name: "Session recaps" }));
      expect(group.getByRole("radio", { name: "Same as answers" })).not.toBeChecked();
      expect(group.getByRole("radio", { name: "On this Mac" })).not.toBeChecked();
      expect(screen.getByText(/^Recaps run on Gemini, a choice made before/)).toBeInTheDocument();
    });

    it("names the confidential profiles that always answer on This Mac", async () => {
      const user = userEvent.setup();
      installFakeApi({
        profiles: [
          { name: "Interview", confidential: true },
          { name: "Team meeting", confidential: false },
        ],
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");
      await waitFor(() =>
        expect(screen.getByTestId("confidential-note")).toHaveTextContent(
          "Interview is marked confidential, so its answers always run on This Mac, whatever is chosen here.",
        ),
      );
    });

    it("shows 'Not set' with no Gemini key configured, and saving one flips it to 'Saved on this Mac'", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await waitFor(() => expect(within(geminiRow()).getByText("Not set")).toBeInTheDocument());

      await user.type(screen.getByLabelText("Gemini API key"), "a-fake-key");
      await user.click(within(geminiRow()).getByRole("button", { name: "Save" }));

      await waitFor(() =>
        expect(within(geminiRow()).getByText("Saved on this Mac")).toBeInTheDocument(),
      );
      expect(state.geminiHasKey).toBe(true);
    });

    it("shows the saved-key card with a key already configured, and Remove clears it", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await waitFor(() =>
        expect(within(geminiRow()).getByText("Saved on this Mac")).toBeInTheDocument(),
      );
      expect(screen.getByTestId("api-key-saved-gemini")).toBeInTheDocument();
      // The key itself never crosses back from main, so nothing of it is drawn.
      expect(screen.queryByText(/a-fake-key|AIza/)).not.toBeInTheDocument();

      await user.click(within(geminiRow()).getByRole("button", { name: "Remove" }));

      await waitFor(() => expect(within(geminiRow()).getByText("Not set")).toBeInTheDocument());
      expect(state.geminiHasKey).toBe(false);
    });

    it("Test makes one real call and says which model answered", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));

      expect(await screen.findByRole("status")).toHaveTextContent("Works · gemini-3.8-flash");
    });

    it("Test passes the key and warns, without failing it, when only a fallback model is busy", async () => {
      const user = userEvent.setup();
      installFakeApi({
        geminiHasKey: true,
        geminiVerifyResult: {
          ok: true,
          model: "gemini-3.8-flash",
          models: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
          warnings: [{ model: "gemini-3.5-flash-lite", message: "503 UNAVAILABLE" }],
        },
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));

      const row = geminiRow();
      expect(await within(row).findByText("Works · gemini-3.8-flash")).toBeInTheDocument();
      expect(
        within(row).getByText(
          "gemini-3.5-flash-lite is busy right now. It is only used when the main model fails.",
        ),
      ).toBeInTheDocument();
      expect(within(row).queryByRole("alert")).not.toBeInTheDocument();
    });

    it("Test shows Google's own refusal, verbatim, when the key is not accepted", async () => {
      const user = userEvent.setup();
      installFakeApi({
        geminiHasKey: true,
        geminiVerifyResult: {
          ok: false,
          message: "API key not valid. Please pass a valid API key.",
        },
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "API key not valid. Please pass a valid API key.",
      );
    });

    it("discards a pending verdict after replacing the key", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: true });
      let resolve!: (result: { ok: true; model: string }) => void;
      vi.spyOn(window.api.credentials, "geminiVerifyKey").mockImplementation(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));
      await user.click(within(geminiRow()).getByRole("button", { name: "Remove" }));
      await user.type(await screen.findByLabelText("Gemini API key"), "replacement-key");
      await user.click(within(geminiRow()).getByRole("button", { name: "Save" }));
      await act(async () => resolve({ ok: true, model: "old-key-model" }));
      expect(screen.queryByText(/Works/)).not.toBeInTheDocument();
      expect(within(geminiRow()).getByRole("button", { name: "Test" })).toBeEnabled();
    });

    it("shows IPC failures and allows retrying", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: true });
      vi.spyOn(window.api.credentials, "geminiVerifyKey").mockRejectedValueOnce(
        new Error("IPC unavailable"),
      );
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("IPC unavailable");
      expect(within(geminiRow()).getByRole("button", { name: "Test" })).toBeEnabled();
    });

    it("there is no Test without a key — nothing to test", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await waitFor(() => expect(within(geminiRow()).getByText("Not set")).toBeInTheDocument());
      expect(within(geminiRow()).queryByRole("button", { name: "Test" })).not.toBeInTheDocument();
    });

    it("Replace opens the field over the stored key; Cancel keeps the key, 'Save new key' swaps it", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");

      await user.click(await within(geminiRow()).findByRole("button", { name: "Replace" }));
      expect(screen.getByLabelText("Gemini API key")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-saved-gemini")).not.toBeInTheDocument();

      await user.click(within(geminiRow()).getByRole("button", { name: "Cancel" }));
      expect(screen.getByTestId("api-key-saved-gemini")).toBeInTheDocument();
      expect(state.geminiHasKey).toBe(true);

      await user.click(within(geminiRow()).getByRole("button", { name: "Replace" }));
      await user.type(screen.getByLabelText("Gemini API key"), "AIza-new-key");
      await user.click(within(geminiRow()).getByRole("button", { name: "Save new key" }));
      expect(screen.getByTestId("api-key-saved-gemini")).toBeInTheDocument();
      expect(state.geminiHasKey).toBe(true);
    });

    it("warns, without blocking Save, when the draft does not start the way the provider's keys do", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");

      await user.type(screen.getByLabelText("Gemini API key"), "sk-ant-pasted-the-wrong-one");
      expect(
        within(geminiRow()).getByText(/^Keys from this provider usually start with AIza/),
      ).toBeInTheDocument();
      expect(within(geminiRow()).getByRole("button", { name: "Save" })).toBeEnabled();
    });

    it("a refused key is badged Rejected beside the provider's own message", async () => {
      const user = userEvent.setup();
      installFakeApi({
        geminiHasKey: true,
        geminiVerifyResult: { ok: false, message: "API key not valid." },
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());
      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("API key not valid.");
      expect(within(geminiRow()).getByText("Rejected")).toBeInTheDocument();
    });

    it("lands on the key row, input focused, when opened for it from another screen", async () => {
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="geminiKey" />,
        settings(),
      );

      await waitFor(() => expect(screen.getByLabelText("Gemini API key")).toHaveFocus());
      expect(scrollIntoView).toHaveBeenCalled();
    });

    it("has its own Anthropic key row that saves, tests and lands focused (ADR-0031)", async () => {
      const user = userEvent.setup();
      Element.prototype.scrollIntoView = vi.fn();
      const state = installFakeApi({ anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="anthropicKey" />,
        settings(),
      );

      await waitFor(() => expect(screen.getByLabelText("Anthropic API key")).toHaveFocus());
      const row = screen.getByTestId("api-key-row-anthropic");
      await user.type(screen.getByLabelText("Anthropic API key"), "sk-ant-fake");
      await user.click(within(row).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(within(row).getByText("Saved on this Mac")).toBeInTheDocument());
      expect(state.anthropicHasKey).toBe(true);

      await user.click(within(row).getByRole("button", { name: "Test" }));
      expect(await within(row).findByRole("status")).toHaveTextContent("Works · claude-sonnet-5-5");
    });
  });

  describe("audio and screen permissions", () => {
    it("shows the real macOS status on the microphone and screen rows", async () => {
      const user = userEvent.setup();
      installFakeApi({ permissionStatus: { microphone: "denied", screen: "granted" } });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Audio and screen");
      const mic = screen.getByTestId("settings-audio-microphone");
      const display = screen.getByTestId("settings-audio-screen");
      await waitFor(() => expect(within(mic).getByText("Denied")).toBeInTheDocument());
      expect(within(display).getByText("Allowed")).toBeInTheDocument();
      // Call audio has no OS status of its own, so it shows none.
      const call = screen.getByTestId("settings-audio-call");
      expect(within(call).queryByText("Allowed")).not.toBeInTheDocument();
      expect(within(call).queryByText("Denied")).not.toBeInTheDocument();
    });

    it("offers Open System Settings only for a permission macOS has not granted", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        permissionStatus: { microphone: "granted", screen: "not-determined" },
      });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Audio and screen");
      const display = screen.getByTestId("settings-audio-screen");
      await user.click(
        await within(display).findByRole("button", { name: "Open System Settings" }),
      );

      expect(state.openSettingsCalls.screen).toBe(1);
      expect(
        within(screen.getByTestId("settings-audio-microphone")).queryByRole("button", {
          name: "Open System Settings",
        }),
      ).not.toBeInTheDocument();
    });

    it("explains that status comes from macOS and never claims the rail follows the display", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Audio and screen");

      expect(
        screen.getByText("Status comes from macOS, not from a switch here."),
      ).toBeInTheDocument();
      expect(screen.queryByText(/rail/i)).not.toBeInTheDocument();
    });

    it("calls onReplayOnboarding when Run setup again is clicked, from the General section", async () => {
      const user = userEvent.setup();
      const onReplayOnboarding = vi.fn();
      installFakeApi();
      renderWithProviders(<SettingsPage onReplayOnboarding={onReplayOnboarding} />, settings());

      await user.click(screen.getByRole("button", { name: "Run setup again" }));

      expect(onReplayOnboarding).toHaveBeenCalledTimes(1);
    });

    it("says the guided setup is not finished when only the old permission onboarding was done", () => {
      installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ hasCompletedOnboarding: true, setupVersion: 0 }),
      );

      expect(screen.getByTestId("setup-status-row")).toHaveTextContent(/Not finished/);
    });

    it("says the guided setup is saved once the wizard saved the current version", () => {
      installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ setupVersion: CURRENT_SETUP_VERSION }),
      );

      expect(screen.getByTestId("setup-status-row")).toHaveTextContent(/Saved/);
      expect(screen.getByTestId("setup-status-row")).not.toHaveTextContent(/Not finished/);
    });
  });
});
