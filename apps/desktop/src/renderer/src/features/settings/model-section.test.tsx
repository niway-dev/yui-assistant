import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { catalogEntry, type ModelState, type WhisperModelEntry } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ModelSection } from "./model-section";

/** Non-null lookup, typed for use in closures below — a plain `if (!entry) throw` guard next to
 * `const entry = catalogEntry(id)` narrows only in this module's own top-level scope, not inside
 * a nested function declared afterward. */
function requireCatalogEntry(id: string): WhisperModelEntry {
  const entry = catalogEntry(id);
  if (!entry) throw new Error(`model-section.test.tsx: catalog is missing "${id}"`);
  return entry;
}

const SMALL_EN = requireCatalogEntry("small.en");
const LARGE_V3_TURBO = requireCatalogEntry("large-v3-turbo");

/** small.en not on disk, large-v3-turbo on disk — the two states side by side, matching what's actually on this machine today. */
function seedModels(overrides: Partial<Record<string, Partial<ModelState>>> = {}): ModelState[] {
  const base: Record<string, ModelState> = {
    "small.en": { entry: SMALL_EN, onDisk: false, progress: null },
    "large-v3-turbo": { entry: LARGE_V3_TURBO, onDisk: true, progress: null },
  };
  for (const [id, patch] of Object.entries(overrides)) {
    const current = base[id];
    if (current) base[id] = { ...current, ...patch };
  }
  return Object.values(base);
}

describe("ModelSection", () => {
  it("renders each model's size and language scope", async () => {
    installFakeApi({ models: seedModels() });
    renderWithProviders(<ModelSection />);

    // The catalog's own byte counts, formatted for reading — never copied from documentation.
    expect(await screen.findByText("465 MB")).toBeInTheDocument();
    expect(screen.getByText("1.5 GB")).toBeInTheDocument();
    expect(screen.getByText("English only")).toBeInTheDocument();
    expect(screen.getByText("All languages")).toBeInTheDocument();
  });

  it("offers Delete for a model on disk and Download for one that is not", async () => {
    installFakeApi({ models: seedModels() });
    renderWithProviders(<ModelSection />);

    expect(await screen.findByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
  });

  it("shows a progress figure and offers Cancel for a downloading model", async () => {
    installFakeApi({
      models: seedModels({
        "small.en": {
          onDisk: false,
          progress: {
            modelId: "small.en",
            receivedBytes: 100 * 1024 * 1024,
            totalBytes: SMALL_EN.bytes,
          },
        },
      }),
    });
    renderWithProviders(<ModelSection />);

    expect(await screen.findByText("100 MB of 465 MB")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  // The persisted selection, not the (possibly stale, possibly never-started)
  // engine state — this is what makes the sentence true of the *next*
  // session regardless of what a currently-running one started with.
  it("names the model the next session uses", async () => {
    installFakeApi({
      models: seedModels(),
      settings: { transcriptionModelId: "large-v3-turbo" },
    });
    renderWithProviders(<ModelSection />);

    expect(await screen.findByText("Next session uses: large-v3-turbo")).toBeInTheDocument();
  });

  it("selecting a row updates what the next session uses line names, and persists the choice", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      models: seedModels(),
      settings: { transcriptionModelId: "large-v3-turbo" },
    });
    renderWithProviders(<ModelSection />);

    expect(await screen.findByText("Next session uses: large-v3-turbo")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /small\.en/i }));

    expect(await screen.findByText("Next session uses: small.en")).toBeInTheDocument();
    expect(state.settings.transcriptionModelId).toBe("small.en");
  });

  it("allows selecting a model that is not downloaded, without starting a download", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      models: seedModels(),
      settings: { transcriptionModelId: "large-v3-turbo" },
    });
    renderWithProviders(<ModelSection />);

    await user.click(await screen.findByRole("radio", { name: /small\.en/i }));

    expect(await screen.findByText("Next session uses: small.en")).toBeInTheDocument();
    expect(state.modelDownloadCalls).toEqual([]);
  });

  it("disables every action, selection included, while a session is running, explaining why", async () => {
    installFakeApi({
      models: seedModels(),
      currentSession: { sessionId: "s1", profileSlug: "acme" },
    });
    renderWithProviders(<ModelSection />);

    const deleteButton = await screen.findByRole("button", { name: "Delete" });
    const downloadButton = screen.getByRole("button", { name: "Download" });
    const radios = screen.getAllByRole("radio");

    expect(deleteButton).toBeDisabled();
    expect(downloadButton).toBeDisabled();
    for (const radio of radios) expect(radio).toBeDisabled();
    expect(screen.getByText("Downloads pause while a session is running.")).toBeInTheDocument();
  });

  // The rule that outlives this task (see the requirements brief): the control
  // may state a size (a catalog fact) or what's on disk (a filesystem fact),
  // but never a claim of quality. Made non-vacuous by first asserting real
  // content actually rendered — an empty section would otherwise sail through
  // the "does not contain" checks below for the wrong reason.
  it("never says one model is better than another", async () => {
    installFakeApi({ models: seedModels() });
    renderWithProviders(<ModelSection />);

    const section = screen.getByTestId("model-section");
    await waitFor(() => expect(section.textContent ?? "").toContain(SMALL_EN.id));

    const text = section.textContent ?? "";
    for (const word of ["accurate", "better", "best", "recommended", "faster"]) {
      expect(text.toLowerCase()).not.toContain(word);
    }
  });
});
