import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LLM_CATALOG, llmCatalogEntry, type ModelEntry } from "@shared/types";
import { installFakeApi, type LlmModelSeed } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { LanguageModelSection } from "./language-model-section";

/** Non-null lookup, typed for use in closures below. */
function requireCatalogEntry(id: string): ModelEntry {
  const entry = llmCatalogEntry(id);
  if (!entry) throw new Error(`language-model-section.test.tsx: catalog is missing "${id}"`);
  return entry;
}

const PHI = requireCatalogEntry("phi-3.5-mini-instruct");
const LLAMA = requireCatalogEntry("llama-3.1-8b-instruct");

/**
 * A synthetic verified entry exercises selection and size rendering without
 * coupling the UI contract to the default model's measured file size.
 */
const VERIFIED_FIXTURE: ModelEntry = {
  ...LLAMA,
  id: "fixture-verified-model",
  verified: true,
  bytes: 1_500 * 1024 * 1024,
  sha256: "a".repeat(64),
  source: { repository: "fixture/repo", revision: "a".repeat(40) },
};

const ABUNDANT_DISK_CHECK = {
  requiredBytes: 2_000 * 1024 * 1024,
  freeBytes: 400_000 * 1024 * 1024,
  fits: true,
};
const SCARCE_DISK_CHECK = {
  requiredBytes: 2_000 * 1024 * 1024,
  freeBytes: 100 * 1024 * 1024,
  fits: false,
};

function seedModels(
  overrides: Partial<Record<string, Partial<LlmModelSeed>>> = {},
): LlmModelSeed[] {
  const base: Record<string, LlmModelSeed> = {
    // Already installed by default, so PHI never adds a stray "Download"
    // button to a test that is not itself about the download surface.
    [PHI.id]: { entry: PHI, onDisk: true, ready: true, engineReady: true },
    [LLAMA.id]: { entry: LLAMA, onDisk: false, ready: false },
  };
  for (const [id, patch] of Object.entries(overrides)) {
    const current = base[id];
    if (current) base[id] = { ...current, ...patch };
  }
  return Object.values(base);
}

describe("LanguageModelSection", () => {
  it("lists every catalog entry, verified or not, with its language scope", async () => {
    installFakeApi({ llmModels: seedModels() });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findByText(PHI.id)).toBeInTheDocument();
    expect(screen.getByText(LLAMA.id)).toBeInTheDocument();
    // Real catalog facts, not invented language groupings.
    expect(screen.getByText(`Languages: ${LLAMA.languages.join(", ")}`)).toBeInTheDocument();
  });

  it("says Built with Llama when a Llama model is listed, and not otherwise", async () => {
    installFakeApi({ llmModels: seedModels() });
    const { unmount } = renderWithProviders(<LanguageModelSection />);
    expect(await screen.findByText("Built with Llama")).toBeInTheDocument();
    unmount();

    installFakeApi({ llmModels: [{ entry: PHI, onDisk: true, ready: true, engineReady: true }] });
    renderWithProviders(<LanguageModelSection />);
    await screen.findByText(PHI.id);
    expect(screen.queryByText("Built with Llama")).toBeNull();
  });

  it("labels each Qwen tier with the hardware it is meant for", async () => {
    const tiers = ["qwen3.5-2b-instruct", "qwen3.5-4b-instruct", "qwen3.5-9b-instruct"].map(
      (id) => ({ entry: requireCatalogEntry(id), onDisk: true, ready: true }),
    );
    installFakeApi({ llmModels: tiers });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findByText("Light — for 8 GB Macs")).toBeInTheDocument();
    expect(screen.getByText("Balanced — for 16 GB or more")).toBeInTheDocument();
    expect(
      screen.getByText("Heavy — for 24 GB or more; about twice as slow as Balanced"),
    ).toBeInTheDocument();
  });

  it("marks the entry suggested for this Mac's memory and flags a tier made for more (ADR-0060)", async () => {
    const sixteenGb = 16 * 1024 ** 3;
    const tiers = ["qwen3.5-2b-instruct", "qwen3.5-4b-instruct", "qwen3.5-9b-instruct"].map(
      (id) => ({
        entry: requireCatalogEntry(id),
        onDisk: false,
        ready: false,
        suggested: id === "qwen3.5-4b-instruct",
        machineMemoryBytes: sixteenGb,
      }),
    );
    installFakeApi({ llmModels: tiers });
    renderWithProviders(<LanguageModelSection />);

    const balanced = await screen.findByTestId("language-model-row-qwen3.5-4b-instruct");
    expect(within(balanced).getByText("Suggested for this Mac's 16 GB")).toBeInTheDocument();
    const heavy = screen.getByTestId("language-model-row-qwen3.5-9b-instruct");
    expect(
      within(heavy).getByText("Made for 24 GB or more; this Mac has 16 GB"),
    ).toBeInTheDocument();
    const light = screen.getByTestId("language-model-row-qwen3.5-2b-instruct");
    expect(within(light).queryByText(/Suggested|Made for/)).toBeNull();
  });

  it("draws an unverified entry disabled, says its size has not been verified, and offers no Download", async () => {
    installFakeApi({ llmModels: seedModels() });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findAllByText("Size not verified yet")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: new RegExp(LLAMA.id) })).toBeDisabled();
    expect(screen.getByRole("radio", { name: new RegExp(PHI.id) })).toBeEnabled();
  });

  it("shows a real size for a verified entry and offers Download when it is not on disk", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    // Once from the row's own size line, once from the download panel below it.
    expect(await screen.findAllByText("1.5 GB")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("offers neither Download nor a download panel for a model already on disk and ready", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: true, ready: true, engineReady: true },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    const row = within(await screen.findByTestId(`language-model-row-${VERIFIED_FIXTURE.id}`));
    await row.findByText("Installed");
    expect(row.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    expect(row.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("says the engine is missing for a model whose weights are on disk but the engine is not", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: true, ready: false, engineReady: false },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    expect(
      await screen.findByText(
        "The local engine is missing. Run bun run setup:local from the repository root to install it.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("disables Download with the reason when there is not enough free disk space", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false, ready: false, diskCheck: SCARCE_DISK_CHECK },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findByText(/^Needs .* free$/)).toBeInTheDocument();
    const downloadButton = screen.getByRole("button", { name: "Download" });
    expect(downloadButton).toBeDisabled();
    expect(downloadButton).toHaveAttribute("aria-description", expect.stringContaining("Needs"));
  });

  it("downloads a model on Download, and refreshes to on-disk once the call resolves", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    await user.click(await screen.findByRole("button", { name: "Download" }));

    expect(state.llmModelDownloadCalls).toEqual([VERIFIED_FIXTURE.id]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument(),
    );
  });

  it("shows a progress figure and offers Cancel for a downloading model", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        {
          entry: VERIFIED_FIXTURE,
          onDisk: false,
          ready: false,
          progress: {
            modelId: VERIFIED_FIXTURE.id,
            receivedBytes: 750 * 1024 * 1024,
            totalBytes: 1_500 * 1024 * 1024,
          },
        },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findByText("750 MB of 1.5 GB")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("shows the checksum-failed message and a Retry button when a download fails that way", async () => {
    const user = userEvent.setup();
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
      ],
      llmModelDownloadOutcomes: {
        [VERIFIED_FIXTURE.id]: {
          status: "checksum-failed",
          expected: "a".repeat(64),
          actual: "b".repeat(64),
        },
      },
    });
    renderWithProviders(<LanguageModelSection />);

    await user.click(await screen.findByRole("button", { name: "Download" }));

    expect(
      await screen.findByText("The download did not match its checksum and was discarded."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("cancels a download in progress", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      llmModels: [
        ...seedModels(),
        {
          entry: VERIFIED_FIXTURE,
          onDisk: false,
          ready: false,
          progress: {
            modelId: VERIFIED_FIXTURE.id,
            receivedBytes: 10,
            totalBytes: 1_500 * 1024 * 1024,
          },
        },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    await user.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(state.llmModelCancelCalls).toEqual([VERIFIED_FIXTURE.id]);
  });

  it("names this Mac's memory in the header, once", async () => {
    const sixteenGb = 16 * 1024 ** 3;
    installFakeApi({
      llmModels: seedModels().map((model) => ({ ...model, machineMemoryBytes: sixteenGb })),
    });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findByText("Language model · this Mac has 16 GB")).toBeInTheDocument();
  });

  it("says 'In use' on the selected model once it can run, and lets a verified selection move it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      llmModels: [...seedModels(), { entry: VERIFIED_FIXTURE, onDisk: true, ready: true }],
      settings: {
        answers: {
          version: 1,
          tier: "LOCAL",
          vendor: "LLAMA_CPP",
          modelId: LLM_CATALOG.models[0]!.id,
          localModelId: LLM_CATALOG.models[0]!.id,
        },
      },
    });
    renderWithProviders(<LanguageModelSection />);

    const fixtureRow = within(
      await screen.findByTestId(`language-model-row-${VERIFIED_FIXTURE.id}`),
    );
    expect(fixtureRow.getByText("Installed")).toBeInTheDocument();
    expect(screen.queryByText("In use")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: new RegExp(VERIFIED_FIXTURE.id) }));

    expect(await fixtureRow.findByText("In use")).toBeInTheDocument();
    // The tier is left where it was (BYOK/Gemini here): only the local model changes.
    expect(state.settings.answers).toMatchObject({
      tier: "BYOK",
      vendor: "GEMINI",
      modelId: "gemini-3.8-flash",
      localModelId: VERIFIED_FIXTURE.id,
    });
  });

  it("on the LOCAL tier, a selection moves modelId with localModelId", async () => {
    const user = userEvent.setup();
    const local = LLM_CATALOG.models[0]!.id;
    const state = installFakeApi({
      llmModels: [...seedModels(), { entry: VERIFIED_FIXTURE, onDisk: true, ready: true }],
    });
    renderWithProviders(<LanguageModelSection />, {
      ...DEFAULT_SETTINGS,
      answers: {
        version: 1,
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: local,
        localModelId: local,
      },
    });

    await user.click(await screen.findByRole("radio", { name: new RegExp(VERIFIED_FIXTURE.id) }));

    await waitFor(() =>
      expect(state.settings.answers).toMatchObject({
        tier: "LOCAL",
        modelId: VERIFIED_FIXTURE.id,
        localModelId: VERIFIED_FIXTURE.id,
      }),
    );
  });

  it("a selected model that is not downloaded says so, not 'In use'", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
      ],
    });
    renderWithProviders(<LanguageModelSection />, {
      ...DEFAULT_SETTINGS,
      answers: { ...DEFAULT_SETTINGS.answers, localModelId: VERIFIED_FIXTURE.id },
    });

    const row = within(await screen.findByTestId(`language-model-row-${VERIFIED_FIXTURE.id}`));
    expect(row.getByRole("radio")).toBeChecked();
    expect(row.getByText("Not downloaded")).toBeInTheDocument();
    expect(row.queryByText("In use")).not.toBeInTheDocument();
  });

  it("disables selection while a session is running, explaining why", async () => {
    installFakeApi({
      llmModels: [...seedModels(), { entry: VERIFIED_FIXTURE, onDisk: true, ready: true }],
      currentSession: { sessionId: "s1", profileSlug: "acme" },
    });
    renderWithProviders(<LanguageModelSection />);

    await screen.findByText(VERIFIED_FIXTURE.id);
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(screen.getByText("Selection pauses while a session is running.")).toBeInTheDocument();
  });

  // The rule that outlives this task: the section may state a size (a
  // catalog fact) or what's on disk (a filesystem fact), or describe
  // language coverage, but never a claim of quality. Made non-vacuous by
  // first asserting real content actually rendered.
  it("never says one model is better than another, or presents language coverage as a tested claim", async () => {
    const tiers = ["qwen3.5-2b-instruct", "qwen3.5-4b-instruct", "qwen3.5-9b-instruct"].map(
      (id) => ({ entry: requireCatalogEntry(id), onDisk: true, ready: true }),
    );
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
        ...tiers,
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    const section = screen.getByTestId("language-model-section");
    await waitFor(() => expect(section.textContent ?? "").toContain(PHI.id));
    await waitFor(() => expect(section.textContent ?? "").toContain("Heavy"));

    const text = section.textContent ?? "";
    for (const word of ["accurate", "better", "best", "recommended", "faster", "tested"]) {
      expect(text.toLowerCase()).not.toContain(word);
    }
  });
});
