import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CURRENT_SETUP_VERSION,
  DEFAULT_LLM_MODEL_ID,
  SHORTCUT_DEFINITIONS,
  type AppSettings,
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

/** Opens one of the page's section groups by its nav label — only the active group's controls are in the DOM. */
async function openGroup(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await user.click(screen.getByRole("button", { name }));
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

    const toggle = await screen.findByLabelText("Click-through", { exact: false });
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

    await openGroup(user, "Shortcuts");

    expect(screen.getByText("Show or hide the panel")).toBeInTheDocument();
    expect(screen.getByText("Assist me")).toBeInTheDocument();
    expect(screen.getByText("Assist me with a screenshot")).toBeInTheDocument();
    expect(screen.queryByText("Toggle click-through")).not.toBeInTheDocument();
    // The test harness seeds "mac" by default (`renderWithProviders`'s own
    // doc comment) — no separator, and CommandOrControl reads as ⌘ alone.
    expect(screen.getByText("⌘K")).toBeInTheDocument();

    // Lets the permission-status/displays fetch this page also kicks off
    // settle, so it isn't left pending past the end of this test.
    await openGroup(user, "Permissions");
    await waitFor(() => expect(screen.getAllByText("Granted")).toHaveLength(2));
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

    await openGroup(user, "Shortcuts");

    expect(screen.getAllByRole("alert")).toHaveLength(1);

    await openGroup(user, "Capture");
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

      await openGroup(user, "Capture");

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

      await openGroup(user, "Capture");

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

      await openGroup(user, "Capture");

      expectSelectValue(screen.getByLabelText("Capture display"), "");

      await openGroup(user, "Permissions");
      await waitFor(() => expect(screen.getAllByText("Granted")).toHaveLength(2));
    });
  });

  describe("reasoning and transcription (Phase 8; D14's two independent axes)", () => {
    it("shows the persisted modes and persists a change to each through the bridge", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ transcriptionMode: "local-parakeet", reasoningMode: "gemini" }),
      );

      await openGroup(user, "Transcription");
      expectSelectValue(screen.getByLabelText("Transcription"), "local-parakeet");
      // Listed, named for what it is, and not selectable (owner decision
      // 2026-10-13): nothing implements it.
      const transcription = await openSelect(user, screen.getByLabelText("Transcription"));
      expect(
        transcription.getByRole("option", { name: "Local model (Parakeet)" }),
      ).not.toHaveAttribute("aria-disabled");
      expect(
        transcription.getByRole("option", { name: "Gemini Live (not built yet)" }),
      ).toHaveAttribute("aria-disabled", "true");
      await user.keyboard("{Escape}");
      expect(state.settings.transcriptionMode).toBe("local-parakeet");

      await openGroup(user, "Reasoning");
      expectSelectValue(screen.getByLabelText("Reasoning"), "gemini");
      await selectOption(user, screen.getByLabelText("Reasoning"), "local-llama");
      expect(state.settings.reasoningMode).toBe("local-llama");
    });

    it("lists every cloud engine disabled with 'Coming soon', for answers and recaps", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <SettingsPage onReplayOnboarding={vi.fn()} />,
        settings({ reasoningMode: "local-llama" }),
      );

      await openGroup(user, "Reasoning");
      for (const label of ["Reasoning", "Recap engine"]) {
        const select = await openSelect(user, screen.getByLabelText(label));
        expect(select.getByRole("option", { name: "This Mac" })).not.toHaveAttribute(
          "aria-disabled",
        );
        for (const cloud of ["Gemini (cloud)", "OpenAI (cloud)", "Anthropic (cloud)"]) {
          expect(select.getByRole("option", { name: `${cloud} — Coming soon` })).toHaveAttribute(
            "aria-disabled",
            "true",
          );
        }
        await user.keyboard("{Escape}");
      }
      expect(screen.getByTestId("settings-cloud-coming-soon")).toHaveTextContent(
        "Cloud answers are coming soon. Until then, every answer and recap runs on this Mac.",
      );
    });

    it("draws every API key row as 'Coming soon', with no way to paste or test a key", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false, openaiHasKey: false, anthropicHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openGroup(user, "Reasoning");
      for (const id of ["gemini", "openai", "anthropic"]) {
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

      await openGroup(user, "Reasoning");
      const row = within(geminiRow());
      await user.click(await row.findByRole("button", { name: "Remove" }));

      expect(row.queryByRole("button", { name: "Test" })).toBeNull();
      await waitFor(() => expect(state.geminiHasKey).toBe(false));
      expect(row.queryByRole("button", { name: "Remove" })).toBeNull();
    });

    it("says local answers are slower and make the Mac work harder, in the language-model section", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openGroup(user, "Reasoning");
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

      await openGroup(user, "Reasoning");

      expectSelectValue(screen.getByLabelText("Recap engine"), "local-llama");

      await selectOption(user, screen.getByLabelText("Recap engine"), "gemini");
      expect(state.settings.recapReasoningMode).toBe("gemini");
    });

    it("shows 'Not set' with no Gemini key configured, and saving one flips it to 'Set'", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openGroup(user, "Reasoning");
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

      await openGroup(user, "Reasoning");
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

      await openGroup(user, "Reasoning");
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

      await openGroup(user, "Reasoning");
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

      await openGroup(user, "Reasoning");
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
      await openGroup(user, "Reasoning");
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
      await openGroup(user, "Reasoning");
      await user.click(await within(geminiRow()).findByRole("button", { name: "Test" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("IPC unavailable");
      expect(within(geminiRow()).getByRole("button", { name: "Test" })).toBeEnabled();
    });

    it("there is no Test without a key — nothing to test", async () => {
      shipCloudAnswers();
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openGroup(user, "Reasoning");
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

  describe("permissions section", () => {
    it("shows the real, current status for every permission kind", async () => {
      const user = userEvent.setup();
      installFakeApi({ permissionStatus: { microphone: "denied", screen: "granted" } });
      renderWithProviders(<SettingsPage onReplayOnboarding={vi.fn()} />, settings());

      await openGroup(user, "Permissions");
      await waitFor(() => expect(screen.getByText("Denied")).toBeInTheDocument());
      expect(screen.getByText("Granted")).toBeInTheDocument();
    });

    it("calls onReplayOnboarding when Run setup again is clicked, from the General group", async () => {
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
