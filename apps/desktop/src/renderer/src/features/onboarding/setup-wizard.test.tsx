import { readFileSync } from "node:fs";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CURRENT_SETUP_VERSION,
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  llmCatalogEntry,
} from "@shared/types";
import { App } from "@renderer/app/app";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOUD_PROVIDERS } from "./answers-step";
import { useSetupHandoff } from "./setup-handoff";
import { SETUP_STAGES, SetupWizard } from "./setup-wizard";

// The meter's level is driven by the test: jsdom has no AudioContext, and
// "Heard you" must only follow a level the meter actually saw.
const micLevel = vi.hoisted(() => ({
  value: { level: 0, status: "listening" } as {
    level: number;
    status: "idle" | "listening" | "unavailable";
  },
  /** Every device the meter was asked to open (`enabled` true), in render order. */
  opened: [] as (string | null)[],
}));
vi.mock("@renderer/features/capture/use-mic-level", () => ({
  useMicLevel: (deviceId: string | null, enabled = true) => {
    if (enabled && micLevel.opened.at(-1) !== deviceId) micLevel.opened.push(deviceId);
    return micLevel.value;
  },
}));

type User = ReturnType<typeof userEvent.setup>;

const FRESH = { ...DEFAULT_SETTINGS, hasCompletedOnboarding: false, setupVersion: 0 };

/** The stage the wizard is on, by its `aria-current` rail entry. */
function currentStage(): string {
  const nav = screen.getByRole("navigation", { name: "Setup stages" });
  return within(nav)
    .getAllByRole("listitem")
    .find((item) => item.getAttribute("aria-current") === "step")!.textContent!;
}

function continueButton(): HTMLElement {
  return screen.getByRole("button", { name: "Continue" });
}

/** Stage 1 on a first run: This Mac with the catalog's default model, which needs no key. */
async function chooseThisMac(user: User): Promise<void> {
  await user.click(screen.getByRole("radio", { name: /Answers on this Mac/ }));
}

/** From a fresh first run to the given stage, through stage 1 on This Mac. */
async function reach(user: User, stage: "ready" | "conversation"): Promise<void> {
  await chooseThisMac(user);
  await user.click(continueButton());
  if (stage === "conversation") await user.click(continueButton());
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
    micLevel.value = { level: 0, status: "listening" };
    micLevel.opened = [];
    useSetupHandoff.getState().clear();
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

  it("lists the three stages with their hints, starting on Access, with no managed-AI option", () => {
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    const nav = screen.getByRole("navigation", { name: "Setup stages" });
    expect(nav).toHaveTextContent(
      /Access.*How Yui answers.*Get ready.*Permissions and devices.*First conversation.*Optional personalisation/,
    );
    expect(nav).toHaveTextContent("Hi, I’m Yui.");
    expect(nav).toHaveTextContent("Set up once");
    expect(nav).toHaveTextContent("Everything here can be changed later in Settings.");
    expect(SETUP_STAGES).toHaveLength(3);
    expect(currentStage()).toContain("Access");
    expect(screen.getByText("Stage 1 of 3")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "How would you like to use Yui?" }),
    ).toBeInTheDocument();
    // Two real options, and no promise of a managed service that does not exist.
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByText(/handle AI setup|Yui plan/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /First conversation/ })).toBeDisabled();
  });

  describe("Stage 1, Access", () => {
    it("starts a first run with nothing chosen and Continue disabled", () => {
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      expect(screen.getByRole("radio", { name: /Answers on this Mac/ })).not.toBeChecked();
      expect(screen.getByRole("radio", { name: /Connect a provider key/ })).not.toBeChecked();
      expect(continueButton()).toBeDisabled();
      expect(screen.getByText("Choose one to continue.")).toBeInTheDocument();
    });

    it("Cloud enables Continue only once the selected provider's key is saved", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, reasoningMode: "anthropic" },
        anthropicHasKey: false,
        openaiHasKey: false,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        reasoningMode: "anthropic",
      });

      await user.click(screen.getByRole("radio", { name: /Connect a provider key/ }));
      await waitFor(() =>
        expect(screen.getByText("Finish connecting answers to continue.")).toBeInTheDocument(),
      );
      expect(continueButton()).toBeDisabled();

      const row = within(screen.getByTestId("api-key-row-anthropic"));
      await user.type(await row.findByLabelText("Anthropic API key"), "sk-ant-test");
      await user.click(row.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(continueButton()).toBeEnabled());
      expect(state.anthropicHasKey).toBe(true);
      expect(screen.getByText("Answers connected. You can change this later.")).toBeInTheDocument();

      // Another provider has no key: the gate is per provider, read live.
      await user.selectOptions(
        screen.getByRole("combobox", { name: "Provider and model" }),
        "openai",
      );
      await waitFor(() => expect(continueButton()).toBeDisabled());
    });

    it("This Mac enables Continue as soon as a runnable model is chosen, downloaded or not", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false },
        llmModels: [
          { entry: llmCatalogEntry("qwen3.5-4b-instruct")!, onDisk: false, ready: false },
        ],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await chooseThisMac(user);

      expect(continueButton()).toBeEnabled();
      expect(await screen.findByRole("button", { name: "Download" })).toBeInTheDocument();
    });

    it("This Mac shows the local model choice with its size and memory note", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, reasoningMode: "local-llama" },
        llmModels: [
          { entry: llmCatalogEntry("qwen3.5-4b-instruct")!, onDisk: true, ready: true },
          { entry: llmCatalogEntry("qwen3.5-9b-instruct")!, onDisk: false, ready: false },
        ],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await chooseThisMac(user);

      const select = await screen.findByRole("combobox", { name: "Model" });
      await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(2));
      await user.selectOptions(select, "qwen3.5-9b-instruct");

      expect(screen.getByText(/Heavy — for 24 GB or more/)).toBeInTheDocument();
      expect(screen.getByText(/5\.7 GB/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
      expect(screen.getByText(/Confidential profiles always answer on this Mac/)).toBeVisible();
    });

    it("Cloud covers every provider with its shipped default model", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await user.click(screen.getByRole("radio", { name: /Connect a provider key/ }));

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
      expect(CLOUD_PROVIDERS.map((provider) => provider.modelId)).toEqual([
        DEFAULT_ANTHROPIC_MODEL_ID,
        DEFAULT_OPENAI_MODEL_ID,
        DEFAULT_GEMINI_MODEL_ID,
      ]);
    });

    it("shows one key row for the selected provider, encrypted on this Mac, and swaps it on a switch", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        reasoningMode: "anthropic",
      });
      await user.click(screen.getByRole("radio", { name: /Connect a provider key/ }));

      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-openai")).not.toBeInTheDocument();
      expect(screen.getByText(/encrypted on this Mac and sent only to Anthropic/)).toBeVisible();

      await user.selectOptions(
        screen.getByRole("combobox", { name: "Provider and model" }),
        "openai",
      );

      expect(screen.getByTestId("api-key-row-openai")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-anthropic")).not.toBeInTheDocument();
      expect(screen.getByText(/sent only to OpenAI/)).toBeVisible();
    });

    it("a passed stage gets a check and stays reachable; later stages are not", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await reach(user, "ready");

      expect(currentStage()).toContain("Get ready");
      const access = screen.getByRole("button", { name: /Access/ });
      expect(access).toBeEnabled();
      expect(within(access).getByLabelText("Done")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /First conversation/ })).toBeDisabled();
    });
  });

  describe("Stage 2, Get ready", () => {
    it("shows each permission exactly as the OS reports it, with Allow only where something is missing", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "granted", screen: "not-determined" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const mic = screen.getByTestId("setup-ready-microphone");
      const call = screen.getByTestId("setup-ready-call-audio");
      await waitFor(() => expect(mic).toHaveTextContent("Allowed · System default"));
      expect(call).toHaveTextContent("Not allowed yet · Screen & System Audio Recording");
      expect(call).toHaveTextContent(/Needed to hear the other side/);
      expect(screen.getAllByRole("button", { name: "Allow" })).toHaveLength(1);
      expect(screen.queryByText("Accessibility")).not.toBeInTheDocument();
    });

    it("Allow shows exactly what the OS returns — never an assumed grant", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const call = screen.getByTestId("setup-ready-call-audio");
      await waitFor(() => expect(call).toHaveTextContent("Denied"));
      await user.click(within(call).getByRole("button", { name: "Allow" }));

      await waitFor(() => expect(state.requestCalls.screen).toBe(1));
      expect(call).toHaveTextContent("Denied");
    });

    it("opens System Settings for the missing permission", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "not-determined", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const call = screen.getByTestId("setup-ready-call-audio");
      await waitFor(() => expect(call).toHaveTextContent("Denied"));
      expect(screen.getByTestId("setup-ready-microphone")).toHaveTextContent("Not allowed yet");
      await user.click(within(call).getByRole("button", { name: "Open System Settings" }));

      expect(state.openSettingsCalls.screen).toBe(1);
    });

    it("never blocks Continue, and says All set only once permissions and transcription are really ready", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-call-audio")).toHaveTextContent("Denied"),
      );
      expect(continueButton()).toBeEnabled();
      expect(
        screen.getByText("You can continue while this finishes. Start waits for real readiness."),
      ).toBeInTheDocument();

      state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
      fireEvent(window, new Event("focus"));

      await waitFor(() => expect(screen.getByText("All set for a call.")).toBeInTheDocument());
      expect(screen.getByTestId("setup-ready-call-audio")).toHaveTextContent(
        "Allowed · Screen & System Audio Recording",
      );
    });

    it("offers real microphones — never the default/communications aliases — and changes only a draft", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { hasCompletedOnboarding: false } });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const select = await screen.findByRole("combobox", { name: "Microphone" });
      await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(3));
      expect(
        within(select)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["System default", "MacBook Pro Microphone", "Shure MV7"]);

      await user.selectOptions(select, "usb-mic-1");

      expect(select).toHaveValue("usb-mic-1");
      expect(state.settings.microphoneDeviceId).toBeNull();
      expect(screen.getByTestId("setup-ready-microphone")).toHaveTextContent("Allowed · Shure MV7");
      expect(screen.getByRole("meter", { name: "Microphone level" })).toBeInTheDocument();
    });

    it("opens the meter once, on the saved device, after the device list answers", async () => {
      const user = userEvent.setup();
      installFakeApi({ settings: { microphoneDeviceId: "usb-mic-1" } });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        microphoneDeviceId: "usb-mic-1",
      });
      await user.click(screen.getByRole("button", { name: /Get ready/ }));

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-microphone")).toHaveTextContent(
          "Allowed · Shure MV7",
        ),
      );
      expect(micLevel.opened).toEqual(["usb-mic-1"]);
    });

    it("disables the microphone select when Listen to is System only", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const select = await screen.findByRole("combobox", { name: "Microphone" });
      expect(select).toBeEnabled();
      await user.selectOptions(screen.getByRole("combobox", { name: "Listen to" }), "system");
      expect(select).toBeDisabled();
    });

    it("notes the relaunch once Screen & System Audio Recording is granted", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-call-audio")).toHaveTextContent(
          /may ask you to reopen Yui/,
        ),
      );
    });

    it("keeps the screen row pending until the display list answers, then follows the permission", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      let resolveDisplays: (displays: never[]) => void = () => {};
      vi.spyOn(window.api.capture, "listDisplays").mockReturnValue(
        new Promise((resolve) => {
          resolveDisplays = resolve;
        }),
      );
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const row = screen.getByTestId("setup-ready-screen");
      expect(row).toHaveTextContent("Checking…");
      resolveDisplays([]);
      await waitFor(() => expect(row).toHaveTextContent("Primary display · Denied"));
    });

    it("says the saved local model is missing once the model list answers without it", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { reasoningMode: "local-llama", localReasoningModelId: "no-such-model" },
      });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        reasoningMode: "local-llama",
        localReasoningModelId: "no-such-model",
      });
      await user.click(screen.getByRole("button", { name: /Get ready/ }));

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-answers")).toHaveTextContent("model not found"),
      );
    });

    it("says Heard you only after the meter has seen a level, not because a device exists", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const mic = screen.getByTestId("setup-ready-microphone");
      await waitFor(() => expect(mic).toHaveTextContent("Allowed · System default"));
      expect(mic).not.toHaveTextContent("Heard you");

      // Any re-render reads the new level; changing Listen to is one.
      micLevel.value = { level: 0.4, status: "listening" };
      await user.selectOptions(screen.getByRole("combobox", { name: "Listen to" }), "microphone");

      await waitFor(() => expect(mic).toHaveTextContent("Heard you · System default"));
    });

    it("keeps Listen to prefilled from the saved default, as a draft", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { audioMode: "microphone" } });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        audioMode: "microphone",
      });
      await user.click(screen.getByRole("button", { name: /Get ready/ }));

      const listen = screen.getByRole("combobox", { name: "Listen to" });
      expect(listen).toHaveValue("microphone");
      await user.selectOptions(listen, "both");
      expect(listen).toHaveValue("both");
      expect(state.settings.audioMode).toBe("microphone");
    });

    it("shows the primary display read-only, or a fallback when none is reported", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const row = screen.getByTestId("setup-ready-screen");
      await waitFor(() => expect(row).toHaveTextContent("Display 1"));
      expect(row).toHaveTextContent(/Selecting a display captures nothing/);
      expect(within(row).queryByRole("button")).not.toBeInTheDocument();
    });

    it("downloads transcription in place without saving any preference, with technical details on request", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
        // The automatic download on open fails, leaving the manual one.
        transcriptionModelDownloadOutcome: { status: "failed", message: "offline" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      const row = screen.getByTestId("setup-ready-transcription");
      await waitFor(() => expect(row).toHaveTextContent(/Not downloaded · /));
      expect(row).toHaveTextContent("One engine, no model to choose.");
      expect(row).not.toHaveTextContent("parakeet-tdt-0.6b-v3");

      await user.click(within(row).getByRole("button", { name: "Technical details" }));
      expect(row).toHaveTextContent("parakeet-tdt-0.6b-v3");
      expect(row).toHaveTextContent("Parakeet");

      await user.click(within(row).getByRole("button", { name: "Retry" }));

      await waitFor(() => expect(state.transcriptionModelDownloadCalls).toHaveLength(2));
      expect(state.settings.setupVersion).toBe(0);
      expect(state.settings.hasCompletedOnboarding).toBe(false);
    });

    it("says transcription is ready when it is on disk, with no Download button", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-transcription")).toHaveTextContent(
          "Ready · runs on this Mac",
        ),
      );
      expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    });

    it("reports answers from the live key state, and Change goes back to Access", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, reasoningMode: "anthropic" },
        anthropicHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        reasoningMode: "anthropic",
      });
      await user.click(screen.getByRole("radio", { name: /Connect a provider key/ }));
      await waitFor(() => expect(continueButton()).toBeEnabled());
      await user.click(continueButton());

      const answers = screen.getByTestId("setup-ready-answers");
      await waitFor(() => expect(answers).toHaveTextContent("Anthropic key · saved"));

      await user.click(within(answers).getByRole("button", { name: "Change" }));
      expect(currentStage()).toContain("Access");
    });

    it("reports a local model that is not downloaded as such", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false },
        llmModels: [
          { entry: llmCatalogEntry("qwen3.5-4b-instruct")!, onDisk: false, ready: false },
        ],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-answers")).toHaveTextContent(
          "Answers on this Mac · not downloaded",
        ),
      );
    });
  });

  describe("Stage 3, First conversation", () => {
    it("needs a name to create a profile, and examples and the template follow the use case", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      expect(
        screen.getByRole("heading", { name: "What would you like help with?" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create profile" })).toBeDisabled();
      const card = screen.getByTestId("setup-style-card");
      expect(card).toHaveTextContent("Illustrative");
      expect(card).toHaveTextContent("General");

      await user.click(screen.getByRole("button", { name: "Interviews" }));
      expect(screen.getByRole("button", { name: "Interviews" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(card).toHaveTextContent("Interview coach");
      await user.click(screen.getByRole("button", { name: "Hiring loop" }));
      expect(
        screen.getByLabelText("Is there a conversation you want to keep coming back to?"),
      ).toHaveValue("Hiring loop");
      expect(screen.getByRole("button", { name: "Create profile" })).toBeEnabled();

      expect(
        screen.queryByLabelText("How should Yui help in this conversation?"),
      ).not.toBeInTheDocument();
      await user.click(within(card).getByRole("button", { name: "Use this" }));
      expect(
        (screen.getByLabelText("How should Yui help in this conversation?") as HTMLTextAreaElement)
          .value,
      ).toContain("structured interview");
    });

    it("Skip for now writes the defaults and the setup version in one update, creates nothing, and closes", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);

      await user.click(screen.getByRole("radio", { name: /Answers on this Mac/ }));
      await user.click(continueButton());
      const mic = await screen.findByRole("combobox", { name: "Microphone" });
      await waitFor(() => expect(within(mic).getAllByRole("option")).toHaveLength(3));
      await user.selectOptions(mic, "usb-mic-1");
      await user.selectOptions(screen.getByRole("combobox", { name: "Listen to" }), "both");
      await user.click(continueButton());
      expect(update).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Skip for now" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({
        audioMode: "both",
        transcriptionMode: "local-parakeet",
        reasoningMode: "local-llama",
        localReasoningModelId: DEFAULT_SETTINGS.localReasoningModelId,
        microphoneDeviceId: "usb-mic-1",
        setupVersion: CURRENT_SETUP_VERSION,
        hasCompletedOnboarding: true,
      });
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
      expect(Object.keys(state.profiles)).toHaveLength(0);
      expect(useSetupHandoff.getState().pending).toBeNull();
    });

    it("Create profile saves once, then creates the profile with its instructions and hands it to Home", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");

      await user.type(
        screen.getByLabelText("Is there a conversation you want to keep coming back to?"),
        "Weekly with Tom",
      );
      await user.click(
        screen.getByRole("button", { name: /How should Yui help in this conversation/ }),
      );
      await user.type(
        screen.getByLabelText("How should Yui help in this conversation?"),
        "Tom runs ops.",
      );
      await user.click(screen.getByRole("button", { name: "Create profile" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(update).toHaveBeenCalledTimes(1);
      const profiles = Object.values(state.profiles);
      expect(profiles).toHaveLength(1);
      expect(profiles[0]!.document.name).toBe("Weekly with Tom");
      expect(profiles[0]!.document.instructions).toBe("Tom runs ops.");
      expect(useSetupHandoff.getState().pending).toEqual({
        kind: "profile",
        slug: profiles[0]!.document.slug,
      });
    });

    it("keeps the wizard open and says so when the profile cannot be created", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        profiles: [{ name: "Weekly with Tom" }],
      });
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");

      await user.type(
        screen.getByLabelText("Is there a conversation you want to keep coming back to?"),
        "Weekly with Tom",
      );
      await user.click(screen.getByRole("button", { name: "Create profile" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /settings were saved, but the profile could not be created/,
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
      expect(useSetupHandoff.getState().pending).toBeNull();
    });

    it("keeps the wizard open with the reason when saving the setup fails", async () => {
      const user = userEvent.setup();
      installFakeApi({ settings: { hasCompletedOnboarding: false, setupVersion: 0 } });
      vi.spyOn(window.api.settings, "update").mockRejectedValue(new Error("disk is full"));
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");

      await user.click(screen.getByRole("button", { name: "Start with a quick call" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Your setup could not be saved: disk is full",
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(useSetupHandoff.getState().pending).toBeNull();
      expect(screen.getByRole("button", { name: "Start with a quick call" })).toBeEnabled();
    });

    it("Start with a quick call saves once and hands the quick call to Home", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");

      await user.click(screen.getByRole("button", { name: "Start with a quick call" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(update).toHaveBeenCalledTimes(1);
      expect(Object.keys(state.profiles)).toHaveLength(0);
      expect(useSetupHandoff.getState().pending).toEqual({ kind: "quick" });
    });
  });

  describe("Leaving to Home", () => {
    it("Create profile leaves Home with the new profile selected, not the first existing one", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        profiles: [{ name: "Acme" }],
      });
      renderWithProviders(<App surface="main" />, FRESH);
      await reach(user, "conversation");

      await user.type(
        screen.getByLabelText("Is there a conversation you want to keep coming back to?"),
        "Weekly with Tom",
      );
      await user.click(screen.getByRole("button", { name: "Create profile" }));

      await waitFor(() => expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument());
      await user.click(await screen.findByRole("button", { name: "Start session" }));
      await waitFor(() => expect(state.sessionStarts).toHaveLength(1));
      expect(state.sessionStarts[0]?.profileSlug).toBe("weekly-with-tom");
    });

    it("Start with a quick call leaves Home with the quick call selected", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        profiles: [{ name: "Acme" }],
      });
      renderWithProviders(<App surface="main" />, FRESH);
      await reach(user, "conversation");

      await user.click(screen.getByRole("button", { name: "Start with a quick call" }));

      await waitFor(() => expect(screen.queryByTestId("setup-wizard")).not.toBeInTheDocument());
      expect(await screen.findByRole("button", { name: "Start quick call" })).toBeInTheDocument();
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
    it("says so, starts from the saved choice, and makes every stage reachable", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        reasoningMode: "local-llama",
      });

      const nav = screen.getByRole("navigation", { name: "Setup stages" });
      expect(nav).toHaveTextContent("Setup again");
      expect(nav).toHaveTextContent("Your current settings stay until you finish.");
      expect(screen.getByRole("radio", { name: /Answers on this Mac/ })).toBeChecked();
      expect(screen.queryByRole("button", { name: "Set up later" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /First conversation/ }));
      expect(currentStage()).toContain("First conversation");
    });

    it("Keep as is moves on without the stage's changes, and Cancel writes nothing", async () => {
      const user = userEvent.setup();
      const state = installFakeApi();
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="replay" onClose={onClose} />);

      await user.click(screen.getByRole("button", { name: /Get ready/ }));
      await user.selectOptions(screen.getByRole("combobox", { name: "Listen to" }), "system");
      await user.click(screen.getByRole("button", { name: "Keep as is" }));
      expect(currentStage()).toContain("First conversation");
      await user.click(screen.getByRole("button", { name: /Get ready/ }));
      expect(screen.getByRole("combobox", { name: "Listen to" })).toHaveValue("both");

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(update).not.toHaveBeenCalled();
      expect(state.settings.audioMode).toBe("both");
      expect(state.settings.hasCompletedOnboarding).toBe(true);
    });

    it("Keep as is passes Access even when the saved provider has no key", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />);

      await waitFor(() =>
        expect(screen.getByText("Finish connecting answers to continue.")).toBeInTheDocument(),
      );
      expect(continueButton()).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Keep as is" }));

      expect(currentStage()).toContain("Get ready");
    });
  });

  describe("Onboarding v2 copy and flow", () => {
    it("does not show simulated-service copy on any stage", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      const forbidden =
        /simulated|sample (workspace|data)|Yui plan|handle AI setup|Activate access|Recommended|plan activation|Demo:/i;
      const dialog = screen.getByTestId("setup-wizard");

      expect(dialog).not.toHaveTextContent(forbidden);
      await chooseThisMac(user);
      await user.click(continueButton());
      expect(dialog).not.toHaveTextContent(forbidden);
      await user.click(continueButton());
      expect(dialog).not.toHaveTextContent(forbidden);
    });

    it("offers the two ways to connect answers in the prototype's order and words", () => {
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      const radios = screen.getAllByRole("radio");
      expect(radios).toHaveLength(2);
      expect(radios[0]).toHaveAccessibleName(/Connect a provider key.*Gemini, OpenAI or Anthropic/);
      expect(radios[1]).toHaveAccessibleName(/Answers on this Mac.*Nothing leaves your Mac/);
    });

    it("says nothing needs connecting for local answers, instead of asking for a key", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await chooseThisMac(user);

      expect(screen.getByText(/^Nothing to connect\./)).toBeInTheDocument();
      expect(screen.queryByLabelText("Provider and model")).not.toBeInTheDocument();
    });

    it("draws the Yui mascot in its light tone, not pink on a pink tile", () => {
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      const nav = screen.getByRole("navigation", { name: "Setup stages" });
      const face = nav.querySelector("svg[data-state]");
      expect(face).toHaveAttribute("data-tone", "light");
    });

    it("tells the person how to fix a denied permission, in the row itself", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "denied", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-microphone")).toHaveTextContent(
          "Yui can’t hear you until it is allowed.",
        ),
      );
      expect(screen.getByTestId("setup-ready-call-audio")).toHaveTextContent(
        "Without it Yui hears only you.",
      );
    });

    it("warns on the last stage when the first call is not ready, and the fix goes back to Get ready", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        permissionStatus: { microphone: "granted", screen: "granted" },
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
        transcriptionModelDownloadOutcome: { status: "failed", message: "offline" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      const blocker = await screen.findByTestId("setup-first-call-blocker");
      expect(blocker).toHaveTextContent("On-device transcription is not ready yet.");
      expect(blocker).toHaveTextContent("Creating a profile works now");
      // The warning never blocks the stage's own actions.
      expect(screen.getByRole("button", { name: "Start with a quick call" })).toBeEnabled();

      await user.click(within(blocker).getByRole("button", { name: "Fix in Get ready" }));
      expect(currentStage()).toContain("Get ready");
    });

    it("shows no warning on the last stage once everything is ready", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      await waitFor(() => expect(screen.getByTestId("setup-style-card")).toBeInTheDocument());
      expect(screen.queryByTestId("setup-first-call-blocker")).not.toBeInTheDocument();
    });
  });

  describe("Quieter accent (stylesheet guards)", () => {
    const css = (relative: string): string =>
      readFileSync(new URL(relative, import.meta.url), "utf8");
    const block = (source: string, selector: string): string => {
      const start = source.indexOf(`${selector} {`);
      expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
      return source.slice(start, source.indexOf("}", start));
    };

    it("disabled Continue is not accent-coloured", () => {
      const disabled = block(css("../../ui/button.module.css"), ".primary:disabled");
      expect(disabled).not.toMatch(/--primary|--ov-accent|--ring/);
      expect(disabled).toMatch(/background: var\(--ov-quiet\)/);
      expect(disabled).toMatch(/opacity: 1/);
    });

    it("the current stage mark is an outline, not a solid violet disc", () => {
      const current = block(css("./setup-wizard.module.css"), '.mark[data-state="current"]');
      expect(current).toMatch(/background: transparent/);
      expect(current).not.toMatch(/background: var\(--primary\)/);
    });

    it("the wizard fills the window with no scrim, border, shadow or radius", () => {
      const screenBlock = block(css("./setup-wizard.module.css"), ".overlay");
      expect(screenBlock).toMatch(/width: 100%/);
      expect(screenBlock).toMatch(/height: 100%/);
      expect(screenBlock).not.toMatch(/position: fixed|rgb\(0 0 0|box-shadow|border|radius/);
    });

    it("the rail leaves room for the traffic lights and drags the window", () => {
      const rail = block(css("./setup-wizard.module.css"), ".rail");
      expect(rail).toMatch(/padding-top: /);
      expect(rail).toMatch(/-webkit-app-region: drag/);
    });

    it("the wizard stylesheet uses theme tokens only, no literal colours", () => {
      const wizard = css("./setup-wizard.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(wizard).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(wizard).not.toMatch(/var\(--popover\)/);
    });
  });

  it("Back returns to the previous stage", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
    await reach(user, "ready");
    expect(
      screen.getByRole("heading", { name: "Get ready for your first call" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(
      screen.getByRole("heading", { name: "How would you like to use Yui?" }),
    ).toBeInTheDocument();
  });
});
