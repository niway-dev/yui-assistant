import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { PARAKEET_CATALOG, parakeetTotalBytes } from "@shared/types";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { TranscriptionEngineSection } from "./transcription-engine-section";

/**
 * One engine since ADR-0025, and the section stays: it is what a new session
 * inherits, and it is where "not installed" is reported. The tests that
 * compared two engines went with the second one.
 */
describe("TranscriptionEngineSection", () => {
  it("names the choice by what it is, with the engine as a detail", async () => {
    // Not "Parakeet parakeet-tdt-0.6b-v3", which said the vendor twice and
    // told a person nothing they were choosing between.
    installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    expect(
      await screen.findByRole("radio", { name: "Use Local model (Parakeet) for new sessions" }),
    ).toBeChecked();
    expect(screen.getByText("New sessions start with: Local model (Parakeet)")).toBeInTheDocument();
  });

  it("puts the checkpoint, size and language coverage in the detail line", async () => {
    // The precise checkpoint still has to be visible — it is the difference
    // between 25 languages and one (ADR-0022) — just not as the name.
    installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    expect(
      await screen.findByText("parakeet-tdt-0.6b-v3 · 639 MB · 25 languages"),
    ).toBeInTheDocument();
  });

  it("disables the engine while its model is missing, and offers to download it", async () => {
    installFakeApi({ transcriptionEngines: [{ mode: "local-parakeet", installed: false }] });
    renderWithProviders(<TranscriptionEngineSection />);

    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "Use Local model (Parakeet) for new sessions" }),
      ).toBeDisabled(),
    );
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    // The terminal is no longer the way to get the model.
    expect(screen.queryByText(/setup-local-sherpa/)).not.toBeInTheDocument();
  });

  it("downloads the model in-app and enables the engine once it is on disk", async () => {
    const fake = installFakeApi({
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderWithProviders(<TranscriptionEngineSection />);

    fireEvent.click(await screen.findByRole("button", { name: "Download" }));

    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "Use Local model (Parakeet) for new sessions" }),
      ).toBeEnabled(),
    );
    expect(fake.transcriptionModelDownloadCalls).toEqual([PARAKEET_CATALOG.id]);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("shows the download's progress and lets it be cancelled", async () => {
    const fake = installFakeApi({
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderWithProviders(<TranscriptionEngineSection />);
    await screen.findByRole("button", { name: "Download" });

    act(() =>
      fake.emitTranscriptionModelProgress({
        modelId: PARAKEET_CATALOG.id,
        receivedBytes: 100 * 1024 ** 2,
        totalBytes: parakeetTotalBytes(PARAKEET_CATALOG),
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(screen.getByText("100 MB of 639 MB")).toBeInTheDocument();
    await waitFor(() => expect(fake.transcriptionModelCancelCalls).toEqual([PARAKEET_CATALOG.id]));
  });

  it("says the engine is missing, rather than offering a download that cannot help", async () => {
    installFakeApi({
      transcriptionEngines: [
        { mode: "local-parakeet", installed: false, model: { onDisk: false, engineReady: false } },
      ],
    });
    renderWithProviders(<TranscriptionEngineSection />);

    expect(await screen.findByRole("button", { name: "Download" })).toBeDisabled();
    expect(screen.getAllByText(/local engine is missing/).length).toBeGreaterThan(0);
  });

  /**
   * The rule that outlives this control: language coverage and a measured
   * speed difference are facts; "better" and "recommended" are not.
   */
  it("never calls the engine better than anything", async () => {
    installFakeApi();
    renderWithProviders(<TranscriptionEngineSection />);

    const section = await screen.findByTestId("transcription-engine-section");
    expect(section.textContent ?? "").not.toMatch(/better|best|recommended|prefer/i);
  });
});
