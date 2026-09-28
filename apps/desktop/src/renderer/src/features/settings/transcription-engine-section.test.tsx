import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { TranscriptionEngineSection } from "./transcription-engine-section";

describe("TranscriptionEngineSection", () => {
  it("shows which engine new sessions start with, and both choices", async () => {
    installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    expect(screen.getByText("New sessions start with: Whisper large-v3-turbo")).toBeInTheDocument();
    expect(
      await screen.findByRole("radio", { name: "Use Whisper large-v3-turbo for new sessions" }),
    ).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Use Parakeet parakeet-tdt-0.6b-v3 for new sessions" }),
    ).not.toBeChecked();
    // Every option states its size and language coverage, never "better".
    expect(screen.getByText("1.5 GB · 99 languages")).toBeInTheDocument();
    expect(screen.getByText("642 MB · 25 languages")).toBeInTheDocument();
  });

  it("switches the Whisper model without leaving the engine behind", async () => {
    const api = installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    await userEvent.click(
      await screen.findByRole("radio", { name: "Use Whisper small.en for new sessions" }),
    );
    await waitFor(() => expect(api.settings.transcriptionModelId).toBe("small.en"));
    expect(api.settings.transcriptionMode).toBe("local-whisper");
  });

  it("writes the default to settings, which is what a new session inherits", async () => {
    const api = installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    await userEvent.click(
      await screen.findByRole("radio", {
        name: "Use Parakeet parakeet-tdt-0.6b-v3 for new sessions",
      }),
    );
    await waitFor(() => expect(api.settings.transcriptionMode).toBe("local-parakeet"));
    expect(
      screen.getByText("New sessions start with: Parakeet parakeet-tdt-0.6b-v3"),
    ).toBeInTheDocument();
  });

  it("disables an engine that is not installed and names the script that installs it", async () => {
    installFakeApi({
      transcriptionEngines: [
        { mode: "local-whisper", installed: true },
        { mode: "local-parakeet", installed: false },
      ],
    });
    renderWithProviders(<TranscriptionEngineSection />);

    await waitFor(() =>
      expect(
        screen.getByRole("radio", {
          name: "Use Parakeet parakeet-tdt-0.6b-v3 for new sessions",
        }),
      ).toBeDisabled(),
    );
    expect(screen.getByText(/setup-local-sherpa\.sh/)).toBeInTheDocument();
  });

  /**
   * The rule that outlives this control: language coverage and a measured
   * speed difference are facts; "better" and "recommended" are not.
   */
  it("never calls one engine better than the other", async () => {
    installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    const section = await screen.findByTestId("transcription-engine-section");
    expect(section.textContent ?? "").not.toMatch(/better|best|recommended|prefer/i);
  });
});
