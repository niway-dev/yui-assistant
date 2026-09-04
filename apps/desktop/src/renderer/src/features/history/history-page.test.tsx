import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { SessionSummary } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { HistoryPage } from "./history-page";

const COMPLETE_SESSION: SessionSummary = {
  sessionId: "s1",
  profileSlug: "interview",
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_100_000,
  digest: { status: "complete", attempts: 1, completedAt: 1_700_000_150_000 },
};

const FAILED_SESSION: SessionSummary = {
  sessionId: "s2",
  profileSlug: "meeting",
  startedAt: 1_700_000_200_000,
  endedAt: 1_700_000_300_000,
  digest: { status: "failed", attempts: 3, lastError: "boom" },
};

describe("HistoryPage (docs/execution-plan.md Phase 9 — same projection as the live view)", () => {
  it("shows an empty state with no stored sessions", async () => {
    installFakeApi({ sessionHistory: [] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/no sessions yet/i)).toBeInTheDocument();
  });

  it("lists every stored session with its digest status badge", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText("interview", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("meeting", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Summarized")).toBeInTheDocument();
    expect(screen.getByText("Summary failed")).toBeInTheDocument();
  });

  it("selecting a session renders its real events through the SAME ThreadView/projection the live view uses", async () => {
    const user = userEvent.setup();
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: {
        s1: [{ t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" }],
      },
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("interview", { exact: false }));

    expect(await screen.findByTestId("thread-view")).toHaveTextContent(
      "the stored transcript line",
    );
  });

  it("shows a 'Generate summary' button only for a failed/refused session, and calls session.generateDigest", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("interview", { exact: false }));
    expect(screen.queryByRole("button", { name: "Generate summary" })).not.toBeInTheDocument();

    await user.click(screen.getByText("meeting", { exact: false }));
    const generateButton = await screen.findByRole("button", { name: "Generate summary" });
    await user.click(generateButton);

    await waitFor(() => expect(state.generateDigestCalls).toEqual(["s2"]));
  });
});
