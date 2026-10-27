import { readFileSync } from "node:fs";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CURRENT_SETUP_VERSION,
  type AccountSnapshot,
  BYOK_MODEL_ID_BY_VENDOR,
  DEFAULT_LLM_MODEL_ID,
  llmCatalogEntry,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";
import { installFakeApi as installBaseFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { expectSelectValue, openSelect, selectOption } from "@renderer/test/select";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETUP_STAGES, SetupWizard } from "./setup-wizard";
import { PRACTICE_TIMING } from "./practice-call";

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

/** Answer preferences for a legacy mode: BYOK for a cloud one, LOCAL on the given catalog id for `local-llama`. */
function answersFor(
  mode: ReasoningMode,
  localModelId: string = DEFAULT_LLM_MODEL_ID,
): AnswerPreferences {
  return { version: 1, ...selectionFromReasoningMode(mode, localModelId), localModelId };
}

type User = ReturnType<typeof userEvent.setup>;

/**
 * The wizard only ever opens for a signed-in person (the welcome screen comes
 * first, ADR-0054), so every test here starts signed in. The real account's Cloud
 * trial is "untracked": no server counts the free questions yet (ADR-0053).
 */
const SIGNED_IN_TRIAL: AccountSnapshot = {
  canKeepSignIn: true,
  state: {
    status: "signed-in",
    user: { email: "user@example.com", name: "Alex Doe" },
    entitlements: {
      plan: { kind: "cloud", status: "trial", trialEndsAt: null },
      cloud: { status: "untracked" },
    },
  },
};

function installFakeApi(initial: Parameters<typeof installBaseFakeApi>[0] = {}) {
  return installBaseFakeApi({ account: SIGNED_IN_TRIAL, ...initial });
}

/** A fresh install: nothing chosen yet, so answers sit on the default (LOCAL, This Mac). */
const FRESH = {
  ...DEFAULT_SETTINGS,
  hasCompletedOnboarding: false,
  setupVersion: 0,
  callAudioPromptSeen: false,
  callAudioFirstStartNoteSeen: false,
  answers: answersFor("local-llama"),
};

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

/** Stage 1 on a first run: Local with the catalog's default model, which needs no key. */
async function chooseThisMac(user: User): Promise<void> {
  await user.click(screen.getByRole("radio", { name: /^This Mac/ }));
}

/**
 * From a fresh first run to the given stage, through stage 1 on This Mac.
 * The "Save call audio" stage is passed with its preselected answer (on).
 */
async function reach(user: User, stage: "ready" | "audio" | "conversation"): Promise<void> {
  await chooseThisMac(user);
  await user.click(continueButton());
  if (stage === "ready") return;
  await user.click(continueButton());
  if (stage === "audio") return;
  await user.click(continueButton());
  await screen.findByRole("heading", { name: "What would you like help with?" });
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
    installFakeApi({
      settings: {
        hasCompletedOnboarding: false,
        setupVersion: 0,
        callAudioPromptSeen: false,
        callAudioFirstStartNoteSeen: false,
      },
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

  it("lists the four stages with their hints, starting on Answers", () => {
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    const nav = screen.getByRole("navigation", { name: "Setup stages" });
    expect(nav).toHaveTextContent(
      /Answers.*Where they run.*Get ready.*Permissions.*Save call audio.*Replay later, on this Mac.*First conversation.*Optional/,
    );
    expect(nav).toHaveTextContent("Hi, I’m Yui.");
    expect(nav).toHaveTextContent("Set up once");
    expect(nav).toHaveTextContent("Four stages, not four clicks");
    expect(nav).toHaveTextContent("Everything here can be changed later in Settings.");
    expect(SETUP_STAGES).toHaveLength(4);
    expect(currentStage()).toContain("Answers");
    expect(screen.getByText("Stage 1 of 4")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Where should answers run?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /First conversation/ })).toBeDisabled();
  });

  describe("Stage 1, Answers", () => {
    it("a first run opens Answers on This Mac with Cloud disabled and Own key enabled", () => {
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      const radios = screen.getAllByRole("radio");
      expect(radios).toHaveLength(3);
      expect(radios[0]).toHaveAccessibleName(/^Cloud.*Coming soon/);
      expect(radios[0]).toBeDisabled();
      expect(radios[0]).not.toHaveAccessibleName(/Recommended/);
      expect(radios[1]).toHaveAccessibleName(/^This Mac/);
      expect(radios[1]).toBeEnabled();
      expect(radios[1]).toBeChecked();
      expect(radios[2]).toHaveAccessibleName(/^Own key/);
      expect(radios[2]).not.toHaveAccessibleName(/Coming soon/);
      expect(radios[2]).toBeEnabled();
      expect(radios[2]).not.toBeChecked();
      expect(screen.getByText(/Yui Cloud is coming soon/)).toBeVisible();
      expect(screen.queryByRole("combobox", { name: "Provider" })).toBeNull();
    });

    it("clicking the coming-soon Cloud card selects nothing", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await user.click(screen.getByRole("radio", { name: /^Cloud/ }));

      expect(screen.getByRole("radio", { name: /^This Mac/ })).toBeChecked();
    });

    it("the effort fields appear under the cards with low/high", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      expect(screen.getByText("Not adjustable for this model")).toBeInTheDocument();

      await user.click(screen.getByRole("radio", { name: /^Own key/ }));

      const fields = screen.getByTestId("effort-fields");
      expectSelectValue(within(fields).getByRole("combobox", { name: "Short answers" }), "low");
      expectSelectValue(within(fields).getByRole("combobox", { name: "Explanations" }), "high");
      expect(screen.queryByText("Not adjustable for this model")).toBeNull();
    });

    it("choosing Own key, Anthropic and saving writes answers BYOK/ANTHROPIC/claude-sonnet-5-5", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        anthropicHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
      const model = screen.getByRole("combobox", { name: "Model" });
      expect(model).toBeDisabled();
      expectSelectValue(model, "claude-sonnet-5-5");

      await waitFor(() => expect(continueButton()).toBeEnabled());
      await user.click(continueButton());
      await user.click(continueButton());
      await user.click(continueButton());
      await user.click(await screen.findByRole("button", { name: "Skip personalisation" }));
      await user.click(screen.getByRole("button", { name: "Skip, go to Home" }));

      await waitFor(() => expect(state.settings.setupVersion).toBeGreaterThan(0));
      expect(state.settings.answers).toMatchObject({
        tier: "BYOK",
        vendor: "ANTHROPIC",
        modelId: "claude-sonnet-5-5",
        localModelId: DEFAULT_LLM_MODEL_ID,
      });
    });

    it("Own key opens the full key form and saves BYOK answers", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        anthropicHasKey: false,
        openaiHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
      // Own key opens on the first provider with a stored key.
      expect(screen.getByTestId("api-key-row-openai")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-gemini")).toBeNull();
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "OPENAI");

      await waitFor(() => expect(continueButton()).toBeEnabled());
      await user.click(continueButton());
      await user.click(continueButton());
      await user.click(continueButton());
      await user.click(await screen.findByRole("button", { name: "Skip personalisation" }));
      await user.click(screen.getByRole("button", { name: "Skip, go to Home" }));

      await waitFor(() => expect(state.settings.setupVersion).toBeGreaterThan(0));
      expect(state.settings.answers).toMatchObject({
        tier: "BYOK",
        vendor: "OPENAI",
        modelId: "gpt-6.1-sol",
      });
    });

    it("says local answers are slower and make the Mac work harder", () => {
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      expect(screen.getByTestId("local-slow-note")).toHaveTextContent(
        "Local models answer noticeably slower than cloud ones, and your Mac works harder while they do: it may get warm and the fans may spin up.",
      );
    });

    it("a first run starts on the saved tier and saves it unchanged", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0, answers: answersFor("gemini") },
        geminiHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        answers: answersFor("gemini"),
      });
      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
      await waitFor(() => expect(continueButton()).toBeEnabled());
      await user.click(continueButton());
      await user.click(continueButton());
      await user.click(continueButton());
      await user.click(await screen.findByRole("button", { name: "Skip personalisation" }));
      await user.click(screen.getByRole("button", { name: "Skip, go to Home" }));

      await waitFor(() => expect(state.settings.setupVersion).toBeGreaterThan(0));
      expect(state.settings.answers).toMatchObject({
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
      });
    });

    it("Own key enables Continue only once the selected provider's key is saved", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, answers: answersFor("anthropic") },
        anthropicHasKey: false,
        openaiHasKey: false,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        answers: answersFor("anthropic"),
      });

      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      await waitFor(() =>
        expect(screen.getByText("Validate the key to continue.")).toBeInTheDocument(),
      );
      expect(continueButton()).toBeDisabled();

      const row = within(screen.getByTestId("api-key-row-anthropic"));
      await user.type(await row.findByLabelText("Anthropic API key"), "sk-ant-test");
      await user.click(row.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(continueButton()).toBeEnabled());
      expect(state.anthropicHasKey).toBe(true);
      expect(screen.getByText("Answers connected. You can change this later.")).toBeInTheDocument();

      // Another provider has no key: the gate is per provider, read live.
      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "OPENAI");
      await waitFor(() => expect(continueButton()).toBeDisabled());
    });

    it("Local enables Continue as soon as a runnable model is chosen, downloaded or not", async () => {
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

    it("Local shows the local model choice with its size and memory note", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, answers: answersFor("local-llama") },
        llmModels: [
          { entry: llmCatalogEntry("qwen3.5-4b-instruct")!, onDisk: true, ready: true },
          { entry: llmCatalogEntry("qwen3.5-9b-instruct")!, onDisk: false, ready: false },
        ],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await chooseThisMac(user);

      const select = await screen.findByRole("combobox", { name: "Model" });
      const list = await openSelect(user, select);
      await waitFor(() => expect(list.getAllByRole("option")).toHaveLength(2));
      await user.click(list.getByRole("option", { name: /qwen3\.5-9b-instruct/ }));

      expect(screen.getByText(/Heavy — for 24 GB or more/)).toBeInTheDocument();
      expect(screen.getByText(/5\.7 GB/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
      expect(screen.getByText(/Confidential profiles always answer on this Mac/)).toBeVisible();
      expect(screen.getByText(/^Free\. The answer model downloads separately/)).toBeInTheDocument();
    });

    it("Local preselects the model suggested for this Mac's memory on a first run (ADR-0060)", async () => {
      const user = userEvent.setup();
      const eightGb = 8 * 1024 ** 3;
      installFakeApi({
        settings: { hasCompletedOnboarding: false },
        llmModels: [
          {
            entry: llmCatalogEntry("qwen3.5-4b-instruct")!,
            onDisk: false,
            ready: false,
            machineMemoryBytes: eightGb,
          },
          {
            entry: llmCatalogEntry("qwen3.5-9b-instruct")!,
            onDisk: false,
            ready: false,
            machineMemoryBytes: eightGb,
          },
          {
            entry: llmCatalogEntry("qwen3.5-2b-instruct")!,
            onDisk: false,
            ready: false,
            suggested: true,
            machineMemoryBytes: eightGb,
          },
        ],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await chooseThisMac(user);

      const select = await screen.findByRole("combobox", { name: "Model" });
      await waitFor(() => expectSelectValue(select, "qwen3.5-2b-instruct"));
      const list = await openSelect(user, select);
      expect(
        list.getByRole("option", { name: "qwen3.5-2b-instruct (suggested)" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(screen.getByText("Suggested for this Mac's 8 GB")).toBeInTheDocument();

      // A model made for more memory than this Mac has says so, and stays selectable.
      await selectOption(user, select, "qwen3.5-9b-instruct");
      expect(screen.getByText("Made for 24 GB or more; this Mac has 8 GB")).toBeInTheDocument();
    });

    it("a replay keeps the saved local model instead of the suggestion", async () => {
      installFakeApi({
        settings: {
          hasCompletedOnboarding: true,
          answers: answersFor("local-llama", "qwen3.5-9b-instruct"),
        },
        llmModels: [
          { entry: llmCatalogEntry("qwen3.5-9b-instruct")!, onDisk: true, ready: true },
          {
            entry: llmCatalogEntry("qwen3.5-4b-instruct")!,
            onDisk: false,
            ready: false,
            suggested: true,
          },
        ],
      });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        answers: answersFor("local-llama", "qwen3.5-9b-instruct"),
      });

      const select = await screen.findByRole("combobox", { name: "Model" });
      const list = await openSelect(userEvent.setup(), select);
      await waitFor(() => expect(list.getAllByRole("option")).toHaveLength(2));
      expectSelectValue(select, "qwen3.5-9b-instruct");
    });

    it("Own key covers every provider with its shipped default model", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await user.click(screen.getByRole("radio", { name: /^Own key/ }));

      const select = screen.getByRole("combobox", { name: "Provider" });
      const list = await openSelect(user, select);
      expect(list.getAllByRole("option").map((option) => option.textContent)).toEqual([
        "Gemini",
        "OpenAI",
        "Anthropic",
      ]);
      await user.keyboard("{Escape}");
      for (const vendor of ["GEMINI", "OPENAI", "ANTHROPIC"] as const) {
        await selectOption(user, select, vendor);
        expectSelectValue(
          screen.getByRole("combobox", { name: "Model" }),
          BYOK_MODEL_ID_BY_VENDOR[vendor],
        );
      }
    });

    it("shows one key row for the selected provider and swaps it on a switch", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        answers: answersFor("anthropic"),
      });
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));

      expect(screen.getByTestId("api-key-row-anthropic")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-openai")).not.toBeInTheDocument();
      expect(
        screen.getByText(/Stored encrypted on this Mac\. You pay Anthropic directly/),
      ).toBeVisible();

      await selectOption(user, screen.getByRole("combobox", { name: "Provider" }), "OPENAI");

      expect(screen.getByTestId("api-key-row-openai")).toBeInTheDocument();
      expect(screen.queryByTestId("api-key-row-anthropic")).not.toBeInTheDocument();
      expect(screen.getByText(/You pay OpenAI directly/)).toBeVisible();
    });

    it("a passed stage gets a check and stays reachable; later stages are not", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await reach(user, "ready");

      expect(currentStage()).toContain("Get ready");
      const access = screen.getByRole("button", { name: /Answers/ });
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
      const list = await openSelect(user, select);
      await waitFor(() => expect(list.getAllByRole("option")).toHaveLength(3));
      expect(list.getAllByRole("option").map((option) => option.textContent)).toEqual([
        "System default",
        "MacBook Pro Microphone",
        "Shure MV7",
      ]);

      await user.click(list.getByRole("option", { name: "Shure MV7" }));

      expectSelectValue(select, "usb-mic-1");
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
      await selectOption(user, screen.getByRole("combobox", { name: "Listen to" }), "system");
      expect(select).toBeDisabled();
    });

    it("shows the relaunch notice only when Screen & System Audio Recording turns granted during setup", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false },
        permissionStatus: { microphone: "granted", screen: "not-determined" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");
      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-call-audio")).toHaveTextContent("Not allowed yet"),
      );
      expect(screen.queryByTestId("setup-relaunch-notice")).not.toBeInTheDocument();

      state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
      fireEvent(window, new Event("focus"));

      const notice = await screen.findByTestId("setup-relaunch-notice");
      expect(notice).toHaveTextContent(
        "macOS needs Yui to relaunch to apply Screen & System Audio Recording",
      );
      // No relaunch IPC exists yet: the button says so instead of pretending.
      expect(within(notice).getByRole("button", { name: "Relaunch now" })).toBeDisabled();
      expect(notice).toHaveTextContent("Not wired yet");
    });

    it("shows no relaunch notice when the permission was already granted", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "ready");

      await waitFor(() =>
        expect(screen.getByTestId("setup-ready-call-audio")).toHaveTextContent("Allowed"),
      );
      expect(screen.queryByTestId("setup-relaunch-notice")).not.toBeInTheDocument();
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
        settings: { answers: answersFor("local-llama", "no-such-model") },
      });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        answers: answersFor("local-llama", "no-such-model"),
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
      await selectOption(user, screen.getByRole("combobox", { name: "Listen to" }), "microphone");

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
      expectSelectValue(listen, "microphone");
      await selectOption(user, listen, "both");
      expectSelectValue(listen, "both");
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
        settings: { hasCompletedOnboarding: false, answers: answersFor("anthropic") },
        anthropicHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, {
        ...FRESH,
        answers: answersFor("anthropic"),
      });
      await user.click(screen.getByRole("radio", { name: /^Own key/ }));
      await waitFor(() => expect(continueButton()).toBeEnabled());
      await user.click(continueButton());

      const answers = screen.getByTestId("setup-ready-answers");
      await waitFor(() => expect(answers).toHaveTextContent("Anthropic key · saved"));

      await user.click(within(answers).getByRole("button", { name: "Change" }));
      expect(currentStage()).toContain("Answers");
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

  describe("Stage 3, Save call audio", () => {
    it("asks before the first conversation with the four facts, the responsibility line and the switch on", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "audio");

      expect(currentStage()).toContain("Save call audio");
      expect(screen.getByText("Stage 3 of 4")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Save call audio?" })).toBeInTheDocument();
      expect(
        screen.getByText("Replay any call later, with the words synced to the voices."),
      ).toBeInTheDocument();
      expect(screen.getByTestId("call-audio-facts")).toHaveTextContent(
        /What is saved.*Where.*Application Support\/Yui\/sessions\/<call>\/audio.*How long.*30 days, then removed.*What never happens.*Nothing is uploaded/,
      );
      expect(
        screen.getByText(
          "Telling the people on the call that you are recording is your responsibility.",
        ),
      ).toBeInTheDocument();
      const saveSwitch = screen.getByRole("switch", { name: "Save call audio" });
      expect(saveSwitch).toHaveAttribute("aria-checked", "true");
      expect(
        screen.getByText("On: Yui keeps both voices of each call on this Mac."),
      ).toBeInTheDocument();
      expect(
        screen.getByText("You can turn this off any time in Settings › Audio and screen."),
      ).toBeInTheDocument();
    });

    it("Continue with the switch on saves audio, records consent and marks the question seen, in one write", async () => {
      const user = userEvent.setup();
      const update = vi.spyOn(window.api.settings, "update");
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "audio");
      update.mockClear();

      await user.click(continueButton());

      await screen.findByRole("heading", { name: "What would you like help with?" });
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({
        saveCallAudio: true,
        callAudioConsentAcknowledged: true,
        callAudioPromptSeen: true,
      });
    });

    it("⌘⏎ is Continue on this stage, as the button says", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0, callAudioPromptSeen: false },
        permissionStatus: { microphone: "granted", screen: "granted" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "audio");

      fireEvent.keyDown(window, { key: "Enter", metaKey: true });

      await screen.findByRole("heading", { name: "What would you like help with?" });
      expect(state.settings.saveCallAudio).toBe(true);
    });

    it("Skip for now marks the question seen and nothing else, so audio stays off without consent", async () => {
      const user = userEvent.setup();
      const update = vi.spyOn(window.api.settings, "update");
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "audio");
      update.mockClear();

      await user.click(screen.getByRole("button", { name: "Skip for now" }));

      await screen.findByRole("heading", { name: "What would you like help with?" });
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({ callAudioPromptSeen: true });
    });

    it("Continue with the switch turned off keeps audio off and records no consent", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0, callAudioPromptSeen: false },
        permissionStatus: { microphone: "granted", screen: "granted" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "audio");

      await user.click(screen.getByRole("switch", { name: "Save call audio" }));
      expect(screen.getByText("Off: Yui transcribes but keeps no audio.")).toBeInTheDocument();
      expect(
        screen.getByText("Skipping keeps it off. You can turn it on later in Settings."),
      ).toBeInTheDocument();
      await user.click(continueButton());

      await screen.findByRole("heading", { name: "What would you like help with?" });
      expect(state.settings.callAudioPromptSeen).toBe(true);
      expect(state.settings.saveCallAudio).toBe(false);
      expect(state.settings.callAudioConsentAcknowledged).toBe(false);
    });

    it("Back leaves the stage without answering, so nothing is written", async () => {
      const user = userEvent.setup();
      const update = vi.spyOn(window.api.settings, "update");
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "audio");
      update.mockClear();

      await user.click(screen.getByRole("button", { name: "Back" }));

      expect(currentStage()).toContain("Get ready");
      expect(update).not.toHaveBeenCalled();
    });

    it("a replay after the question was answered starts the switch on the saved choice", async () => {
      const user = userEvent.setup();
      installFakeApi({ permissionStatus: { microphone: "granted", screen: "granted" } });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        answers: answersFor("local-llama"),
        callAudioPromptSeen: true,
        saveCallAudio: false,
      });
      await user.click(screen.getByRole("button", { name: /Save call audio/ }));

      expect(screen.getByRole("switch", { name: "Save call audio" })).toHaveAttribute(
        "aria-checked",
        "false",
      );
    });
  });

  describe("Stage 4, First conversation", () => {
    it("needs a name to create a thread, and examples and the template follow the use case", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      expect(
        screen.getByRole("heading", { name: "What would you like help with?" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create thread" })).toBeDisabled();
      const card = screen.getByTestId("setup-style-card");
      expect(card).toHaveTextContent("Illustrative");
      expect(card).toHaveTextContent("General");
      expect(card).toHaveTextContent("no model call");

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
      expect(screen.getByRole("button", { name: "Create thread" })).toBeEnabled();
    });

    it("the thread instruction is optional and honest that nothing stores it yet", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      expect(
        screen.queryByLabelText("How should Yui help in this thread?"),
      ).not.toBeInTheDocument();
      await user.click(
        screen.getByRole("button", { name: /How should Yui help in this thread\?/ }),
      );

      expect(screen.getByLabelText("How should Yui help in this thread?")).toBeVisible();
      expect(screen.getByText(/Not saved in this build/)).toBeVisible();
    });

    it("Create thread calls meetings.create with the trimmed name, once, and writes no settings", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const update = vi.spyOn(window.api.settings, "update");
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");
      // The call-audio stage answered itself on the way; what follows writes nothing more.
      update.mockClear();

      await user.type(
        screen.getByLabelText("Is there a conversation you want to keep coming back to?"),
        "  Weekly with Ana ",
      );
      await user.click(screen.getByRole("button", { name: "Create thread" }));

      await waitFor(() => expect(state.createMeetingCalls).toEqual(["Weekly with Ana"]));
      expect(await screen.findByTestId("setup-thread-created")).toHaveTextContent(
        "Thread “Weekly with Ana” created",
      );
      expect(screen.getByRole("button", { name: "Thread created" })).toBeDisabled();
      expect(state.meetings.map((meeting) => meeting.name)).toEqual(["Weekly with Ana"]);
      expect(update).not.toHaveBeenCalled();
    });

    it("keeps the stage open and says so when the thread cannot be created", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { hasCompletedOnboarding: false } });
      vi.spyOn(window.api.meetings, "create").mockRejectedValue(new Error("disk full"));
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      await user.click(screen.getByRole("button", { name: "Weekly with Ana" }));
      await user.click(screen.getByRole("button", { name: "Create thread" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The thread could not be created: disk full",
      );
      expect(screen.getByRole("button", { name: "Create thread" })).toBeEnabled();
      expect(state.meetings).toEqual([]);
    });

    it("Skip personalisation opens the practice call and creates nothing", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { hasCompletedOnboarding: false } });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      await user.click(screen.getByRole("button", { name: "Skip personalisation" }));

      expect(screen.getByTestId("setup-practice")).toBeInTheDocument();
      expect(state.createMeetingCalls).toEqual([]);
    });

    it("warns when the first call is not ready, and the fix goes back to Get ready", async () => {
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
      expect(blocker).toHaveTextContent("Creating the thread works now");
      // The warning never blocks the stage's own actions.
      expect(screen.getByRole("button", { name: "Try a practice call" })).toBeEnabled();

      await user.click(within(blocker).getByRole("button", { name: "Fix in Get ready" }));
      expect(currentStage()).toContain("Get ready");
    });

    it("shows no warning once everything is ready and answers are live", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");

      await waitFor(() => expect(screen.getByTestId("setup-style-card")).toBeInTheDocument());
      expect(screen.queryByTestId("setup-first-call-blocker")).not.toBeInTheDocument();
    });
  });

  describe("Practice call and finishing", () => {
    it("Skip, go to Home saves the defaults and the setup version in one update, then closes", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");
      // The call-audio stage answered itself on the way; what follows writes nothing more.
      update.mockClear();
      await user.click(screen.getByRole("button", { name: "Try a practice call" }));
      expect(update).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Skip, go to Home" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(update).toHaveBeenCalledTimes(1);
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
      expect(state.settings.hasCompletedOnboarding).toBe(true);
      expect(state.settings.answers).toMatchObject({ tier: "LOCAL", vendor: "LLAMA_CPP" });
    });

    it("plays the scripted call to the canned answer, then Go to Home finishes", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      });
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");
      await user.click(screen.getByRole("button", { name: "Try a practice call" }));
      expect(screen.getByText("Simulated · scripted in this build")).toBeVisible();

      await user.click(screen.getByRole("button", { name: "Play" }));

      const answer = await screen.findByTestId(
        "setup-practice-answer",
        {},
        { timeout: PRACTICE_TIMING.answeredAt + 3000 },
      );
      expect(answer).toHaveTextContent("Use an idempotency key per payment attempt");
      // Local was chosen: no trial question is spent.
      expect(state.accountCalls).toEqual([]);

      await user.click(screen.getByRole("button", { name: "Go to Home" }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
    }, 15_000);

    it("Back from the practice call returns to the stages without saving", async () => {
      const user = userEvent.setup();
      const update = vi.spyOn(window.api.settings, "update");
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await reach(user, "conversation");
      // The call-audio stage answered itself on the way; what follows writes nothing more.
      update.mockClear();
      await user.click(screen.getByRole("button", { name: "Try a practice call" }));

      await user.click(screen.getByRole("button", { name: "Back to setup" }));

      expect(currentStage()).toContain("First conversation");
      expect(update).not.toHaveBeenCalled();
    });

    it("keeps the practice call open with the reason when saving the setup fails", async () => {
      const user = userEvent.setup();
      installFakeApi({ settings: { hasCompletedOnboarding: false, setupVersion: 0 } });
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, FRESH);
      await reach(user, "conversation");
      vi.spyOn(window.api.settings, "update").mockRejectedValue(new Error("disk full"));
      await user.click(screen.getByRole("button", { name: "Try a practice call" }));

      await user.click(screen.getByRole("button", { name: "Skip, go to Home" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Your setup could not be saved: disk full",
      );
      expect(onClose).not.toHaveBeenCalled();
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
        answers: answersFor("local-llama"),
      });

      const nav = screen.getByRole("navigation", { name: "Setup stages" });
      expect(nav).toHaveTextContent("Setup again");
      expect(nav).toHaveTextContent("Your current settings stay until you finish.");
      expect(screen.getByRole("radio", { name: /^This Mac/ })).toBeChecked();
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
      await selectOption(user, screen.getByRole("combobox", { name: "Listen to" }), "system");
      await user.click(screen.getByRole("button", { name: "Keep as is" }));
      expect(currentStage()).toContain("Save call audio");
      await user.click(screen.getByRole("button", { name: /Get ready/ }));
      expectSelectValue(screen.getByRole("combobox", { name: "Listen to" }), "both");

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(update).not.toHaveBeenCalled();
      expect(state.settings.audioMode).toBe("both");
      expect(state.settings.hasCompletedOnboarding).toBe(true);
    });

    it("a replay starts on the saved tier (BYOK) and Keep as is restores it", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { answers: answersFor("anthropic") },
        anthropicHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
        ...DEFAULT_SETTINGS,
        answers: answersFor("anthropic"),
      });

      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");

      await user.click(screen.getByRole("radio", { name: /^This Mac/ }));
      expect(screen.getByRole("radio", { name: /^This Mac/ })).toBeChecked();
      await user.click(screen.getByRole("button", { name: "Keep as is" }));
      await user.click(screen.getByRole("button", { name: /Answers/ }));

      expect(screen.getByRole("radio", { name: /^Own key/ })).toBeChecked();
      expectSelectValue(screen.getByRole("combobox", { name: "Provider" }), "ANTHROPIC");
    });

    it("Keep as is passes Access even when the saved provider has no key", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />);

      await waitFor(() =>
        expect(screen.getByText("Validate the key to continue.")).toBeInTheDocument(),
      );
      expect(continueButton()).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Keep as is" }));

      expect(currentStage()).toContain("Get ready");
    });
  });

  describe("Onboarding v2 copy and flow", () => {
    it("says nothing needs connecting for local answers, instead of asking for a key", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
      await chooseThisMac(user);

      expect(screen.getByText(/^Free\. The answer model downloads separately/)).toBeInTheDocument();
      expect(screen.queryByLabelText("Provider")).not.toBeInTheDocument();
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

    expect(screen.getByRole("heading", { name: "Where should answers run?" })).toBeInTheDocument();
  });
});
