import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import {
  DIARIZATION_CATALOG,
  PARAKEET_CATALOG,
  diarizationTotalBytes,
  parakeetTotalBytes,
} from "@shared/types";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SpeakerSeparationRow, TranscriptionEngineRow } from "./transcription-engine-section";

/**
 * One engine since ADR-0025, and the section stays: it is what a new session
 * inherits, and it is where "not installed" is reported. The tests that
 * compared two engines went with the second one.
 */
describe("TranscriptionEngineRow", () => {
  it("names the engine and states it is ready on this Mac", async () => {
    // One engine since ADR-0025: no radio, no "new sessions start with" line.
    installFakeApi();
    renderWithProviders(<TranscriptionEngineRow />);

    expect(await screen.findByText("On this Mac · ready")).toBeInTheDocument();
    expect(screen.getByText("Parakeet")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("credits NVIDIA Parakeet and its CC-BY-4.0 license next to the engine", async () => {
    installFakeApi();
    renderWithProviders(<TranscriptionEngineRow />);

    expect(
      await screen.findByText("Speech recognition: NVIDIA Parakeet (CC-BY-4.0)"),
    ).toBeInTheDocument();
  });

  it("puts the checkpoint, size and language coverage in the detail line", async () => {
    // The precise checkpoint still has to be visible — it is the difference
    // between 25 languages and one (ADR-0022) — just not as the name.
    installFakeApi();
    renderWithProviders(<TranscriptionEngineRow />);

    expect(
      await screen.findByText("parakeet-tdt-0.6b-v3 · 639 MB · 25 languages"),
    ).toBeInTheDocument();
  });

  it("says the model is not downloaded, and offers to download it", async () => {
    installFakeApi({ transcriptionEngines: [{ mode: "local-parakeet", installed: false }] });
    renderWithProviders(<TranscriptionEngineRow />);

    expect(await screen.findByText("On this Mac · not downloaded")).toBeInTheDocument();
    expect(screen.queryByText("On this Mac · ready")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    // The terminal is no longer the way to get the model.
    expect(screen.queryByText(/setup-local-sherpa/)).not.toBeInTheDocument();
  });

  it("downloads the model in-app and reads ready once it is on disk", async () => {
    const fake = installFakeApi({
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderWithProviders(<TranscriptionEngineRow />);

    fireEvent.click(await screen.findByRole("button", { name: "Download" }));

    expect(await screen.findByText("On this Mac · ready")).toBeInTheDocument();
    expect(fake.transcriptionModelDownloadCalls).toEqual([PARAKEET_CATALOG.id]);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("shows the download's progress and lets it be cancelled", async () => {
    const fake = installFakeApi({
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderWithProviders(<TranscriptionEngineRow />);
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
    expect(screen.getByText("On this Mac · downloading")).toBeInTheDocument();
    await waitFor(() => expect(fake.transcriptionModelCancelCalls).toEqual([PARAKEET_CATALOG.id]));
  });

  it("says the engine is missing, rather than offering a download that cannot help", async () => {
    installFakeApi({
      transcriptionEngines: [
        { mode: "local-parakeet", installed: false, model: { onDisk: false, engineReady: false } },
      ],
    });
    renderWithProviders(<TranscriptionEngineRow />);

    expect(await screen.findByRole("button", { name: "Download" })).toBeDisabled();
    expect(screen.getByText("Engine missing")).toBeInTheDocument();
    expect(screen.getAllByText(/local engine is missing/).length).toBeGreaterThan(0);
  });

  /**
   * The rule that outlives this control: language coverage and a measured
   * speed difference are facts; "better" and "recommended" are not.
   */
  it("never calls the engine better than anything", async () => {
    installFakeApi();
    renderWithProviders(<TranscriptionEngineRow />);

    const section = await screen.findByTestId("transcription-engine-section");
    expect(section.textContent ?? "").not.toMatch(/better|best|recommended|prefer/i);
  });
});

describe("SpeakerSeparationRow", () => {
  it("names the setting, credits the voice models, and offers Download when missing", async () => {
    const fake = installFakeApi();
    // Stage A live clustering only needs the ONNX weights: a missing Stage B
    // binary must not block the download.
    fake.diarizationModelState.binaryReady = false;
    renderWithProviders(<SpeakerSeparationRow />);

    expect(await screen.findByText("Speaker separation")).toBeInTheDocument();
    expect(
      screen.getByText("Identify different voices in your mic and call audio on this Mac."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Voice models: 3D-Speaker CAM++ (Apache-2.0) & Pyannote 3.0 (MIT)"),
    ).toBeInTheDocument();
    expect(await screen.findByText("On this Mac · not downloaded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
  });

  it("downloads the models in-app and reads ready once they are on disk", async () => {
    const fake = installFakeApi();
    renderWithProviders(<SpeakerSeparationRow />);

    fireEvent.click(await screen.findByRole("button", { name: "Download" }));

    expect(await screen.findByText("On this Mac · ready")).toBeInTheDocument();
    expect(fake.diarizationModelDownloadCalls).toBe(1);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("shows progress and lets a download be cancelled", async () => {
    const fake = installFakeApi();
    renderWithProviders(<SpeakerSeparationRow />);
    await screen.findByRole("button", { name: "Download" });

    act(() =>
      fake.emitDiarizationModelProgress({
        modelId: DIARIZATION_CATALOG.id,
        receivedBytes: 10 * 1024 ** 2,
        totalBytes: diarizationTotalBytes(DIARIZATION_CATALOG),
      }),
    );

    expect(await screen.findByText("On this Mac · downloading")).toBeInTheDocument();
    expect(screen.getByText("10 MB of 28 MB")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(fake.diarizationModelCancelCalls).toBe(1));
  });

  it("toggles speakerDiarizationEnabled through Settings", async () => {
    const fake = installFakeApi();
    renderWithProviders(<SpeakerSeparationRow />);

    const toggle = await screen.findByRole("switch", {
      name: "Separate voices automatically",
    });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);

    await waitFor(() => expect(fake.settings.speakerDiarizationEnabled).toBe(false));
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("reports installed models as ready without offering a download", async () => {
    const fake = installFakeApi();
    fake.diarizationModelState = { installed: true, binaryReady: true, progress: null };
    renderWithProviders(<SpeakerSeparationRow />);

    expect(await screen.findByText("On this Mac · ready")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });
});
