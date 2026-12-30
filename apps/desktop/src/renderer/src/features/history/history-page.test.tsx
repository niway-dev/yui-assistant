import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import type { MeetingDto, SessionSummary } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { HistoryPage } from "./history-page";

const COMPLETE_SESSION: SessionSummary = {
  sessionId: "s1",
  profileSlug: "interview",
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_600_000,
  digest: { status: "complete", attempts: 1, completedAt: 1_700_000_150_000 },
};

const FAILED_SESSION: SessionSummary = {
  sessionId: "s2",
  profileSlug: "meeting",
  startedAt: 1_700_000_200_000,
  endedAt: 1_700_000_800_000,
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
  endedAt: 1_700_001_000_000,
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
  endedAt: 1_700_001_200_000,
  digest: { status: "pending", attempts: 1 },
};

const MIN = 60_000;

/** The call page's full record (ThreadView, screenshots) starts closed under the replay. */
async function openFullRecord(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  const transcript = await screen.findByRole("region", { name: "Transcript" });
  await user.click(within(transcript).getByRole("button", { name: "Show" }));
  return transcript;
}
const WEEKLY: MeetingDto = { slug: "weekly", name: "Weekly sync", createdAt: 1 };

/** A finished call of `minutes`, started `at` ms after a fixed day. */
function call(
  sessionId: string,
  at: number,
  minutes: number,
  extra: Partial<SessionSummary> = {},
): SessionSummary {
  const startedAt = 1_700_000_000_000 + at;
  return {
    sessionId,
    profileSlug: "interview",
    startedAt,
    endedAt: startedAt + minutes * MIN,
    digest: { status: "complete", attempts: 1 },
    ...extra,
  };
}

describe("HistoryPage (by thread, ADR-0050)", () => {
  it("shows an empty state with no stored sessions", async () => {
    installFakeApi({ sessionHistory: [] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/no sessions yet/i)).toBeInTheDocument();
    expect(screen.getByText("No threads yet. Create one and add calls to it.")).toBeInTheDocument();
  });

  it("lists the threads and 'Not in a thread' with their counts, and opens 'Not in a thread' when it has calls", async () => {
    installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [
        COMPLETE_SESSION,
        FAILED_SESSION,
        // Points at a thread that no longer exists: the call is not lost.
        { ...PENDING_SESSION, meetingSlug: "gone" },
        { ...call("w1", 0, 20), meetingSlug: "weekly" },
      ],
    });
    renderWithProviders(<HistoryPage />);

    const nav = await screen.findByRole("navigation", { name: "History" });
    expect(within(nav).getByRole("heading", { name: "Threads" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /^Weekly sync.*1 call$/ })).toBeInTheDocument();
    const unassigned = within(nav).getByRole("button", { name: /^Not in a thread.*3 calls/ });
    await waitFor(() => expect(unassigned).toHaveAttribute("aria-pressed", "true"));
    expect(
      within(nav).getByText("Calls kept as they are. Assign later if you want."),
    ).toBeInTheDocument();
    expect(within(nav).queryByText("By profile")).not.toBeInTheDocument();
  });

  it("opens the named call's page directly, in its thread, with the thread's name as the back link", async () => {
    installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [{ ...COMPLETE_SESSION, meetingSlug: "weekly" }],
    });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    expect(await screen.findByRole("button", { name: "← Weekly sync" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Thread name" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Weekly sync/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("opens the first thread when nothing is unassigned", async () => {
    installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [{ ...COMPLETE_SESSION, meetingSlug: "weekly" }],
    });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByRole("textbox", { name: "Thread name" })).toHaveValue("Weekly sync");
  });

  it("lists unassigned calls newest first with date, length, profile and digest badge, none expanded", async () => {
    installFakeApi({
      sessionHistory: [
        call("old", 0, 10),
        call("new", 100 * MIN, 5, { profileSlug: "standup", endedAt: null }),
      ],
    });
    renderWithProviders(<HistoryPage />);

    const heads = await screen.findAllByRole("button", { name: /min · |in progress · / });
    expect(heads).toHaveLength(2);
    expect(heads[0]).not.toHaveAttribute("aria-expanded");
    // No "Call N": a thread's calls are not a numbered story.
    expect(screen.queryByText(/^Call \d/)).not.toBeInTheDocument();
    expect(heads[0]).toHaveTextContent("in progress · standup");
    expect(heads[1]).toHaveTextContent("10 min · interview");
    expect(heads[1]).toHaveTextContent("Summarized");
    expect(screen.getAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(2);
  });

  it("marks a solo call with a chip in its row and no other call (ADR-0088)", async () => {
    installFakeApi({
      sessionHistory: [
        call("solo", 100 * MIN, 10, { settings: { kind: "solo" } }),
        call("plain", 0, 10),
      ],
    });
    renderWithProviders(<HistoryPage />);

    const chips = await screen.findAllByTestId("history-solo-chip");
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent(messages.en.history.soloChip);
    const soloRow = chips[0]!.closest("li")!;
    expect(within(soloRow).getByRole("checkbox", { name: /^Select call/ })).toBeInTheDocument();
  });

  // F5: a hidden call without a visible count is a call that vanished.
  it("hides calls under 2 minutes by default, says how many, and shows them when toggled off (F5)", async () => {
    const user = userEvent.setup();
    installFakeApi({
      sessionHistory: [call("long", 0, 10), call("short", 20 * MIN, 1)],
    });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText("1 hidden")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(1);

    await user.click(screen.getByRole("checkbox", { name: "Hide calls under 2 minutes" }));

    expect(screen.queryByText("1 hidden")).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(2);
  });

  it("never hides a call that is still open, however short (F5)", async () => {
    installFakeApi({ sessionHistory: [call("live", 0, 0, { endedAt: null })] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/in progress/)).toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();
  });

  // F2: a call assigned twice, or lost, is worse than not moving it.
  it("assigns exactly the checked calls to the chosen thread, then they move there (F2)", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [call("a", 0, 10), call("b", 20 * MIN, 10), call("c", 40 * MIN, 10)],
    });
    renderWithProviders(<HistoryPage />);

    const boxes = await screen.findAllByRole("checkbox", { name: /^Select call/ });
    // Newest first: c, b, a. Check c and a.
    await user.click(boxes[0]!);
    await user.click(boxes[2]!);
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add to thread…" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Weekly sync" }),
    );

    await waitFor(() =>
      expect(state.assignMeetingCalls).toEqual([{ sessionIds: ["c", "a"], meetingSlug: "weekly" }]),
    );
    await waitFor(() =>
      expect(screen.getAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(1),
    );
    expect(
      screen.getByRole("button", { name: /^Not in a thread.*\b1 call\b/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Weekly sync.*2 calls$/ }));
    expect(screen.getAllByRole("button", { name: "Remove from thread" })).toHaveLength(2);
  });

  it("can start a new thread from the picker and assigns the checked calls to it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [call("a", 0, 10)] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("checkbox", { name: /^Select call/ }));
    await user.click(screen.getByRole("button", { name: "Add to thread…" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "New thread…" }));
    await user.type(within(dialog).getByRole("textbox", { name: "Thread name" }), "Kickoff");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => expect(state.createMeetingCalls).toEqual(["Kickoff"]));
    await waitFor(() =>
      expect(state.assignMeetingCalls).toEqual([{ sessionIds: ["a"], meetingSlug: "kickoff" }]),
    );
  });

  it("'Remove from thread' sends null for that call only (F2)", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [
        { ...call("a", 0, 10), meetingSlug: "weekly" },
        { ...call("b", 20 * MIN, 10), meetingSlug: "weekly" },
      ],
    });
    renderWithProviders(<HistoryPage />);

    const buttons = await screen.findAllByRole("button", { name: "Remove from thread" });
    await user.click(buttons[0]!);

    await waitFor(() =>
      expect(state.assignMeetingCalls).toEqual([{ sessionIds: ["a"], meetingSlug: null }]),
    );
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Remove from thread" })).toHaveLength(1),
    );
  });

  it("creates a thread from 'New thread' and selects it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [call("a", 0, 10)] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: "New thread" }));
    await user.type(screen.getByRole("textbox", { name: "Thread name" }), "Launch");
    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(state.createMeetingCalls).toEqual(["Launch"]));
    expect(await screen.findByRole("textbox", { name: "Thread name" })).toHaveValue("Launch");
    expect(
      screen.getByText("No calls in this thread yet. Add calls from Not in a thread."),
    ).toBeInTheDocument();
  });

  it("refreshes when main says the history or the threads changed", async () => {
    const state = installFakeApi({ meetings: [WEEKLY], sessionHistory: [call("a", 0, 10)] });
    renderWithProviders(<HistoryPage />);
    await screen.findByRole("button", { name: /^Not in a thread.*\b1 call\b/ });

    state.sessionHistory = [call("a", 0, 10), call("b", 20 * MIN, 10)];
    state.emitHistoryChanged();
    expect(
      await screen.findByRole("button", { name: /^Not in a thread.*\b2 calls\b/ }),
    ).toBeInTheDocument();

    state.meetings = [WEEKLY, { slug: "extra", name: "Extra", createdAt: 2 }];
    state.emitMeetingsChanged();
    expect(await screen.findByRole("button", { name: /^Extra/ })).toBeInTheDocument();
  });

  describe("deleting calls", () => {
    async function checkTwo(user: ReturnType<typeof userEvent.setup>) {
      const boxes = await screen.findAllByRole("checkbox", { name: /^Select call/ });
      await user.click(boxes[0]!);
      await user.click(boxes[1]!);
      await user.click(screen.getByRole("button", { name: "Delete…" }));
    }

    it("asks first, and Cancel deletes nothing", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ sessionHistory: [call("a", 0, 10), call("b", 20 * MIN, 10)] });
      renderWithProviders(<HistoryPage />);

      await checkTwo(user);
      const dialog = screen.getByRole("alertdialog");
      expect(within(dialog).getByText("Delete 2 calls?")).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          "Their transcript, summary and screenshots are removed from this Mac. This cannot be undone.",
        ),
      ).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(state.deleteSessionCalls).toEqual([]);
      expect(screen.getAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(2);
    });

    it("Delete sends exactly the checked ids, and the calls leave the list", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({
        sessionHistory: [call("a", 0, 10), call("b", 20 * MIN, 10), call("c", 40 * MIN, 10)],
      });
      renderWithProviders(<HistoryPage />);

      await checkTwo(user);
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
      );

      await waitFor(() => expect(state.deleteSessionCalls).toEqual([["c", "b"]]));
      await waitFor(() =>
        expect(screen.getAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(1),
      );
    });

    it("shows the error when the API refuses (for example the active session)", async () => {
      const user = userEvent.setup();
      installFakeApi({ sessionHistory: [call("a", 0, 10), call("b", 20 * MIN, 10)] });
      window.api.session.delete = async () => {
        throw new Error("The active session cannot be deleted");
      };
      renderWithProviders(<HistoryPage />);

      await checkTwo(user);
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
      );

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The active session cannot be deleted",
      );
    });
  });

  describe("a thread", () => {
    const inThread = (id: string, at: number, extra: Partial<SessionSummary> = {}) =>
      call(id, at, 10, { meetingSlug: "weekly", ...extra });

    it("lists its calls oldest first, each with its summary shown on the card", async () => {
      installFakeApi({
        meetings: [WEEKLY],
        sessionHistory: [inThread("late", 200 * MIN), inThread("early", 0)],
        sessionDigestBySessionId: { early: "Early summary text.", late: "Late summary text." },
        sessionEventsBySessionId: {
          early: [{ t: 1, kind: "speech", speaker: "them", text: "early transcript line" }],
        },
      });
      renderWithProviders(<HistoryPage />);

      const early = await screen.findByText("Early summary text.");
      const late = await screen.findByText("Late summary text.");
      expect(early.compareDocumentPosition(late) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByText("2 calls", { selector: "p" })).toBeInTheDocument();
      // Summary is inline; the transcript lives on the call's own page.
      expect(screen.getAllByRole("region", { name: "Summary" })).toHaveLength(2);
      expect(screen.queryByRole("region", { name: "Transcript" })).not.toBeInTheDocument();
      expect(screen.queryByText("early transcript line")).not.toBeInTheDocument();
    });

    it("opens a call's page from its card, with Copy transcript working", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      installFakeApi({
        meetings: [WEEKLY],
        sessionHistory: [inThread("a", 0)],
        sessionEventsBySessionId: {
          a: [{ t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" }],
        },
      });
      renderWithProviders(<HistoryPage />);

      await user.click(await screen.findByRole("button", { name: /min · interview/ }));
      await screen.findByText("the stored transcript line");
      await user.click(screen.getByRole("button", { name: "Copy transcript" }));
      expect(writeText.mock.calls[0]![0]).toContain("Them: the stored transcript line");
    });

    it("renames in place on blur", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ meetings: [WEEKLY], sessionHistory: [inThread("a", 0)] });
      renderWithProviders(<HistoryPage />);

      const name = await screen.findByRole("textbox", { name: "Thread name" });
      await user.clear(name);
      await user.type(name, "Team sync");
      await user.tab();

      await waitFor(() =>
        expect(state.renameMeetingCalls).toEqual([{ slug: "weekly", name: "Team sync" }]),
      );
      expect(await screen.findByRole("button", { name: /^Team sync/ })).toBeInTheDocument();
    });

    it("deletes the thread only after confirming, and its calls land in 'Not in a thread'", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ meetings: [WEEKLY], sessionHistory: [inThread("a", 0)] });
      renderWithProviders(<HistoryPage />);

      await user.click(await screen.findByRole("button", { name: "Delete thread…" }));
      const dialog = screen.getByRole("alertdialog");
      expect(within(dialog).getByText("Delete this thread?")).toBeInTheDocument();
      expect(within(dialog).getByText("The calls stay, in Not in a thread.")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(state.deleteMeetingCalls).toEqual([]);

      await user.click(screen.getByRole("button", { name: "Delete thread…" }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete thread" }),
      );

      await waitFor(() => expect(state.deleteMeetingCalls).toEqual(["weekly"]));
      expect(
        await screen.findByRole("button", { name: /^Not in a thread.*\b1 call\b/ }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(state.deleteSessionCalls).toEqual([]);
    });
  });

  // F8: a thread is a grouping. Nothing in History may say Yui remembers it.
  it("claims no memory anywhere except the footer's negative sentence (F8)", async () => {
    const user = userEvent.setup();
    installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [{ ...COMPLETE_SESSION, meetingSlug: "weekly" }, FAILED_SESSION],
    });
    const { container } = renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /^Weekly sync/ }));
    const footer = await screen.findByText(
      "Threads group calls. Yui does not use them as memory yet.",
    );
    const withoutFooter = (container.textContent ?? "").replace(footer.textContent ?? "", "");
    expect(withoutFooter).not.toMatch(/remember|memory|memories/i);

    await user.click(screen.getByRole("button", { name: /^Not in a thread/ }));
    expect(container.textContent ?? "").not.toMatch(/remember|memory|memories/i);
  });

  it("selecting a call renders its real events through the SAME ThreadView/projection the live view uses", async () => {
    const user = userEvent.setup();
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: {
        s1: [{ t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" }],
      },
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("interview", { exact: false }));
    await openFullRecord(user);

    expect(await screen.findByTestId("thread-view")).toHaveTextContent(
      "the stored transcript line",
    );
  });

  it("never shows a live caption in a stored call, even with live captions on", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      settings: { liveCaptions: true },
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: {
        s1: [{ t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" }],
      },
    });
    renderWithProviders(<HistoryPage />, { ...DEFAULT_SETTINGS, liveCaptions: true });
    await user.click(await screen.findByText("interview", { exact: false }));
    await openFullRecord(user);
    await screen.findByTestId("thread-view");

    act(() =>
      state.emitLiveCaption({
        sessionId: "s1",
        channel: "system",
        caption: { sequence: 9, startedAt: 9_000, text: "a sentence still open" },
      }),
    );

    expect(screen.queryByTestId("live-caption")).not.toBeInTheDocument();
    expect(screen.queryByText("a sentence still open")).not.toBeInTheDocument();
  });

  it("shows a call's own summary apart from its transcript", async () => {
    const user = userEvent.setup();
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: {
        s1: [{ t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" }],
      },
      sessionDigestBySessionId: { s1: "Alice will send the deck by Friday." },
    });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    // The recap comes first; the summary waits behind "Show summary" (ADR-0082).
    await user.click(await screen.findByRole("button", { name: "Show summary" }));
    const summary = await screen.findByRole("region", { name: "Summary" });
    expect(
      await within(summary).findByText("Alice will send the deck by Friday."),
    ).toBeInTheDocument();
    expect(summary).not.toHaveTextContent("the stored transcript line");

    const transcript = await openFullRecord(user);
    expect(await within(transcript).findByText("the stored transcript line")).toBeInTheDocument();
    expect(transcript).not.toHaveTextContent("Alice will send the deck");
  });

  it("shows the call's recap first, above the collapsed summary, and resumes pending recaps on open", async () => {
    const state = installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    const recap = await screen.findByRole("region", { name: "Recap" });
    const summary = await screen.findByRole("region", { name: "Summary" });
    expect(recap.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(summary).getByRole("button", { name: "Show summary" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(state.callRecapEnsureCalls).toEqual([undefined]);
  });

  it("says why a summarized call has no summary text instead of showing an empty box", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    await user.click(await screen.findByRole("button", { name: "Show summary" }));
    const summary = await screen.findByRole("region", { name: "Summary" });
    expect(
      await within(summary).findByText(/summarized before summaries were kept with each call/),
    ).toBeInTheDocument();
  });

  it("puts the retry inside the summary section of a failed call", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [FAILED_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s2" />);

    const summary = await screen.findByRole("region", { name: "Summary failed" });
    // The retry is reachable with the summary collapsed; the error is behind "Show summary".
    expect(within(summary).getByRole("button", { name: "Generate summary" })).toBeInTheDocument();
    await user.click(within(summary).getByRole("button", { name: "Show summary" }));
    expect(within(summary).getByText("Last attempt failed: boom")).toBeInTheDocument();
    expect(within(summary).getByText(/transcript is saved/)).toBeInTheDocument();
  });

  it("copies the open call's whole transcript as plain text", async () => {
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
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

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

    await user.click(screen.getByRole("button", { name: "← Not in a thread" }));
    await user.click(await screen.findByText("meeting", { exact: false }));
    await user.click(await screen.findByRole("button", { name: "Generate summary" }));

    await waitFor(() => expect(state.generateDigestCalls).toEqual(["s2"]));
  });

  // The bug: a `pending` digest with a recorded `lastError` badged identically
  // to a digest genuinely in flight, claiming work was in progress when
  // nothing was running.
  it("badges a pending digest with a recorded error differently from one genuinely in progress", async () => {
    installFakeApi({ sessionHistory: [PENDING_SESSION, PENDING_WITH_ERROR_SESSION] });
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText("Summarizing…")).toBeInTheDocument();
    expect(screen.getByText("Waiting to retry…")).toBeInTheDocument();
    expect(screen.queryAllByText("Summarizing…")).toHaveLength(1);
  });

  it("surfaces the recorded lastError for a pending-with-error session, the same as for a failed one", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [FAILED_SESSION, PENDING_WITH_ERROR_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByText("standup", { exact: false }));
    await user.click(await screen.findByRole("button", { name: "Show summary" }));
    expect(
      await screen.findByText(/No Gemini API key is configured yet/, { exact: false }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "← Not in a thread" }));
    await user.click(await screen.findByText("meeting", { exact: false }));
    await user.click(await screen.findByRole("button", { name: "Show summary" }));
    expect(await screen.findByText(/boom/, { exact: false })).toBeInTheDocument();
  });

  // ADR-0019 left this as a non-goal: the only way back was gated to terminal
  // states. The retry goes through the same `generateDigest` seam.
  it("offers 'Retry summary' for a pending-with-error digest, and calls session.generateDigest for it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [PENDING_WITH_ERROR_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s3" />);

    await user.click(await screen.findByRole("button", { name: "Retry summary" }));

    await waitFor(() => expect(state.generateDigestCalls).toEqual(["s3"]));
    expect(screen.queryByRole("button", { name: "Generate summary" })).not.toBeInTheDocument();
  });

  it("offers nothing to retry for a digest genuinely in flight (pending, no error)", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [PENDING_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s4" />);

    await openFullRecord(user);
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

describe("HistoryPage — copy a thread and summarize older calls", () => {
  const OTHER: MeetingDto = { slug: "other", name: "Other thread", createdAt: 2 };
  const inWeekly = (id: string, at: number, extra: Partial<SessionSummary> = {}) =>
    call(id, at, 20, { meetingSlug: "weekly", ...extra });

  it("F6: Copy summaries writes one markdown document of this thread's calls, oldest first, with a placeholder for a call without a summary", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    installFakeApi({
      meetings: [WEEKLY, OTHER],
      sessionHistory: [
        inWeekly("late", 2 * 3_600_000),
        inWeekly("early", 0),
        call("elsewhere", 1_000, 20, { meetingSlug: "other" }),
        call("loose", 2_000, 20),
      ],
      sessionDigestBySessionId: {
        early: "Early summary text.",
        elsewhere: "SECRET from another thread.",
        loose: "SECRET from no thread.",
      },
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /^Weekly sync/ }));
    await user.click(await screen.findByRole("button", { name: "Copy summaries" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0]![0];
    expect(text.startsWith("# Weekly sync\n\n## ")).toBe(true);
    expect(text).toContain("Early summary text.");
    expect(text).toContain("_No summary for this call._");
    expect(text.indexOf("Early summary text.")).toBeLessThan(
      text.indexOf("_No summary for this call._"),
    );
    expect(text.match(/^## /gm)).toHaveLength(2);
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("### Transcript");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("F6: Copy with transcripts adds each call's transcript under its summary", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [inWeekly("a", 0), inWeekly("b", 3_600_000)],
      sessionDigestBySessionId: { a: "Summary A.", b: "Summary B." },
      sessionEventsBySessionId: {
        a: [{ t: 1, kind: "speech", speaker: "them", text: "words from A" }],
      },
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: "Copy with transcripts" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0]![0];
    const a = text.indexOf("Summary A.");
    expect(text.indexOf("### Transcript", a)).toBeGreaterThan(a);
    expect(text.indexOf("Them: words from A")).toBeGreaterThan(a);
    expect(text.indexOf("Them: words from A")).toBeLessThan(text.indexOf("Summary B."));
    expect(text).toContain("_No transcript._");
  });

  it("offers Summarize again only on a complete call with no summary file, and queues that call", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [inWeekly("old", 0), inWeekly("kept", 3_600_000)],
      sessionDigestBySessionId: { kept: "A kept summary." },
    });
    renderWithProviders(<HistoryPage />);

    await screen.findByText("A kept summary.");
    const again = await screen.findAllByRole("button", { name: "Summarize again" });
    expect(again).toHaveLength(1);
    await user.click(again[0]!);
    await waitFor(() => expect(state.resummarizeCalls).toEqual([["old"]]));
  });

  it("Summarize missing shows how many calls need it and queues exactly those", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [
        inWeekly("old", 0),
        inWeekly("kept", 3_600_000),
        inWeekly("bad", 7_200_000, { digest: { status: "failed", attempts: 3, lastError: "x" } }),
        // Not in this thread: never counted or queued.
        call("elsewhere", 10_000, 20, {
          digest: { status: "failed", attempts: 3, lastError: "x" },
        }),
      ],
      sessionDigestBySessionId: { kept: "A kept summary." },
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /^Weekly sync/ }));
    const button = await screen.findByRole("button", { name: "Summarize missing (2)" });
    await user.click(button);

    await waitFor(() => expect(state.resummarizeCalls).toEqual([["old", "bad"]]));
    expect(await screen.findByRole("button", { name: "Summarizing 1 of 2…" })).toBeDisabled();
  });

  it("shows no Summarize missing when every call has its summary", async () => {
    installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [inWeekly("kept", 0)],
      sessionDigestBySessionId: { kept: "A kept summary." },
    });
    renderWithProviders(<HistoryPage />);

    await screen.findByText("A kept summary.");
    expect(screen.queryByRole("button", { name: /summarize missing/i })).not.toBeInTheDocument();
  });
});

describe("HistoryPage — a call on its own page", () => {
  const SPEECH = { t: 1, kind: "speech", speaker: "them", text: "the stored transcript line" };
  const ASK = {
    t: 2,
    kind: "ask",
    askId: "a1",
    question: "What now?",
    answer: "Say yes.",
  };
  const withEvents = {
    s1: [SPEECH, ASK] as never,
  };

  it("opens a call as a page with its title and a back link; the list is gone until you go back", async () => {
    const user = userEvent.setup();
    installFakeApi({ sessionHistory: [COMPLETE_SESSION, FAILED_SESSION] });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /10 min · interview/ }));

    expect(
      await screen.findByRole("heading", { level: 2, name: /.+ · \d{2}:\d{2}/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/10 min · interview · Not in a thread/)).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "← Not in a thread" }));
    expect(await screen.findAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Answers" })).not.toBeInTheDocument();
  });

  it("lists the call's asks under Answers, keeps them out of the Transcript, and still copies everything", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    installFakeApi({
      sessionHistory: [COMPLETE_SESSION],
      sessionEventsBySessionId: withEvents,
    });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    const answers = await screen.findByRole("region", { name: "Answers" });
    expect(await within(answers).findByText("What now?")).toBeInTheDocument();
    expect(within(answers).getByText("Say yes.")).toBeInTheDocument();

    const transcript = await openFullRecord(user);
    expect(await within(transcript).findByText("the stored transcript line")).toBeInTheDocument();
    expect(transcript).not.toHaveTextContent("What now?");
    expect(transcript).not.toHaveTextContent("Say yes.");

    await user.click(screen.getByRole("button", { name: "Copy transcript" }));
    const text = writeText.mock.calls[0]![0];
    expect(text).toContain("Them: the stored transcript line");
    expect(text).toContain("Me: What now?\nAssistant: Say yes.");
  });

  it("says nothing was asked when the call has no asks", async () => {
    installFakeApi({ sessionHistory: [COMPLETE_SESSION] });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    expect(await screen.findByText("Nothing was asked.")).toBeInTheDocument();
  });

  it("from a thread, goes back to that thread by name, and 'Remove from thread' unassigns just this call", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      meetings: [WEEKLY],
      sessionHistory: [
        { ...call("a", 0, 10), meetingSlug: "weekly" },
        { ...call("b", 20 * MIN, 10), meetingSlug: "weekly" },
      ],
    });
    renderWithProviders(<HistoryPage initialSessionId="a" />);

    expect(await screen.findByText(/10 min · interview · Weekly sync/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove from thread" }));

    await waitFor(() =>
      expect(state.assignMeetingCalls).toEqual([{ sessionIds: ["a"], meetingSlug: null }]),
    );
    expect(await screen.findByRole("textbox", { name: "Thread name" })).toHaveValue("Weekly sync");
  });

  it("'Add to thread…' assigns just this call", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ meetings: [WEEKLY], sessionHistory: [call("a", 0, 10)] });
    renderWithProviders(<HistoryPage initialSessionId="a" />);

    await user.click(await screen.findByRole("button", { name: "Add to thread…" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Weekly sync" }),
    );

    await waitFor(() =>
      expect(state.assignMeetingCalls).toEqual([{ sessionIds: ["a"], meetingSlug: "weekly" }]),
    );
  });

  it("deletes only after confirming, then returns to the list", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ sessionHistory: [call("a", 0, 10), call("b", 20 * MIN, 10)] });
    renderWithProviders(<HistoryPage initialSessionId="a" />);

    await user.click(await screen.findByRole("button", { name: "Delete…" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(state.deleteSessionCalls).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Delete…" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
    );

    await waitFor(() => expect(state.deleteSessionCalls).toEqual([["a"]]));
    expect(await screen.findAllByRole("checkbox", { name: /^Select call/ })).toHaveLength(1);
  });
});
