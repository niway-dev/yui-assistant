import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { MeetingThread, SessionSummary } from "@shared/types";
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

/** Selects "Not in a thread" in the left pane, then opens the newest call made with `profile`. */
async function openCall(user: ReturnType<typeof userEvent.setup>, profile: string): Promise<void> {
  const nav = await screen.findByRole("navigation", { name: "History" });
  await user.click(within(nav).getByRole("button", { name: /^Not in a thread/ }));
  const detail = screen.getByRole("region", { name: "Calls" });
  const escaped = profile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [newest] = await within(detail).findAllByRole("button", {
    name: new RegExp(`${escaped} · (\\d+ min|in progress)`),
  });
  await user.click(newest!);
}

function thread(overrides: Partial<MeetingThread> & { id: string; name: string }): MeetingThread {
  return {
    defaultProfileSlug: null,
    preparation: "",
    commitments: [],
    decisions: [],
    proposals: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe("HistoryPage (docs/execution-plan.md Phase 9 — same projection as the live view)", () => {
  it("shows an empty state with no stored sessions", async () => {
    installFakeApi({ sessionHistory: [] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/no sessions yet/i)).toBeInTheDocument();
  });

  it("puts every call stored before threads under Not in a thread, never grouped by profile, and badges each digest", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    const nav = await screen.findByRole("navigation", { name: "History" });
    await waitFor(() =>
      expect(within(nav).getByRole("button", { name: /^Not in a thread\s*2/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(within(nav).queryByRole("button", { name: /^interview/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Not in a thread" })).toBeInTheDocument();
    expect(screen.getByText("Summary failed")).toBeInTheDocument();
    expect(screen.getByText("Summarized")).toBeInTheDocument();
  });

  it("lists quick calls with the other calls in no thread, titled as quick calls", async () => {
    installFakeApi({
      sessionHistory: [
        COMPLETE_SESSION,
        { ...FAILED_SESSION, profileSlug: "quick-call" },
        { ...PENDING_SESSION, profileSlug: "quick-call" },
      ],
    });
    renderWithProviders(<HistoryPage />);

    const detail = await screen.findByRole("region", { name: "Calls" });
    expect(await within(detail).findAllByRole("button", { name: /^Quick call · / })).toHaveLength(
      2,
    );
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
    // Newest first; a call still running says so instead of a length.
    expect(calls[0]).toHaveTextContent("in progress");
    expect(calls[1]).toHaveTextContent("2 min");
  });

  it("opens a call in place, and goes back to where it is listed", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /min/ }));
    expect(await screen.findByTestId("thread-view")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();

    const detail = screen.getByRole("region", { name: "Calls" });
    await user.click(within(detail).getByRole("button", { name: "Not in a thread" }));
    expect(screen.queryByTestId("thread-view")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Not in a thread" })).toBeInTheDocument();
  });

  it("opens the call Home named, straight away", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    expect(await screen.findByTestId("thread-view")).toBeInTheDocument();
  });

  it("searches calls and threads, and opens a result", async () => {
    const user = userEvent.setup();
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION, { ...FAILED_SESSION, threadId: "t-acme" }],
      meetingThreads: [thread({ id: "t-acme", name: "Acme renewal" })],
    });
    renderWithProviders(<HistoryPage />);

    const search = await screen.findByRole("searchbox", { name: "Search calls and threads" });
    await user.type(search, "acme");
    const nav = screen.getByRole("navigation", { name: "History" });
    // The thread itself, and the call that is in it.
    expect(within(nav).getByRole("heading", { name: "Results · 2" })).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "interv");
    expect(within(nav).getByRole("heading", { name: "Results · 1" })).toBeInTheDocument();
    await user.click(within(nav).getByRole("button", { name: /interview/ }));
    expect(await screen.findByTestId("thread-view")).toBeInTheDocument();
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

    await openCall(user, "interview");

    expect(await screen.findByTestId("thread-view")).toHaveTextContent(
      "the stored transcript line",
    );
  });

  it("shows a 'Generate summary' button only for a failed/refused session, and calls session.generateDigest", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    await openCall(user, "interview");
    expect(screen.queryByRole("button", { name: "Generate summary" })).not.toBeInTheDocument();

    await openCall(user, "meeting");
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

    await openCall(user, "standup");
    expect(
      await screen.findByText(/No Gemini API key is configured yet/, { exact: false }),
    ).toBeInTheDocument();

    await openCall(user, "meeting");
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

    await openCall(user, "standup");
    await user.click(await screen.findByRole("button", { name: "Retry summary" }));

    await waitFor(() => expect(state.generateDigestCalls).toEqual(["s3"]));
    expect(screen.queryByRole("button", { name: "Generate summary" })).not.toBeInTheDocument();
  });

  it("offers nothing to retry for a digest genuinely in flight (pending, no error)", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [PENDING_SESSION] });
    renderWithProviders(<HistoryPage />);

    await openCall(user, "1:1");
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

    await openCall(user, "interview");
    expect(screen.queryByText(/last attempt failed/i)).not.toBeInTheDocument();
  });
});

describe("HistoryPage — meeting threads (ADR-0048, ADR-0050)", () => {
  const ACME = thread({
    id: "t-acme",
    name: "Acme renewal",
    defaultProfileSlug: "interview",
    commitments: [
      {
        id: "c1",
        text: "Send the proposal",
        sourceSessionId: "s1",
        createdAt: 1,
        status: "open",
      },
    ],
    decisions: [
      { id: "d1", text: "Pilot extended", sourceSessionId: null, createdAt: 1, origin: "manual" },
    ],
    proposals: [
      { id: "p1", text: "A two-year term is on the table", sourceSessionId: null, createdAt: 1 },
    ],
  });

  it("lists threads with their open commitments, beside Not in a thread, and opens the most recent", async () => {
    installFakeApi({
      sessionHistory: [{ ...COMPLETE_SESSION, threadId: "t-acme" }, FAILED_SESSION],
      meetingThreads: [ACME],
    });
    renderWithProviders(<HistoryPage />);

    const nav = await screen.findByRole("navigation", { name: "History" });
    await waitFor(() =>
      expect(
        within(nav).getByRole("button", { name: /^Acme renewal\s*1 open\s*1 call/ }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    expect(within(nav).getByRole("button", { name: /^Not in a thread\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Acme renewal/ })).toBeInTheDocument();
    expect(screen.getByText("1 call · default help interview · 1 open")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Open commitments" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Decisions · reviewed" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Proposals · pending review" })).toBeInTheDocument();
    // A proposal is never shown as a decision.
    const decisions = screen.getByRole("region", { name: "Decisions · reviewed" });
    expect(within(decisions).queryByText(/two-year term/)).not.toBeInTheDocument();
  });

  it("Continue thread hands the thread to Home", async () => {
    const user = userEvent.setup();
    const continued: string[] = [];
    installFakeApi({ sessionHistory: [], meetingThreads: [ACME] });
    renderWithProviders(<HistoryPage onContinueThread={(id) => continued.push(id)} />);

    await user.click(await screen.findByRole("button", { name: "Continue thread" }));
    expect(continued).toEqual(["t-acme"]);
  });

  it("adds a call in no thread to a thread, keeping its record, without touching thread memory", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [COMPLETE_SESSION], meetingThreads: [ACME] });
    renderWithProviders(<HistoryPage />);

    await openCall(user, "interview");
    await user.click(await screen.findByRole("button", { name: "Add to thread…" }));
    const dialog = screen.getByRole("dialog", { name: "Add to thread" });
    await user.click(within(dialog).getByRole("radio", { name: /Acme renewal/ }));
    await user.click(within(dialog).getByRole("button", { name: "Add to Acme renewal" }));

    await waitFor(() =>
      expect(state.sessionHistory[0]).toEqual({ ...COMPLETE_SESSION, threadId: "t-acme" }),
    );
    expect(
      await screen.findByText("Call added. Thread memory has not changed."),
    ).toBeInTheDocument();
    expect(state.meetingThreads[0]).toEqual(ACME);
  });

  it("creates a new thread from Add to thread, remembering the call's help as its default", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage />);

    await openCall(user, "interview");
    await user.click(await screen.findByRole("button", { name: "Add to thread…" }));
    const dialog = screen.getByRole("dialog", { name: "Add to thread" });
    await user.type(within(dialog).getByRole("textbox", { name: "New thread name" }), "Beacon");
    await user.click(within(dialog).getByRole("button", { name: "Add to thread" }));

    await waitFor(() => expect(state.meetingThreads).toHaveLength(1));
    expect(state.meetingThreads[0]).toMatchObject({
      name: "Beacon",
      defaultProfileSlug: "interview",
    });
    expect(state.sessionHistory[0]?.threadId).toBe(state.meetingThreads[0]?.id);
  });

  it("keeps a call in its thread while that thread's memory cites it, and says why", async () => {
    const user = userEvent.setup();
    installFakeApi({
      sessionHistory: [{ ...COMPLETE_SESSION, threadId: "t-acme" }],
      meetingThreads: [ACME],
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /min/ }));
    await user.click(await screen.findByRole("button", { name: "Move…" }));
    const dialog = screen.getByRole("dialog", { name: "Move to another thread" });
    await user.click(within(dialog).getByRole("radio", { name: "Not in a thread" }));
    await user.click(within(dialog).getByRole("button", { name: "Remove from thread" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/source/);
  });

  it("Resolve closes a commitment as a manual edit, and Undo reopens it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [], meetingThreads: [ACME] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: "Resolve" }));
    expect(await screen.findByText(/Resolved “Send the proposal”/)).toBeInTheDocument();
    expect(screen.getByText("Nothing open.")).toBeInTheDocument();
    expect(state.meetingThreads[0]?.commitments[0]).toMatchObject({ status: "resolved" });

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(state.meetingThreads[0]?.commitments[0]?.status).toBe("open"));
    expect(await screen.findByText("Send the proposal")).toBeInTheDocument();
  });

  it("accepting a proposal makes it a decision; dismissing removes only the proposal", async () => {
    const user = userEvent.setup();
    const second = { id: "p2", text: "Pilot until March", sourceSessionId: null, createdAt: 1 };
    const state = installFakeApi({
      sessionHistory: [],
      meetingThreads: [{ ...ACME, proposals: [...ACME.proposals, second] }],
    });
    renderWithProviders(<HistoryPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Accept “A two-year term is on the table” as a decision",
      }),
    );
    const decisions = screen.getByRole("region", { name: "Decisions · reviewed" });
    expect(
      await within(decisions).findByText("A two-year term is on the table"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss “Pilot until March”" }));
    await waitFor(() => expect(state.meetingThreads[0]?.proposals).toEqual([]));
    expect(state.meetingThreads[0]?.decisions.map((item) => item.text)).toEqual([
      "Pilot extended",
      "A two-year term is on the table",
    ]);
  });

  it("adds a commitment by hand, linked to the call it came from", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      sessionHistory: [{ ...COMPLETE_SESSION, threadId: "t-acme" }],
      meetingThreads: [{ ...ACME, commitments: [] }],
    });
    renderWithProviders(<HistoryPage />);

    const commitments = await screen.findByRole("region", { name: "Open commitments" });
    await user.type(
      within(commitments).getByRole("textbox", { name: "Add a commitment" }),
      "Find the security owner",
    );
    await user.selectOptions(
      within(commitments).getByRole("combobox", { name: "From call" }),
      "s1",
    );
    await user.click(within(commitments).getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(state.meetingThreads[0]?.commitments).toEqual([
        expect.objectContaining({
          text: "Find the security owner",
          sourceSessionId: "s1",
          status: "open",
        }),
      ]),
    );
    // The source link opens that call.
    await user.click(await within(commitments).findByRole("button", { name: /min|·/ }));
    expect(await screen.findByTestId("thread-view")).toBeInTheDocument();
  });

  it("saves the preparation draft after typing stops, and says Saved only then", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [], meetingThreads: [ACME] });
    renderWithProviders(<HistoryPage />);

    await user.type(
      await screen.findByRole("textbox", { name: "Preparation for next call" }),
      "Budget",
    );
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    await waitFor(() => expect(state.meetingThreads[0]?.preparation).toBe("Budget"), {
      timeout: 2000,
    });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("still saves the preparation typed just before leaving the thread", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      meetingThreads: [ACME],
    });
    renderWithProviders(<HistoryPage />);

    await user.type(
      await screen.findByRole("textbox", { name: "Preparation for next call" }),
      "Budget",
    );
    const nav = screen.getByRole("navigation", { name: "History" });
    await user.click(within(nav).getByRole("button", { name: /^Not in a thread/ }));
    await waitFor(() => expect(state.meetingThreads[0]?.preparation).toBe("Budget"));
  });

  it("creates a thread with only a name, and renames it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage />);

    const nav = await screen.findByRole("navigation", { name: "History" });
    await user.click(within(nav).getByRole("button", { name: "New thread" }));
    await user.type(within(nav).getByRole("textbox", { name: "New thread name" }), "Weekly{Enter}");
    expect(await screen.findByRole("heading", { name: /Weekly/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename thread" }));
    const input = screen.getByRole("textbox", { name: "Thread name" });
    await user.clear(input);
    await user.type(input, "Weekly with Tom{Enter}");
    await waitFor(() => expect(state.meetingThreads[0]?.name).toBe("Weekly with Tom"));
  });
});
