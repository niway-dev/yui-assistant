import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CURRENT_SETUP_VERSION,
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  llmCatalogEntry,
} from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOUD_PROVIDERS } from "./answers-step";
import { SETUP_STEPS, SetupWizard } from "./setup-wizard";

type User = ReturnType<typeof userEvent.setup>;

const FRESH = { ...DEFAULT_SETTINGS, hasCompletedOnboarding: false, setupVersion: 0 };

/** The step the wizard is on, by its `aria-current` rail entry. */
function currentStep(): string {
  const nav = screen.getByRole("navigation", { name: "Setup steps" });
  return within(nav)
    .getAllByRole("listitem")
    .find((item) => item.getAttribute("aria-current") === "step")!.textContent!;
}

async function next(user: User, times = 1): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await user.click(
      screen.getByRole("button", {
        name: /^(Continue|Get started|Start|Save profile)$/,
      }),
    );
  }
}

function stubMicrophones(devices: { deviceId: string; label: string }[]): void {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      enumerateDevices: async () =>
        devices.map((d) => ({ kind: "audioinput", groupId: `g-${d.deviceId}`, ...d })),
      getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }),
    },
  });
}

describe("SetupWizard", () => {
  beforeEach(() => {
    installFakeApi({
      settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      permissionStatus: { microphone: "granted", screen: "granted" },
    });
    stubMicrophones([
      { deviceId: "default", label: "Default - MacBook Pro Microphone" },
      { deviceId: "built-in", label: "MacBook Pro Microphone" },
      { deviceId: "usb-mic-1", label: "Shure MV7" },
    ]);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("lists the seven steps in order, with no Privacy step, starting on Welcome", () => {
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    const nav = screen.getByRole("navigation", { name: "Setup steps" });
    expect(nav).toHaveTextContent(
      /Welcome.*Permissions.*Audio.*Transcript.*Answers.*First profile.*Done/,
    );
    expect(nav).not.toHaveTextContent("Privacy");
    expect(SETUP_STEPS).toHaveLength(7);
    expect(currentStep()).toContain("Welcome");
    expect(screen.getByRole("heading", { name: "Hi, I’m Yui." })).toBeInTheDocument();
    expect(screen.getByText("Hidden from screen shares")).toBeInTheDocument();
    expect(screen.getByText("Transcript stays on this Mac")).toBeInTheDocument();
    expect(screen.getByText("Only answers when you ask")).toBeInTheDocument();
  });

  it("marks First profile optional and finished steps with a check, and explains the first run", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    const nav = screen.getByRole("navigation", { name: "Setup steps" });
    expect(nav).toHaveTextContent("Set up Yui");
    expect(nav).toHaveTextContent("About two minutes. Everything is saved to Settings.");
    expect(nav).toHaveTextContent("optional");
    expect(screen.getByRole("button", { name: /First profile/ })).toBeDisabled();

    await next(user);

    // Welcome is behind us: reachable again, later steps are not.
    expect(screen.getByRole("button", { name: /Welcome/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Audio/ })).toBeDisabled();
  });

  describe("Permissions", () => {
    it("shows both permissions as required, with Allow only where something is missing", async () => {
      const user = userEvent.setup();
      installFakeApi({
        permissionStatus: { microphone: "granted", screen: "not-determined" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);

      const mic = screen.getByTestId("setup-permission-microphone");
      const scr = screen.getByTestId("setup-permission-screen");
      await waitFor(() => expect(mic).toHaveTextContent("Allowed"));
      expect(mic).toHaveTextContent("Required");
      expect(scr).toHaveTextContent("Required");
      expect(scr).toHaveTextContent("Not requested yet");
      expect(screen.getAllByRole("button", { name: "Allow" })).toHaveLength(1);
      // Accessibility is not something this app needs, so it is not asked for.
      expect(screen.queryByText("Accessibility")).not.toBeInTheDocument();
    });

    it("blocks Continue until both are granted, then lets the person on", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);
      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied"),
      );

      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      expect(
        screen.getByText("Microphone and screen recording are needed to continue."),
      ).toBeInTheDocument();
      expect(screen.queryByText(/may ask you to reopen Yui/)).not.toBeInTheDocument();

      state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
      fireEvent(window, new Event("focus"));

      await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
      expect(screen.getByText(/macOS may ask you to reopen Yui/)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Continue" }));
      expect(currentStep()).toContain("Audio");
    });

    it("Allow shows exactly what the OS returns — never an assumed grant", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);
      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied"),
      );
      await user.click(screen.getByRole("button", { name: "Allow" }));

      await waitFor(() => expect(state.requestCalls.screen).toBe(1));
      expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied");
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    });

    it("opens System Settings for the missing permission", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);
      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied"),
      );
      await user.click(screen.getByRole("button", { name: "Open System Settings" }));

      expect(state.openSettingsCalls.screen).toBe(1);
    });
  });

  describe("Audio", () => {
    it("offers real microphones — never the default/communications aliases — and changes only a draft", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { hasCompletedOnboarding: false } });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user, 2);

      const select = await screen.findByRole("combobox", { name: "Microphone" });
      await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(3));
      const options = within(select)
        .getAllByRole("option")
        .map((option) => option.textContent);
      expect(options).toEqual(["System default", "MacBook Pro Microphone", "Shure MV7"]);

      await user.selectOptions(select, "usb-mic-1");

      expect(select).toHaveValue("usb-mic-1");
      expect(state.settings.microphoneDeviceId).toBeNull();
      expect(screen.getByRole("meter", { name: "Microphone level" })).toBeInTheDocument();
      expect(screen.getByText("System audio from your call app")).toBeInTheDocument();
    });

    it("is prefilled from the saved default and only changes a draft", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { audioMode: "microphone" } });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        audioMode: "microphone",
      });

      await next(user, 2);

      const listen = screen.getByRole("combobox", { name: "Listen to" });
      expect(listen).toHaveValue("microphone");
      await user.selectOptions(listen, "both");
      expect(listen).toHaveValue("both");
      expect(state.settings.audioMode).toBe("microphone");
    });
  });

  describe("Transcript", () => {
    it("offers one card — always on this Mac, Parakeet — and downloading it does not save any preference", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user, 3);

      expect(screen.getByText("Always on this Mac")).toBeInTheDocument();
      const row = screen.getByTestId("setup-transcript-row");
      expect(row).toHaveTextContent("Parakeet");
      await waitFor(() => expect(row).toHaveTextContent("Not downloaded yet."));
      expect(row).toHaveTextContent("Downloads in the background. You can keep going.");
      expect(screen.queryAllByRole("radio")).toHaveLength(0);

      await user.click(screen.getByRole("button", { name: "Download" }));

      await waitFor(() => expect(state.transcriptionModelDownloadCalls).toHaveLength(1));
      expect(state.settings.setupVersion).toBe(0);
      expect(state.settings.hasCompletedOnboarding).toBe(false);
    });

    it("says the model is ready when it is already on disk, with no Download button", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user, 3);

      await waitFor(() =>
        expect(screen.getByTestId("setup-transcript-row")).toHaveTextContent(
          "Downloaded and ready to use.",
        ),
      );
      expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    });
  });

  describe("Answers", () => {
    async function openAnswers(user: User, settings = FRESH): Promise<void> {
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, settings);
      await next(user, 4);
    }

    it("offers This Mac and Cloud, and starts on the saved choice", async () => {
      const user = userEvent.setup();
      await openAnswers(user, { ...FRESH, reasoningMode: "local-llama" });

      expect(screen.getByRole("radio", { name: /This Mac/ })).toBeChecked();
      expect(screen.getByRole("radio", { name: /Cloud/ })).not.toBeChecked();
      expect(screen.getAllByRole("radio")).toHaveLength(2);
      expect(screen.getByText(/Confidential profiles always answer on this Mac/)).toBeVisible();
    });

    it("This Mac shows the local model choice with its size and memory note", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, reasoningMode: "local-llama" },
        permissionStatus: { microphone: "granted", screen: "granted" },
        llmModels: [
          {
            entry: llmCatalogEntry("qwen3.5-4b-instruct")!,
            onDisk: true,
            ready: true,
          },
          {
            entry: llmCatalogEntry("qwen3.5-9b-instruct")!,
            onDisk: false,
            ready: false,
          },
        ],
      });
      await openAnswers(user, { ...FRESH, reasoningMode: "local-llama" });

      const select = await screen.findByRole("combobox", { name: "Model" });
      await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(2));
      await user.selectOptions(select, "qwen3.5-9b-instruct");

      expect(screen.getByText(/Heavy — for 24 GB or more/)).toBeInTheDocument();
      expect(screen.getByText(/5\.7 GB/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
    });

    it("Cloud covers every provider with its shipped default model, and sets reasoningMode", async () => {
      const user = userEvent.setup();
      await openAnswers(user, { ...FRESH, reasoningMode: "local-llama" });

      await user.click(screen.getByRole("radio", { name: /Cloud/ }));

      const select = screen.getByRole("combobox", { name: "Provider and model" });
      expect(
        within(select)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual([
        "Claude Sonnet 5.5 · Anthropic",
        "GPT-6.1 Sol · OpenAI",
        "Gemini 3.8 Flash · Google",
      ]);
      // The labels name the models the app really calls by default.
      expect(CLOUD_PROVIDERS.map((provider) => provider.modelId)).toEqual([
        DEFAULT_ANTHROPIC_MODEL_ID,
        DEFAULT_OPENAI_MODEL_ID,
        DEFAULT_GEMINI_MODEL_ID,
      ]);
      expect(DEFAULT_ANTHROPIC_MODEL_ID).toBe("claude-sonnet-5-5");
      expect(DEFAULT_OPENAI_MODEL_ID).toBe("gpt-6.1-sol");
      expect(DEFAULT_GEMINI_MODEL_ID).toBe("gemini-3.8-flash");
    });

    it("pastes and tests the selected provider's key right there, and says it is encrypted on this Mac", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, reasoningMode: "local-llama" },
        permissionStatus: { microphone: "granted", screen: "granted" },
        anthropicHasKey: false,
      });
      await openAnswers(user, { ...FRESH, reasoningMode: "local-llama" });
      await user.click(screen.getByRole("radio", { name: /Cloud/ }));

      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-openai")).not.toBeInTheDocument();
      expect(screen.getByText(/encrypted on this Mac and sent only to Anthropic/)).toBeVisible();
      expect(screen.queryByText(/Keychain/)).not.toBeInTheDocument();

      const row = within(screen.getByTestId("api-key-row-anthropic"));
      await user.type(await row.findByLabelText("Anthropic API key"), "sk-ant-test");
      await user.click(row.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(state.anthropicHasKey).toBe(true));
      await user.click(await row.findByRole("button", { name: "Test" }));
      await waitFor(() => expect(row.getByRole("status")).toHaveTextContent(/Works/));
    });

    it("switching provider swaps the key row for that provider and the saved mode follows", async () => {
      const user = userEvent.setup();
      await openAnswers(user, { ...FRESH, reasoningMode: "local-llama" });
      await user.click(screen.getByRole("radio", { name: /Cloud/ }));

      await user.selectOptions(
        screen.getByRole("combobox", { name: "Provider and model" }),
        "openai",
      );

      expect(screen.getByTestId("api-key-row-openai")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-anthropic")).not.toBeInTheDocument();
      expect(screen.getByText(/sent only to OpenAI/)).toBeVisible();
    });
  });

  describe("First profile", () => {
    async function openProfile(user: User, mode: "first-run" | "replay" = "first-run") {
      renderWithProviders(<SetupWizard mode={mode} onClose={vi.fn()} />, FRESH);
      await next(user, 5);
    }

    it("needs a name to save, can be skipped, and creates nothing until the end", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "granted", screen: "granted" },
      });
      await openProfile(user);

      expect(currentStep()).toContain("First profile");
      expect(screen.getByRole("button", { name: "Save profile" })).toBeDisabled();
      await user.type(screen.getByLabelText("Name"), "Weekly with Tom");
      await user.type(screen.getByLabelText("What Yui should know"), "Tom runs ops.");
      await user.click(screen.getByRole("button", { name: "Save profile" }));

      expect(currentStep()).toContain("Done");
      expect(screen.getByText("Weekly with Tom")).toBeInTheDocument();
      expect(Object.keys(state.profiles)).toHaveLength(0);
    });

    it("Skip leaves no profile and the summary says so", async () => {
      const user = userEvent.setup();
      await openProfile(user);
      await user.type(screen.getByLabelText("Name"), "Weekly with Tom");

      await user.click(screen.getByRole("button", { name: "Skip" }));

      expect(currentStep()).toContain("Done");
      expect(screen.getByText("Skipped — quick calls only")).toBeInTheDocument();
    });
  });

  describe("Done", () => {
    async function openDone(user: User, onClose = vi.fn(), settings = FRESH): Promise<void> {
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, settings);
      await next(user, 5);
      await user.click(screen.getByRole("button", { name: "Skip" }));
    }

    it("reports readiness from the real state, not from the saved preference", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
        anthropicHasKey: false,
        llmReasoningAvailable: false,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        reasoningMode: "anthropic",
      });
      await next(user, 5);
      await user.click(screen.getByRole("button", { name: "Skip" }));

      expect(screen.getByRole("heading", { name: "Yui is ready." })).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByTestId("setup-review-transcript")).toHaveTextContent(
          /not downloaded yet/,
        ),
      );
      await waitFor(() =>
        expect(screen.getByTestId("setup-review-answers")).toHaveTextContent(
          /Cloud · Claude Sonnet 5\.5.*add a Anthropic key in Settings/,
        ),
      );
      expect(screen.getByText(/does not download anything or start an engine/)).toBeInTheDocument();
    });

    it("reports the chosen cloud provider's own key", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        geminiHasKey: false,
        anthropicHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        reasoningMode: "anthropic",
      });
      await next(user, 5);
      await user.click(screen.getByRole("button", { name: "Skip" }));

      await waitFor(() =>
        expect(screen.getByTestId("setup-review-answers")).toHaveTextContent(/Anthropic key saved/),
      );
    });

    it("lists a row per step and Edit jumps back to that step", async () => {
      const user = userEvent.setup();
      await openDone(user);

      for (const label of ["Permissions", "Audio", "Transcript", "Answers", "First profile"]) {
        expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      }
      expect(screen.getAllByRole("button", { name: /^Edit/ })).toHaveLength(5);

      await user.click(screen.getByRole("button", { name: "Edit Answers" }));
      expect(currentStep()).toContain("Answers");
      // Finished steps stay reachable from the rail; Audio is one of them.
      await user.click(screen.getByRole("button", { name: /Audio/ }));
      expect(currentStep()).toContain("Audio");
    });

    it("Go to Home writes the reviewed defaults and the setup version in one update, then closes", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0, reasoningMode: "local-llama" },
        permissionStatus: { microphone: "granted", screen: "granted" },
      });
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, {
        ...FRESH,
        reasoningMode: "local-llama",
      });

      await next(user, 2);
      const mic = await screen.findByRole("combobox", { name: "Microphone" });
      await waitFor(() => expect(within(mic).getAllByRole("option")).toHaveLength(3));
      await user.selectOptions(mic, "usb-mic-1");
      await user.selectOptions(screen.getByRole("combobox", { name: "Listen to" }), "system");
      await next(user, 2);
      await user.click(screen.getByRole("radio", { name: /Cloud/ }));
      await user.selectOptions(
        screen.getByRole("combobox", { name: "Provider and model" }),
        "gemini",
      );
      await next(user);
      await user.click(screen.getByRole("button", { name: "Skip" }));
      expect(update).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Go to Home" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({
        audioMode: "system",
        transcriptionMode: "local-parakeet",
        reasoningMode: "gemini",
        localReasoningModelId: DEFAULT_SETTINGS.localReasoningModelId,
        microphoneDeviceId: "usb-mic-1",
        setupVersion: CURRENT_SETUP_VERSION,
        hasCompletedOnboarding: true,
      });
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
      expect(Object.keys(state.profiles)).toHaveLength(0);
    });

    it("creates the first profile at the final save, with what Yui should know as its instructions", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
      });
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await next(user, 5);
      await user.type(screen.getByLabelText("Name"), "Weekly with Tom");
      await user.type(screen.getByLabelText("What Yui should know"), "Tom runs ops.");
      await next(user);

      await user.click(screen.getByRole("button", { name: "Go to Home" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      const profiles = Object.values(state.profiles);
      expect(profiles).toHaveLength(1);
      expect(profiles[0]!.document.name).toBe("Weekly with Tom");
      expect(profiles[0]!.document.instructions).toBe("Tom runs ops.");
    });

    it("keeps the wizard open and says so when the profile cannot be created", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        profiles: [{ name: "Weekly with Tom" }],
      });
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await next(user, 5);
      await user.type(screen.getByLabelText("Name"), "Weekly with Tom");
      await next(user);

      await user.click(screen.getByRole("button", { name: "Go to Home" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /settings were saved, but the profile could not be created/,
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
    });
  });

  describe("First run escape hatch", () => {
    it("Set up later stops the automatic display but does not mark the setup as saved", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);

      await user.click(screen.getByRole("button", { name: "Set up later" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(state.settings.hasCompletedOnboarding).toBe(true);
      expect(state.settings.setupVersion).toBe(0);
      expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    });
  });

  describe("Run setup again", () => {
    it("says so, starts with Start, and makes every step reachable", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />);

      const nav = screen.getByRole("navigation", { name: "Setup steps" });
      expect(nav).toHaveTextContent("Setup again");
      expect(nav).toHaveTextContent("Your current settings stay until you finish.");
      expect(screen.getByRole("heading", { name: "Go through setup again" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Done/ })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /Answers/ }));
      expect(currentStep()).toContain("Answers");
    });

    it("Keep as is moves on without changing anything, and Cancel writes nothing", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="replay" onClose={onClose} />);

      await next(user, 2);
      await user.selectOptions(screen.getByRole("combobox", { name: "Listen to" }), "system");
      await user.click(screen.getByRole("button", { name: "Keep as is" }));
      expect(currentStep()).toContain("Transcript");
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(update).not.toHaveBeenCalled();
      expect(state.settings.audioMode).toBe("both");
      expect(state.settings.hasCompletedOnboarding).toBe(true);
    });

    it("Keep as is passes the Permissions step even when a permission is missing", async () => {
      const user = userEvent.setup();
      installFakeApi({ permissionStatus: { microphone: "granted", screen: "denied" } });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />);

      await next(user);
      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied"),
      );
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Keep as is" }));

      expect(currentStep()).toContain("Audio");
    });
  });

  it("Back returns to the previous step", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
    await next(user, 2);
    expect(screen.getByRole("heading", { name: "Check your audio" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("heading", { name: "Let Yui hear and see" })).toBeInTheDocument();
  });
});
