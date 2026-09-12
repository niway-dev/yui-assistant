import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { SessionEvent } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { RecapsTab } from "./recaps-tab";

const t = messages.en.panel;

const EARLIER_RECAP = {
  t: 60_000,
  kind: "recap",
  recapId: "r1",
  coverageStartMs: 0,
  coverageEndMs: 60_000,
  text: "## Summary\nThe earlier recap's lead.\n\n## Agreements\n- none",
  modelId: "gemini-2.5-flash",
  chunks: 1,
} as const;

const LATER_RECAP = {
  t: 120_000,
  kind: "recap",
  recapId: "r2",
  coverageStartMs: 0,
  coverageEndMs: 120_000,
  text: "## Summary\nThe later recap's lead.\n\n## Agreements\n- none",
  modelId: "gemini-2.5-flash",
  chunks: 1,
} as const;

describe("RecapsTab", () => {
  it("renders two cards newest first, with leads and coverage", () => {
    installFakeApi({});
    renderWithProviders(
      <RecapsTab events={[EARLIER_RECAP, LATER_RECAP] as unknown as SessionEvent[]} />,
    );

    const rows = screen.getAllByTestId("recaps-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getAllByText("The later recap's lead.")[0]).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText("The earlier recap's lead.")[0]).toBeInTheDocument();
  });

  it("shows the empty state text with no recaps", () => {
    installFakeApi({});
    renderWithProviders(<RecapsTab events={[]} />);
    expect(screen.getByText(t.recapsEmpty)).toBeInTheDocument();
  });

  it("expanding a card is DOM only — no api call follows", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({});
    renderWithProviders(<RecapsTab events={[EARLIER_RECAP] as unknown as SessionEvent[]} />);

    const summary = screen.getByText(t.recapExpand);
    await user.click(summary);

    expect(await screen.findByText(/Agreements/)).toBeInTheDocument();
    expect(state.recapCalls).toHaveLength(0);
    expect(state.askCalls).toHaveLength(0);
  });
});
