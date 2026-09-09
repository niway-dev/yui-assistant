import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LLM_CATALOG, llmCatalogEntry, type LlmModelState, type ModelEntry } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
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
 * The shipped catalog carries no verified entry yet (`llm-catalog.ts`'s own
 * doc comment — Task 7 is deferred). This fixture is the same seam
 * `reasoning-provider.test.ts` already relies on to exercise the "happy
 * path" without a real 1.5 GB download: a verified entry the real catalog
 * does not ship.
 */
const VERIFIED_FIXTURE: ModelEntry = {
  ...LLAMA,
  id: "fixture-verified-model",
  verified: true,
  bytes: 1_500 * 1024 * 1024,
  sha256: "a".repeat(64),
};

function seedModels(
  overrides: Partial<Record<string, Partial<LlmModelState>>> = {},
): LlmModelState[] {
  const base: Record<string, LlmModelState> = {
    [PHI.id]: { entry: PHI, onDisk: false },
    [LLAMA.id]: { entry: LLAMA, onDisk: false },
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

  it("draws an unverified entry disabled, says its size has not been verified, and offers no Download", async () => {
    installFakeApi({ llmModels: seedModels() });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findAllByText("Size not verified yet")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
  });

  it("shows a real size for a verified entry, but offers no Download or Delete — the surface ships list and available only", async () => {
    installFakeApi({
      llmModels: [
        ...seedModels(),
        { entry: VERIFIED_FIXTURE, onDisk: false },
        { entry: { ...VERIFIED_FIXTURE, id: "fixture-on-disk" }, onDisk: true },
      ],
    });
    renderWithProviders(<LanguageModelSection />);

    expect(await screen.findAllByText("1.5 GB")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("tells the person nothing in this catalog can be downloaded in this build", async () => {
    installFakeApi({ llmModels: seedModels() });
    renderWithProviders(<LanguageModelSection />);

    expect(
      await screen.findByText(
        "No model in this catalog has been measured yet, so none can be downloaded in this build.",
      ),
    ).toBeInTheDocument();
  });

  it("names the model the next session reasons with, and lets a verified selection change it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      llmModels: [...seedModels(), { entry: VERIFIED_FIXTURE, onDisk: false }],
      settings: { localReasoningModelId: LLM_CATALOG.models[0]!.id },
    });
    renderWithProviders(<LanguageModelSection />);

    expect(
      await screen.findByText(`Next session reasons with: ${LLM_CATALOG.models[0]!.id}`),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: new RegExp(VERIFIED_FIXTURE.id) }));

    expect(
      await screen.findByText(`Next session reasons with: ${VERIFIED_FIXTURE.id}`),
    ).toBeInTheDocument();
    expect(state.settings.localReasoningModelId).toBe(VERIFIED_FIXTURE.id);
  });

  it("disables selection while a session is running, explaining why", async () => {
    installFakeApi({
      llmModels: [...seedModels(), { entry: VERIFIED_FIXTURE, onDisk: false }],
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
    installFakeApi({ llmModels: [...seedModels(), { entry: VERIFIED_FIXTURE, onDisk: false }] });
    renderWithProviders(<LanguageModelSection />);

    const section = screen.getByTestId("language-model-section");
    await waitFor(() => expect(section.textContent ?? "").toContain(PHI.id));

    const text = section.textContent ?? "";
    for (const word of ["accurate", "better", "best", "recommended", "faster", "tested"]) {
      expect(text.toLowerCase()).not.toContain(word);
    }
  });
});
