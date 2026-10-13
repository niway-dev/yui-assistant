import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CURRENT_SETUP_VERSION } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SETUP_STEPS, SetupWizard } from "./setup-wizard";

type User = ReturnType<typeof userEvent.setup>;

async function next(user: User, times = 1): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await user.click(screen.getByRole("button", { name: "Next" }));
  }
}

const FRESH = { ...DEFAULT_SETTINGS, hasCompletedOnboarding: false, setupVersion: 0 };

describe("SetupWizard", () => {
  beforeEach(() => {
    installFakeApi({
      settings: { hasCompletedOnboarding: false, setupVersion: 0 },
      permissionStatus: { microphone: "granted", screen: "not-determined" },
    });
  });

  it("lists the six steps in order, starting on Welcome", () => {
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    const nav = screen.getByRole("navigation", { name: "Setup steps" });
    expect(nav).toHaveTextContent(/Welcome.*Permissions.*Audio.*Transcript.*Answers.*Done/);
    expect(SETUP_STEPS).toHaveLength(6);
    expect(screen.getByRole("heading", { name: "Set up Yui" })).toBeInTheDocument();
    expect(screen.queryByText("Grant")).not.toBeInTheDocument();
  });

  describe("Permissions", () => {
    it("shows both permissions with the real OS status, and Grant only where something is missing", async () => {
      const user = userEvent.setup();
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);

      const mic = screen.getByTestId("setup-permission-microphone");
      const scr = screen.getByTestId("setup-permission-screen");
      await waitFor(() => expect(mic).toHaveTextContent("Granted"));
      expect(scr).toHaveTextContent("Not requested yet");
      expect(mic).not.toHaveTextContent("Grant ");
      expect(screen.getAllByRole("button", { name: "Grant" })).toHaveLength(1);
    });

    it("Grant shows exactly what the OS returns — never an assumed grant", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);
      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied"),
      );
      await user.click(screen.getByRole("button", { name: "Grant" }));

      await waitFor(() => expect(state.requestCalls.screen).toBe(1));
      expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied");
    });

    it("re-checks on window focus, after a grant made in System Settings", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        permissionStatus: { microphone: "granted", screen: "denied" },
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user);
      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Denied"),
      );
      const openButtons = screen.getAllByRole("button", { name: "Open System Settings" });
      await user.click(openButtons[1]!);
      expect(state.openSettingsCalls.screen).toBe(1);

      state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
      fireEvent(window, new Event("focus"));

      await waitFor(() =>
        expect(screen.getByTestId("setup-permission-screen")).toHaveTextContent("Granted"),
      );
    });
  });

  it("Audio is prefilled from the saved default and only changes a draft", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ settings: { audioMode: "microphone" } });
    renderWithProviders(<SetupWizard mode="replay" onClose={vi.fn()} />, {
      ...DEFAULT_SETTINGS,
      audioMode: "microphone",
    });

    await next(user, 2);

    expect(screen.getByRole("radio", { name: /Microphone only/ })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: /Both/ }));
    expect(screen.getByRole("radio", { name: /Both/ })).toBeChecked();
    // Nothing is written until "Save as my default".
    expect(state.settings.audioMode).toBe("microphone");
  });

  describe("Transcript", () => {
    it("offers one row — on this Mac, Parakeet — and downloading it does not save any preference", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user, 3);

      const row = screen.getByTestId("setup-transcript-row");
      expect(row).toHaveTextContent("On this Mac");
      expect(row).toHaveTextContent("Parakeet");
      await waitFor(() => expect(row).toHaveTextContent("Not downloaded yet."));
      expect(row).toHaveTextContent(/keeps going if you continue or close this setup/);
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

  it("Answers explains local and cloud, each with a benefit and a limitation", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    await next(user, 4);

    const local = screen.getByRole("radio", { name: /On this Mac/ });
    const cloud = screen.getByRole("radio", { name: /Cloud, with your Gemini key/ });
    expect(local.closest("label")).toHaveTextContent(/Private and works offline/);
    expect(local.closest("label")).toHaveTextContent(/Uses extra memory/);
    expect(cloud.closest("label")).toHaveTextContent(/less memory/);
    expect(cloud.closest("label")).toHaveTextContent(/sent to Google/);
    expect(screen.getByText(/Confidential profiles always answer on this Mac/)).toBeInTheDocument();
  });

  it("Answers offers every reasoning provider, each saying where a question is sent", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    await next(user, 4);

    const options = screen
      .getAllByRole("radio")
      .map((radio) => radio.closest("label")?.textContent);
    expect(options).toHaveLength(4);
    expect(
      screen.getByRole("radio", { name: /Anthropic \(Claude\) key/ }).closest("label"),
    ).toHaveTextContent(/sent to Anthropic/);
    expect(screen.getByRole("radio", { name: /OpenAI key/ }).closest("label")).toHaveTextContent(
      /sent to OpenAI/,
    );
  });

  describe("Done", () => {
    it("reports readiness from the real state, not from the saved preference", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
        geminiHasKey: false,
        llmReasoningAvailable: false,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user, 4);
      await user.click(screen.getByRole("radio", { name: /Cloud, with your Gemini key/ }));
      await next(user);

      await waitFor(() =>
        expect(screen.getByTestId("setup-review-transcript")).toHaveTextContent(
          /not downloaded yet/,
        ),
      );
      await waitFor(() =>
        expect(screen.getByTestId("setup-review-answers")).toHaveTextContent(
          /add a Gemini key in Settings/,
        ),
      );
      expect(screen.getByText(/does not download anything or start an engine/)).toBeInTheDocument();
    });

    it("reports the chosen cloud provider's own key, not Gemini's", async () => {
      const user = userEvent.setup();
      installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0 },
        geminiHasKey: false,
        anthropicHasKey: true,
      });
      renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

      await next(user, 4);
      await user.click(screen.getByRole("radio", { name: /Anthropic \(Claude\) key/ }));
      await next(user);

      await waitFor(() =>
        expect(screen.getByTestId("setup-review-answers")).toHaveTextContent(/Anthropic key saved/),
      );
    });

    it("Save as my default writes the reviewed defaults and the setup version in one update, then closes", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        settings: { hasCompletedOnboarding: false, setupVersion: 0, reasoningMode: "local-llama" },
      });
      const update = vi.spyOn(window.api.settings, "update");
      const onClose = vi.fn();
      renderWithProviders(<SetupWizard mode="first-run" onClose={onClose} />, {
        ...FRESH,
        reasoningMode: "local-llama",
      });

      await next(user, 2);
      await user.click(screen.getByRole("radio", { name: /System audio only/ }));
      await next(user, 2);
      await user.click(screen.getByRole("radio", { name: /Cloud, with your Gemini key/ }));
      await next(user);
      expect(update).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Save as my default" }));

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({
        audioMode: "system",
        transcriptionMode: "local-parakeet",
        reasoningMode: "gemini",
        setupVersion: CURRENT_SETUP_VERSION,
        hasCompletedOnboarding: true,
      });
      expect(state.settings.setupVersion).toBe(CURRENT_SETUP_VERSION);
    });
  });

  it("Cancel on a replay writes nothing", async () => {
    const user = userEvent.setup();
    const state = installFakeApi();
    const update = vi.spyOn(window.api.settings, "update");
    const onClose = vi.fn();
    renderWithProviders(<SetupWizard mode="replay" onClose={onClose} />);

    await next(user, 2);
    await user.click(screen.getByRole("radio", { name: /System audio only/ }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    expect(state.settings.audioMode).toBe("both");
  });

  it("Back returns to the previous step", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);

    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
    await next(user, 2);
    expect(screen.getByRole("heading", { name: "What should Yui listen to?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("heading", { name: "Permissions" })).toBeInTheDocument();
  });
});
