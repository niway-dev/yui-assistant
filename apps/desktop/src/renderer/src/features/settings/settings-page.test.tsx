import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CURRENT_SETUP_VERSION,
  DEFAULT_LLM_MODEL_ID,
  SHORTCUT_DEFINITIONS,
  type AppSettings,
  type SessionSummary,
  type ShortcutSettings,
} from "@shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetCloudAnswers, shipCloudAnswers } from "@renderer/test/cloud-answers";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { expectSelectValue, openSelect, selectOption } from "@renderer/test/select";
import { SettingsPage } from "./settings-page";

// Cloud answers are "Coming soon" (ADR-0068). The key rows and the cloud
// recap engine stay covered for the day they ship: a test that calls
// `shipCloudAnswers()` runs as if they had.
vi.mock("@shared/types", async (importOriginal) =>
  (await import("@renderer/test/cloud-answers")).withCloudAnswersSwitch(await importOriginal()),
);
afterEach(resetCloudAnswers);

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
    reasoningMode: "gemini",
    localReasoningModelId: DEFAULT_LLM_MODEL_ID,
    recapReasoningMode: "local-llama",
    microphoneDeviceId: null,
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
    ];

    function navItem(label: string): HTMLElement {
      return within(sectionNav()).getByRole("button", { name: new RegExp(`^${label}`) });
    }

    it("lists the seven sections in order and opens General with its header", async () => {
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
      shipCloudAnswers();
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
          "Where answers are generated. Transcription is separate and always local.",
        ),
      ).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText("OpenAI API key")).toHaveFocus());
    });

    it("marks General while Yui is visible in screen share", () => {
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings(), true);

      expect(within(navItem("General")).getByText("Visible")).toBeInTheDocument();
    });

    it("marks Answers while the chosen cloud engine has no key, and clears it once one is saved", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "gemini" }),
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
        settings({ reasoningMode: "local-llama" }),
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

    it("Privacy and data states where things are kept and offers no folder or retention control", async () => {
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
        settings({ transcriptionMode: "local-parakeet", reasoningMode: "gemini" }),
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
      expect(state.settings.reasoningMode).toBe("local-llama");
      expect(screen.getByRole("radio", { name: /^This Mac/ })).toBeChecked();
      expect(screen.getByTestId("language-model-section")).toBeInTheDocument();
      expect(screen.queryByTestId("own-key-panel")).not.toBeInTheDocument();
    });

    it("shows only the chosen engine's details", async () => {
      const user = userEvent.setup();
      installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "openai" }),
      );
      await openSection(user, "Answers");

      expect(screen.getByTestId("own-key-panel")).toBeInTheDocument();
      expectSelectValue(screen.getByLabelText("Provider"), "openai");
      expect(screen.getByTestId("api-key-row-openai")).toBeInTheDocument();
      expect(screen.queryByTestId("language-model-section")).not.toBeInTheDocument();
    });

    it("Own key lands on the first provider with a stored key", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi({ openaiHasKey: true });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "local-llama" }),
      );
      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      // No provider was chosen before, so it lands on the first one with a stored key.
      expect(state.settings.reasoningMode).toBe("openai");
      expectSelectValue(screen.getByLabelText("Provider"), "openai");
    });

    it("Own key lands on Gemini when no key is stored anywhere", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "local-llama" }),
      );
      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      expect(state.settings.reasoningMode).toBe("gemini");
    });

    it("the provider select stores the matching reasoning mode and swaps the key panel", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "gemini" }),
      );
      await openSection(user, "Answers");

      await selectOption(user, screen.getByLabelText("Provider"), "anthropic");
      expect(state.settings.reasoningMode).toBe("anthropic");
      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-gemini")).not.toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
    });

    it("opens the local model list, without changing the engine, when a link names it", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="localModel" />,
        settings({ reasoningMode: "gemini" }),
      );

      expect(screen.getByRole("heading", { level: 1, name: "Answers" })).toBeInTheDocument();
      expect(await screen.findByTestId("language-model-section")).toBeInTheDocument();
      await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
      expect(state.settings.reasoningMode).toBe("gemini");
    });

    it("opens the panel of the provider a key link names", async () => {
      shipCloudAnswers();
      Element.prototype.scrollIntoView = vi.fn();
      installFakeApi({ anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} focusSection="anthropicKey" />,
        settings({ reasoningMode: "anthropic" }),
      );
      expectSelectValue(screen.getByLabelText("Provider"), "anthropic");
      await waitFor(() => expect(screen.getByLabelText("Anthropic API key")).toHaveFocus());
    });

    it("says on the Own key card whether the provider's key is saved", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "gemini" }),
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

    it("draws Own key as 'Coming soon' and never stores a cloud engine from it", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { reasoningMode: "local-llama" } });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "local-llama" }),
      );

      await openSection(user, "Answers");
      const ownKey = screen.getByRole("radio", { name: /^Own key/ });
      expect(ownKey).toHaveTextContent("Coming soon");
      expect(screen.getByTestId("settings-cloud-coming-soon")).toHaveTextContent(
        "Cloud answers are coming soon. Until then, every answer and recap runs on this Mac.",
      );

      // The panel still opens, so a key saved earlier can be removed.
      await user.click(ownKey);
      await selectOption(user, screen.getByLabelText("Provider"), "anthropic");
      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(state.settings.reasoningMode).toBe("local-llama");
      expect(screen.getByRole("radio", { name: /^This Mac/ })).toBeChecked();
    });

    it("lists every cloud recap engine disabled with 'Coming soon'", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      const select = await openSelect(user, screen.getByLabelText("Recap engine"));
      expect(select.getByRole("option", { name: "This Mac" })).not.toHaveAttribute("aria-disabled");
      for (const cloud of ["Gemini (cloud)", "OpenAI (cloud)", "Anthropic (cloud)"]) {
        expect(select.getByRole("option", { name: `${cloud} — Coming soon` })).toHaveAttribute(
          "aria-disabled",
          "true",
        );
      }
      await user.keyboard("{Escape}");
    });

    it("draws every API key row as 'Coming soon', with no way to paste or test a key", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false, openaiHasKey: false, anthropicHasKey: false });
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "local-llama" }),
      );

      await openSection(user, "Answers");
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      for (const id of ["gemini", "openai", "anthropic"]) {
        await selectOption(user, screen.getByLabelText("Provider"), id);
        const row = within(screen.getByTestId(`api-key-row-${id}`));
        expect(row.getByText("Coming soon")).toBeInTheDocument();
        expect(row.getByText(/so this key is not used yet/)).toBeInTheDocument();
        expect(row.queryByRole("textbox")).toBeNull();
        expect(row.queryByPlaceholderText("Paste your API key")).toBeNull();
        expect(row.queryByRole("button")).toBeNull();
      }
    });

    it("keeps Remove for a key saved before cloud answers were paused, and never offers Test", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      const row = within(geminiRow());
      await user.click(await row.findByRole("button", { name: "Remove" }));

      expect(row.queryByRole("button", { name: "Test" })).toBeNull();
      await waitFor(() => expect(state.geminiHasKey).toBe(false));
      expect(row.queryByRole("button", { name: "Remove" })).toBeNull();
    });

    it("says local answers are slower and make the Mac work harder, in the language-model section", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "local-llama" }),
      );

      await openSection(user, "Answers");
      expect(
        within(screen.getByTestId("language-model-section")).getByTestId("local-slow-note"),
      ).toHaveTextContent(/^Local models answer noticeably slower than cloud ones/);
    });

    it("shows the persisted recap engine and persists a change to it through the bridge", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ recapReasoningMode: "local-llama" }),
      );

      await openSection(user, "Answers");

      expectSelectValue(screen.getByLabelText("Recap engine"), "local-llama");

      await selectOption(user, screen.getByLabelText("Recap engine"), "gemini");
      expect(state.settings.recapReasoningMode).toBe("gemini");
    });

    it("shows 'Not set' with no Gemini key configured, and saving one flips it to 'Set'", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await waitFor(() => expect(within(geminiRow()).getByText("Not set")).toBeInTheDocument());

      await user.type(screen.getByLabelText("Gemini API key"), "a-fake-key");
      await user.click(within(geminiRow()).getByRole("button", { name: "Save" }));

      await waitFor(() => expect(within(geminiRow()).getByText("Set")).toBeInTheDocument());
      expect(state.geminiHasKey).toBe(true);
    });

    it("shows 'Set' with a key already configured, and Remove clears it", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await waitFor(() => expect(within(geminiRow()).getByText("Set")).toBeInTheDocument());

      await user.click(within(geminiRow()).getByRole("button", { name: "Remove" }));

      await waitFor(() => expect(within(geminiRow()).getByText("Not set")).toBeInTheDocument());
      expect(state.geminiHasKey).toBe(false);
    });

    it("Test makes one real call and says which model answered", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: true });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));

      expect(await screen.findByRole("status")).toHaveTextContent("Works · gemini-3.8-flash");
    });

    it("Test passes the key and warns, without failing it, when only a fallback model is busy", async () => {
      shipCloudAnswers();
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
      shipCloudAnswers();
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
      shipCloudAnswers();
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
      shipCloudAnswers();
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
      shipCloudAnswers();
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openSection(user, "Answers");
      await waitFor(() => expect(within(geminiRow()).getByText("Not set")).toBeInTheDocument());
      expect(within(geminiRow()).queryByRole("button", { name: "Test" })).not.toBeInTheDocument();
    });

    it("lands on the key row, input focused, when opened for it from another screen", async () => {
      shipCloudAnswers();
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
      shipCloudAnswers();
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
      await waitFor(() => expect(within(row).getByText("Set")).toBeInTheDocument());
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
