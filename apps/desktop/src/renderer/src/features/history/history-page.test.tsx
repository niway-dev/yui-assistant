import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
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

// The exact shape proven from real session.json files on disk: a digest
// left `pending` with a recorded `lastError` — a previous attempt already
// failed (D24's own attempt-cap retry, `digest.ts`'s `recordAttemptFailure`)
// and nothing is currently summarizing it.
const PENDING_WITH_ERROR_SESSION: SessionSummary = {
  sessionId: "s3",
  profileSlug: "standup",
  startedAt: 1_700_000_400_000,
  endedAt: 1_700_000_500_000,
  digest: {
    status: "pending",
    attempts: 1,
    lastError: "No Gemini API key is configured yet — add one in Settings before asking.",
  },
};

// A digest genuinely queued right now — `pending`, no `lastError` on file.
const PENDING_SESSION: SessionSummary = {
  sessionId: "s4",
  profileSlug: "1:1",
  startedAt: 1_700_000_600_000,
  endedAt: 1_700_000_700_000,
  digest: { status: "pending", attempts: 1 },
};

describe("HistoryPage (docs/execution-plan.md Phase 9 — same projection as the live view)", () => {
  it("shows an empty state with no stored sessions", async () => {
    installFakeApi({ sessionHistory: [] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/no sessions yet/i)).toBeInTheDocument();
  });

  it("groups calls by profile, opens the most recent, and badges each call's digest", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    const threads = await screen.findByRole("navigation", { name: "History" });
    expect(within(threads).getByRole("heading", { name: "By profile" })).toBeInTheDocument();
    expect(within(threads).getByRole("button", { name: /^interview/ })).toBeInTheDocument();
    // The failed call's group says it has one to retry, before it is opened.
    await waitFor(() =>
      expect(within(threads).getByRole("button", { name: /^meeting.*1 to retry/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(screen.getByRole("heading", { name: "meeting" })).toBeInTheDocument();
    // The card's badge, and the open card's summary section titled the same.
    expect(screen.getByRole("button", { expanded: true })).toHaveTextContent("Summary failed");
    expect(screen.getByRole("heading", { name: "Summary failed" })).toBeInTheDocument();

    await user.click(within(threads).getByRole("button", { name: /^interview/ }));
    expect(screen.getByRole("heading", { name: "interview" })).toBeInTheDocument();
    expect(screen.getByText("Summarized")).toBeInTheDocument();
  });

  it("puts quick calls under 'Quick calls', apart from every profile", async () => {
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION, { ...FAILED_SESSION, profileSlug: "quick-call" }],
    });
    renderWithProviders(<HistoryPage />);

    const threads = await screen.findByRole("navigation", { name: "History" });
    expect(within(threads).getByRole("heading", { name: "Quick calls" })).toBeInTheDocument();
    expect(within(threads).getAllByRole("button", { name: /^Quick call/ })).toHaveLength(1);
    expect(within(threads).queryByRole("button", { name: /^quick-call/ })).not.toBeInTheDocument();
  });

  it("lists a profile's calls newest first, named by when they happened", async () => {
    installFakeApi({
      sessionHistory: [
        { ...COMPLETE_SESSION, sessionId: "a" },
        { ...COMPLETE_SESSION, sessionId: "b", startedAt: 1_700_100_000_000, endedAt: null },
      ],
    });
    renderWithProviders(<HistoryPage />);

    const calls = await screen.findAllByRole("button", { name: /min|in progress/ });
    expect(calls).toHaveLength(2);
    // No "Call N": a profile's calls are not one numbered story (ADR-0048).
    expect(screen.queryByText(/^Call \d/)).not.toBeInTheDocument();
    // The newest opens by itself; a call still running says so instead of a length.
    expect(calls[0]).toHaveAttribute("aria-expanded", "true");
    expect(calls[0]).toHaveTextContent("in progress");
  });

  it("offers no thread actions, and keeps a deleted profile's calls", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/This profile was deleted/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /thread/i })).not.toBeInTheDocument();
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

  it("shows a call's own summary apart from its transcript", async () => {
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: {
        s1: [{ t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" }],
      },
      sessionDigestBySessionId: { s1: "Alice will send the deck by Friday." },
    });
    renderWithProviders(<HistoryPage />);

    const summary = await screen.findByRole("region", { name: "Summary" });
    expect(
      await within(summary).findByText("Alice will send the deck by Friday."),
    ).toBeInTheDocument();
    expect(summary).not.toHaveTextContent("the stored transcript line");

    const transcript = screen.getByRole("region", { name: "Transcript" });
    expect(await within(transcript).findByText("the stored transcript line")).toBeInTheDocument();
    expect(transcript).not.toHaveTextContent("Alice will send the deck");
  });

  it("says why a summarized call has no summary text instead of showing an empty box", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage />);

    const summary = await screen.findByRole("region", { name: "Summary" });
    expect(
      await within(summary).findByText(/summarized before summaries were kept with each call/),
    ).toBeInTheDocument();
  });

  it("puts the retry inside the summary section of a failed call", async () => {
    installFakeApi({ sessionHistory: [FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    const summary = await screen.findByRole("region", { name: "Summary failed" });
    expect(within(summary).getByRole("button", { name: "Generate summary" })).toBeInTheDocument();
    expect(within(summary).getByText("Last attempt failed: boom")).toBeInTheDocument();
    expect(within(summary).getByText(/transcript is saved/)).toBeInTheDocument();
  });

  it("copies the open call's whole thread as plain text", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: {
        s1: [
          { t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" },
          { t: 2, kind: "ask", askId: "a1", question: "What now?", answer: "Say yes." },
        ],
      },
    });
    renderWithProviders(<HistoryPage />);

    await screen.findByText("the stored transcript line");
    await user.click(screen.getByRole("button", { name: "Copy transcript" }));

    expect(writeText).toHaveBeenCalledTimes(1);
    const text = writeText.mock.calls[0]![0];
    expect(text).toContain("Them: the stored transcript line");
    expect(text).toContain("Me: What now?\nAssistant: Say yes.");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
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

  // The bug: a `pending` digest with a recorded `lastError` (proven from
  // real session.json files on disk — 2 of 15 stored sessions sat exactly
  // here) badged identically to a digest genuinely in flight, claiming work
  // was in progress when nothing was running.
  it("badges a pending digest with a recorded error differently from one genuinely in progress", async () => {
    // One thread, so both calls are on screen at once.
    installFakeApi({
      sessionHistory: [PENDING_SESSION, { ...PENDING_WITH_ERROR_SESSION, profileSlug: "1:1" }],
    });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText("Summarizing…")).toBeInTheDocument();
    expect(screen.getByText("Waiting to retry…")).toBeInTheDocument();
    // Never the same text for both — the whole point of the distinction.
    expect(screen.queryAllByText("Summarizing…")).toHaveLength(1);
  });

  it("surfaces the recorded lastError for a pending-with-error session, the same as for a failed one", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [FAILED_SESSION, PENDING_WITH_ERROR_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("standup", { exact: false }));
    expect(
      await screen.findByText(/No Gemini API key is configured yet/, { exact: false }),
    ).toBeInTheDocument();

    await user.click(screen.getByText("meeting", { exact: false }));
    expect(await screen.findByText(/boom/, { exact: false })).toBeInTheDocument();
  });

  // ADR-0019 left this as a non-goal: the badge told the truth about a
  // pending-with-error digest, but the only way back was gated to terminal
  // states. The retry goes through the same `generateDigest` seam; main
  // decides (by the recorded attempt count) whether that spends one of the
  // remaining D24 attempts or starts a fresh cycle.
  it("offers 'Retry summary' for a pending-with-error digest, and calls session.generateDigest for it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [PENDING_WITH_ERROR_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("standup", { exact: false }));
    await user.click(await screen.findByRole("button", { name: "Retry summary" }));

    await waitFor(() => expect(state.generateDigestCalls).toEqual(["s3"]));
    expect(screen.queryByRole("button", { name: "Generate summary" })).not.toBeInTheDocument();
  });

  it("offers nothing to retry for a digest genuinely in flight (pending, no error)", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [PENDING_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("1:1", { exact: false }));
    expect(await screen.findByTestId("thread-view")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry summary/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /generate summary/i })).not.toBeInTheDocument();
  });

  it("offers a bulk retry counting the failed and pending-with-error sessions, calls session.redigestFailed, and stays busy until every queued digest reports back", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      sessionHistory: [
        COMPLETE_SESSION,
        FAILED_SESSION,
        PENDING_WITH_ERROR_SESSION,
        PENDING_SESSION,
      ],
    });
    renderWithProviders(<HistoryPage />);

    const bulk = await screen.findByRole("button", { name: "Retry all 2 failed summaries" });
    await user.click(bulk);

    await waitFor(() => expect(state.redigestFailedCalls).toBe(1));
    const running = await screen.findByRole("button", { name: /retrying 1 of 2/i });
    expect(running).toBeDisabled();

    state.emitDigestFinished({ sessionId: "s2", outcome: { kind: "complete", summary: "ok" } });
    expect(await screen.findByRole("button", { name: /retrying 2 of 2/i })).toBeDisabled();

    state.emitDigestFinished({ sessionId: "s3", outcome: { kind: "complete", summary: "ok" } });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /retrying/i })).not.toBeInTheDocument(),
    );
  });

  it("does not stay busy when every queued digest reported back before the request's reply arrived", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      sessionHistory: [FAILED_SESSION, PENDING_WITH_ERROR_SESSION],
    });
    const original = window.api.session.redigestFailed;
    window.api.session.redigestFailed = async () => {
      // Main finished both before the IPC reply reached the renderer.
      for (const sessionId of ["s2", "s3"]) {
        state.emitDigestFinished({ sessionId, outcome: { kind: "complete", summary: "ok" } });
      }
      return original();
    };
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: "Retry all 2 failed summaries" }));

    await waitFor(() => expect(state.redigestFailedCalls).toBe(1));
    expect(screen.queryByRole("button", { name: /retrying/i })).not.toBeInTheDocument();
  });

  it("shows no bulk retry when no digest awaits one", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION, PENDING_SESSION] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText("Summarizing…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /failed summar/i })).not.toBeInTheDocument();
  });

  it("shows no lastError text for a session whose digest never recorded one", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("interview", { exact: false }));
    expect(screen.queryByText(/last attempt failed/i)).not.toBeInTheDocument();
  });
});
