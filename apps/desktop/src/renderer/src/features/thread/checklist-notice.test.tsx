import type { ChecklistThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { ChecklistNotice } from "./checklist-notice";

const ROW: ChecklistThreadRow = { kind: "checklist", itemId: "abc123", status: "done", t: 10 };

describe("ChecklistNotice", () => {
  // ChecklistNotice itself never touches window.api, but renderWithProviders
  // wraps every component in I18nRoot over a seeded settings store, which do.
  beforeEach(() => {
    installFakeApi();
  });

  it("renders the status prominently", () => {
    renderWithProviders(<ChecklistNotice row={ROW} />);
    expect(screen.getByText("done")).toBeInTheDocument();
  });

  it("renders the item id, since nothing yet maps it back to the checklist item's own text (Phase 6/D16)", () => {
    renderWithProviders(<ChecklistNotice row={ROW} />);
    expect(screen.getByText(/abc123/)).toBeInTheDocument();
  });

  it("exposes a data-row-key derived from t and itemId", () => {
    const { container } = renderWithProviders(<ChecklistNotice row={ROW} />);
    expect(container.querySelector('[data-row-key="checklist-10-abc123"]')).toBeInTheDocument();
  });
});
