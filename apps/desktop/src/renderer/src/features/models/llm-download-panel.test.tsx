import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import {
  DEFAULT_LLM_MODEL_ID,
  llmCatalogEntry,
  type LlmModelState,
  type ModelEntry,
} from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { LlmDownloadPanel } from "./llm-download-panel";

const t = messages.en.models;

/** Non-null lookup, typed for the closures below — a top-level `if (!entry) throw`
 * narrows only in this module's own top-level scope, not inside `state()`. */
function requireLlmEntry(id: string): ModelEntry {
  const found = llmCatalogEntry(id);
  if (!found) throw new Error(`the LLM catalog has no ${id}`);
  return found;
}

const entry = requireLlmEntry(DEFAULT_LLM_MODEL_ID);

function state(overrides: Partial<LlmModelState> = {}): LlmModelState {
  return {
    entry,
    onDisk: false,
    ready: false,
    engineReady: true,
    progress: null,
    diskCheck: null,
    suggested: false,
    machineMemoryBytes: 24 * 1024 ** 3,
    ...overrides,
  };
}

function render(model: LlmModelState) {
  renderWithProviders(
    <LlmDownloadPanel
      model={model}
      pending={false}
      error={null}
      onDownload={() => {}}
      onCancel={() => {}}
    />,
  );
}

describe("LlmDownloadPanel", () => {
  // The panel is a leaf, but `renderWithProviders` mounts the session context.
  beforeEach(() => {
    installFakeApi();
  });

  it("draws why Download is disabled when the engine is missing", () => {
    // The bug this pins: the reason existed, as a `title` tooltip. A native
    // tooltip needs a hover and a pause, so the panel read as a broken button.
    render(state({ engineReady: false }));

    const reason = screen.getByRole("alert");
    expect(reason).toHaveTextContent(t.engineMissing);
    expect(screen.getByRole("button", { name: t.download })).toBeDisabled();
  });

  it("names the command that fixes it, since nothing in the app can", () => {
    // In-app engine install is ADR-0012 Stage 2 and does not exist, so a
    // message without the command leaves the person with no move at all.
    render(state({ engineReady: false }));

    expect(screen.getByRole("alert")).toHaveTextContent("bun run setup:local");
  });

  it("marks the disk line as the blocker only when the space does not fit", () => {
    // Same sentence, two meanings. It must stop reading as neutral metadata
    // the moment it is the reason Download does not work.
    render(
      state({
        diskCheck: { requiredBytes: 2_300_000_000, freeBytes: 1_000_000_000, fits: false },
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent("free");
    expect(screen.getByRole("button", { name: t.download })).toBeDisabled();
  });

  it("leaves a satisfied disk line as plain metadata", () => {
    // The state that produced the confusion: disk fine, engine fine, nothing
    // blocking. No alert, because there is nothing wrong.
    render(
      state({
        diskCheck: { requiredBytes: 2_300_000_000, freeBytes: 14_000_000_000, fits: true },
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.download })).toBeEnabled();
  });

  it("says nothing about engines once the weights are on disk and the engine is there", () => {
    render(state({ onDisk: true, ready: true }));
    expect(screen.queryByRole("button", { name: t.download })).not.toBeInTheDocument();
  });
});
