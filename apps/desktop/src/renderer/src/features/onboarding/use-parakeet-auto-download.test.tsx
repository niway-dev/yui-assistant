import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { resetParakeetAutoDownload } from "./parakeet-auto-download-session";
import { SetupWizard } from "./setup-wizard";

const FRESH = { ...DEFAULT_SETTINGS, hasCompletedOnboarding: false, setupVersion: 0 };
const SEED = { settings: { hasCompletedOnboarding: false, setupVersion: 0 } };
const MISSING = [{ mode: "local-parakeet" as const, installed: false }];

function open() {
  return renderWithProviders(<SetupWizard mode="first-run" onClose={vi.fn()} />, FRESH);
}

/** Lets the engines list load and any effect that follows it run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("automatic Parakeet download", () => {
  it("starts exactly once when the checkpoint is missing, even if the wizard reopens", async () => {
    const state = installFakeApi({ ...SEED, transcriptionEngines: MISSING });
    const first = open();
    await waitFor(() => expect(state.transcriptionModelDownloadCalls).toHaveLength(1));
    first.unmount();
    // Reopening in the same app session must not start another one.
    state.transcriptionEngines = MISSING.map((engine) => ({
      ...engine,
      model: { ...state.transcriptionEngines[0]!.model, onDisk: false, progress: null },
    })) as typeof state.transcriptionEngines;
    open();
    await settle();
    expect(state.transcriptionModelDownloadCalls).toHaveLength(1);
  });

  it("does not start when the checkpoint is already on disk", async () => {
    const state = installFakeApi({
      ...SEED,
      transcriptionEngines: [{ mode: "local-parakeet", installed: true }],
    });
    open();
    await settle();
    expect(state.transcriptionModelDownloadCalls).toEqual([]);
  });

  it("does not start when a download is already running", async () => {
    const state = installFakeApi({
      ...SEED,
      transcriptionEngines: [
        {
          mode: "local-parakeet",
          installed: false,
          model: { progress: { modelId: "x", receivedBytes: 10, totalBytes: 100 } },
        },
      ],
    });
    open();
    await settle();
    expect(state.transcriptionModelDownloadCalls).toEqual([]);
  });

  it("does not start when the engine binary is missing from the build", async () => {
    const state = installFakeApi({
      ...SEED,
      transcriptionEngines: [
        { mode: "local-parakeet", installed: false, model: { engineReady: false } },
      ],
    });
    open();
    await settle();
    expect(state.transcriptionModelDownloadCalls).toEqual([]);
  });

  it("never retries a failed or cancelled attempt on its own", async () => {
    for (const outcome of [
      { status: "failed", message: "offline" },
      { status: "cancelled" },
    ] as const) {
      const state = installFakeApi({
        ...SEED,
        transcriptionEngines: MISSING,
        transcriptionModelDownloadOutcome: outcome,
      });
      const view = open();
      await waitFor(() => expect(state.transcriptionModelDownloadCalls).toHaveLength(1));
      await settle();
      expect(state.transcriptionModelDownloadCalls).toHaveLength(1);
      view.unmount();
      open().unmount();
      await settle();
      expect(state.transcriptionModelDownloadCalls).toHaveLength(1);
      // A new app session for the next outcome.
      resetParakeetAutoDownload();
    }
  });
});

describe("rail line for the on-device transcription", () => {
  it("shows live progress while downloading", async () => {
    installFakeApi({
      ...SEED,
      transcriptionEngines: [
        {
          mode: "local-parakeet",
          installed: false,
          model: {
            bytes: 600 * 1024 ** 2,
            progress: { modelId: "x", receivedBytes: 150 * 1024 ** 2, totalBytes: 600 * 1024 ** 2 },
          },
        },
      ],
    });
    open();
    await waitFor(() =>
      expect(screen.getByTestId("setup-rail-transcription")).toHaveTextContent(
        "Downloading on-device transcription · 150 MB/600 MB",
      ),
    );
  });

  it("says it is ready once on disk", async () => {
    installFakeApi({
      ...SEED,
      transcriptionEngines: [{ mode: "local-parakeet", installed: true }],
    });
    open();
    await waitFor(() =>
      expect(screen.getByTestId("setup-rail-transcription")).toHaveTextContent(
        "On-device transcription ready",
      ),
    );
  });

  it("points to Get ready when the download failed", async () => {
    installFakeApi({
      ...SEED,
      transcriptionEngines: MISSING,
      transcriptionModelDownloadOutcome: { status: "failed", message: "offline" },
    });
    open();
    await waitFor(() =>
      expect(screen.getByTestId("setup-rail-transcription")).toHaveTextContent(
        "Download failed — retry in Get ready",
      ),
    );
  });
});
