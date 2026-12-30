import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CallRecapFile, CallRecapState } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { RecapCard } from "./recap-card";
import { formatClock } from "./replay-transcript";
import { ReplayPageContext, type ReplayPageControls } from "./replay-page-context";

const STARTED_AT = 1_760_000_000_000;
/** Segment onsets: 12:53 and 14:02 into the call. */
const SEG_A = `${STARTED_AT + (12 * 60 + 53) * 1000}:them`;
const SEG_B = `${STARTED_AT + (14 * 60 + 2) * 1000}:me`;
const ASK = String(STARTED_AT + 20 * 60 * 1000);

function recapFile(version: number, overrides: Partial<CallRecapFile> = {}): CallRecapFile {
  return {
    version,
    createdAt: Date.UTC(2026, 9, 24, 12),
    engine: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen3-4b" },
    coversParts: [0],
    segmentKeys: [SEG_A, SEG_B],
    markerKeys: [ASK],
    body: {
      summary: `They agreed on a two-year term (v${version}).`,
      decisions: [{ text: "Two-year term", evidence: [1] }],
      open_items: [{ text: "SLA wording", owner: "them", evidence: [2] }],
      action_items: [{ text: "Send the contract", owner: "me", due: "Friday", evidence: [2] }],
      questions_asked_to_yui: [
        { marker_id: 1, question: "What is the term?", answered: true },
        { marker_id: 2, question: "Who signs?", answered: false },
      ],
      checklist: [
        { item: "Confirm price", status: "done", evidence: [1] },
        { item: "Ask about SLA", status: "open" },
        { item: "Mention onboarding", status: "skipped" },
      ],
    },
    ...overrides,
  };
}

function controls(overrides: Partial<ReplayPageControls> = {}): ReplayPageControls {
  return {
    hasAudio: true,
    startedAt: STARTED_AT,
    positionOf: (t) => t - STARTED_AT,
    formatPosition: formatClock,
    seek: vi.fn(),
    highlightSegment: vi.fn(),
    highlightedKey: null,
    ...overrides,
  };
}

function renderCard(
  seed: { state?: CallRecapState; files?: CallRecapFile[]; regenerateStarts?: boolean },
  page: ReplayPageControls = controls(),
) {
  const api = installFakeApi({
    ...(seed.state ? { callRecapStates: { s1: seed.state } } : {}),
    ...(seed.files ? { callRecapFiles: { s1: seed.files } } : {}),
    ...(seed.regenerateStarts !== undefined
      ? { callRecapRegenerateStarts: seed.regenerateStarts }
      : {}),
  });
  renderWithProviders(
    <ReplayPageContext.Provider value={page}>
      <RecapCard sessionId="s1" startedAt={STARTED_AT} />
    </ReplayPageContext.Provider>,
  );
  return { api, page };
}

const complete = (latestVersion: number): CallRecapState => ({
  latestVersion,
  status: "complete",
  attempts: 1,
  completedAt: 1,
});

describe("RecapCard: every state says what is going on", () => {
  it("generating with no recap yet: says so and disables Regenerate", async () => {
    renderCard({ state: { latestVersion: 0, status: "generating", attempts: 1 } });
    expect(await screen.findByText("Yui is writing the recap of this call.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
  });

  it("pending: the recap waits for the model, with no retry while nothing failed", async () => {
    renderCard({ state: { latestVersion: 0, status: "pending", attempts: 0 } });
    expect(await screen.findByText("Recap waits for the model")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("pending after a failed attempt: shows the error and offers Retry", async () => {
    const user = userEvent.setup();
    const { api } = renderCard({
      state: { latestVersion: 0, status: "pending", attempts: 1, lastError: "vendor down" },
    });
    expect(await screen.findByText("Last error: vendor down")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(api.callRecapRegenerateCalls).toEqual(["s1"]);
  });

  it("failed: shows the error and Retry regenerates", async () => {
    const user = userEvent.setup();
    const { api } = renderCard({
      state: { latestVersion: 0, status: "failed", attempts: 3, lastError: "timeout" },
    });
    expect(await screen.findByText("Recap failed")).toBeInTheDocument();
    expect(screen.getByText("Last error: timeout")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(api.callRecapRegenerateCalls).toEqual(["s1"]);
  });

  it("refused: says a confidential profile needs a local model", async () => {
    renderCard({ state: { latestVersion: 0, status: "refused", attempts: 1, lastError: "x" } });
    expect(
      await screen.findByText("Confidential profile: needs a local model"),
    ).toBeInTheDocument();
  });

  it("not started (an older call): offers to generate one", async () => {
    const user = userEvent.setup();
    const { api } = renderCard({});
    expect(await screen.findByText("No recap for this call yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Generate recap" }));
    expect(api.callRecapRegenerateCalls).toEqual(["s1"]);
  });

  it("unstructured: shows the model's text as it came, and says why", async () => {
    renderCard({
      state: complete(1),
      files: [recapFile(1, { body: { unstructured: "Plain words about the call." } })],
    });
    expect(await screen.findByText("Plain words about the call.")).toBeInTheDocument();
    expect(screen.getByText(/did not return a structured recap/)).toBeInTheDocument();
  });

  it("a new version generating keeps the current one on screen", async () => {
    renderCard({
      state: { latestVersion: 1, status: "generating", attempts: 1 },
      files: [recapFile(1)],
    });
    expect(await screen.findByText("They agreed on a two-year term (v1).")).toBeInTheDocument();
    expect(screen.getByText("Generating a new version…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
  });
});

describe("RecapCard: the structured recap", () => {
  it("renders the header, every section, owners, dues, answered and checklist status", async () => {
    renderCard({ state: complete(2), files: [recapFile(1), recapFile(2)] });
    const card = await screen.findByTestId("recap-card");
    expect(
      await within(card).findByText("They agreed on a two-year term (v2)."),
    ).toBeInTheDocument();
    expect(within(card).getByText(/^v2 of 2 · This Mac · qwen3-4b · /)).toBeInTheDocument();
    for (const title of [
      "Decisions",
      "Open items",
      "Action items",
      "Questions asked to Yui",
      "Checklist",
    ]) {
      expect(within(card).getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(within(card).getByText("Them")).toBeInTheDocument();
    expect(within(card).getByText("Me")).toBeInTheDocument();
    expect(within(card).getByText("Due Friday")).toBeInTheDocument();
    expect(within(card).getByText("Answered")).toBeInTheDocument();
    expect(within(card).getByText("Unanswered")).toBeInTheDocument();
    expect(within(card).getByText("Done")).toBeInTheDocument();
    expect(within(card).getByText("Open")).toBeInTheDocument();
    expect(within(card).getByText("Skipped")).toBeInTheDocument();
  });

  it("shows a named owner label in place of the channel default", async () => {
    const file = recapFile(1);
    const body = file.body as Extract<CallRecapFile["body"], { open_items: unknown }>;
    body.open_items = [{ text: "SLA wording", owner: "them", ownerLabel: "Ana", evidence: [2] }];
    body.action_items = [{ text: "Send the contract", ownerLabel: "Bob", evidence: [2] }];
    renderCard({ state: complete(1), files: [file] });
    const card = await screen.findByTestId("recap-card");
    expect(within(card).getByText("Ana")).toHaveAttribute("data-owner", "them");
    expect(within(card).getByText("Bob")).toBeInTheDocument();
    expect(within(card).queryByText("Them")).not.toBeInTheDocument();
  });

  it("an evidence chip seeks the replay to the segment and points at it in the transcript", async () => {
    const user = userEvent.setup();
    const { page } = renderCard({ state: complete(1), files: [recapFile(1)] });
    const decisions = (await screen.findByRole("heading", { name: "Decisions" })).parentElement!;
    await user.click(within(decisions).getByRole("button", { name: "Go to 12:53" }));
    expect(page.seek).toHaveBeenCalledWith((12 * 60 + 53) * 1000);
    expect(page.highlightSegment).toHaveBeenCalledWith(SEG_A);
  });

  it("a chip goes through the page's timeline, so on a resumed call it seeks into the right part", async () => {
    const user = userEvent.setup();
    // Illustrative mapping: everything lands 5 s into the timeline, labelled as part 2.
    const { page } = renderCard(
      { state: complete(1), files: [recapFile(1)] },
      controls({ positionOf: () => 5_000, formatPosition: () => "Part 2 · 0:05" }),
    );
    const decisions = (await screen.findByRole("heading", { name: "Decisions" })).parentElement!;
    await user.click(within(decisions).getByRole("button", { name: "Go to Part 2 · 0:05" }));
    expect(page.seek).toHaveBeenCalledWith(5_000);
  });

  it("without audio a chip only scrolls the transcript to the segment", async () => {
    const user = userEvent.setup();
    const { page } = renderCard(
      { state: complete(1), files: [recapFile(1)] },
      controls({ hasAudio: false }),
    );
    const open = (await screen.findByRole("heading", { name: "Open items" })).parentElement!;
    await user.click(within(open).getByRole("button", { name: "Go to 14:02" }));
    expect(page.seek).not.toHaveBeenCalled();
    expect(page.highlightSegment).toHaveBeenCalledWith(SEG_B);
  });

  it("a question chip seeks to when it was asked", async () => {
    const user = userEvent.setup();
    const { page } = renderCard({ state: complete(1), files: [recapFile(1)] });
    const questions = (await screen.findByRole("heading", { name: "Questions asked to Yui" }))
      .parentElement!;
    await user.click(within(questions).getByRole("button", { name: "Go to 20:00" }));
    expect(page.seek).toHaveBeenCalledWith(20 * 60 * 1000);
    // "Who signs?" points at a marker that does not exist: no chip.
    expect(within(questions).getAllByRole("button")).toHaveLength(1);
  });

  it("a point whose evidence resolves to nothing is shown without a chip", async () => {
    renderCard({
      state: complete(1),
      files: [
        recapFile(1, {
          body: {
            summary: "s",
            decisions: [{ text: "Unbacked point", evidence: [9] }],
            open_items: [],
            action_items: [],
            questions_asked_to_yui: [],
            checklist: [],
          },
        }),
      ],
    });
    const point = (await screen.findByText("Unbacked point")).closest("li")!;
    expect(within(point).queryByRole("button")).not.toBeInTheDocument();
  });

  it("the version picker opens an older version, in the DOM", async () => {
    const user = userEvent.setup();
    const { api } = renderCard({ state: complete(2), files: [recapFile(1), recapFile(2)] });
    await user.click(await screen.findByRole("button", { name: "Recap version" }));
    await user.click(screen.getByRole("option", { name: "Version 1" }));
    expect(await screen.findByText("They agreed on a two-year term (v1).")).toBeInTheDocument();
    expect(api.callRecapGetCalls.at(-1)).toEqual({ sessionId: "s1", version: 1 });
  });

  it("Regenerate asks main and the card shows Generating… until the run finishes", async () => {
    const user = userEvent.setup();
    const { api } = renderCard({ state: complete(1), files: [recapFile(1)] });
    await user.click(await screen.findByRole("button", { name: "Regenerate" }));
    expect(api.callRecapRegenerateCalls).toEqual(["s1"]);
    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();

    api.callRecapStates.s1 = complete(2);
    api.callRecapFiles.s1 = [recapFile(1), recapFile(2)];
    act(() =>
      api.emitCallRecapFinished({
        sessionId: "s1",
        outcome: { kind: "complete", version: 2, structured: true, droppedEvidence: 0 },
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("They agreed on a two-year term (v2).")).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
  });
});
