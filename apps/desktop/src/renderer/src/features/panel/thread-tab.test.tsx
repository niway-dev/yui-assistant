import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  emptySessionSpeakers,
  type CaptureChannel,
  type SessionEvent,
  type VoiceId,
} from "@shared/types";
import { hydrateSettings } from "@renderer/app/settings-store";
import { TEST_SETTINGS, ThreadTestProviders } from "@renderer/features/thread/test-thread-render";
import { installFakeApi } from "@renderer/test/fake-api";
import { ThreadTab } from "./thread-tab";

/**
 * The Thread tab is where the live thread lives on the session surface: the
 * `<ThreadView>` rows the History detail view also renders, the engine status
 * line, and the "session started" divider the panel adds above them. These
 * tests pin that it is that same rendering — not a second, parallel thread
 * renderer.
 */

/** Session start, as `CurrentSession.startedAt` carries it: a plain epoch millisecond. */
const STARTED_AT = Date.UTC(2026, 8, 6, 14, 32, 0);

/**
 * The divider's time as the component itself formats it — the machine's own
 * zone, so this expectation is identical on every machine that runs it
 * instead of pinning one CI timezone.
 */
const STARTED_TIME = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(
  new Date(STARTED_AT),
);

/** One row of every kind the thread can show, so "the same rows" is a real claim. */
const EVENTS: SessionEvent[] = [
  { t: 1_000, kind: "speech", speaker: "them", text: "so tell me about the migration" },
  { t: 5_000, kind: "speech", speaker: "me", text: "it went well, mostly" },
  { t: 25_000, kind: "ask", question: "what is D22?", answer: "the length-based cut" },
  { t: 95_000, kind: "checklist", itemId: "c1", status: "done" },
];

function renderThreadTab(events: readonly SessionEvent[], startedAt: number | null): void {
  render(
    <ThreadTestProviders>
      <ThreadTab events={events} sessionId="s1" sessionStartedAt={startedAt} />
    </ThreadTestProviders>,
  );
}

describe("ThreadTab", () => {
  it("opens with the session-started divider carrying the formatted start time", () => {
    installFakeApi();
    renderThreadTab(EVENTS, STARTED_AT);

    expect(screen.getByTestId("panel-session-started")).toHaveTextContent(
      `${STARTED_TIME} · session started`,
    );
  });

  // Spec "The panel": the engine status line "sits at the top of this tab,
  // because a person who wonders whether it is working looks here", and the
  // divider is an addition to the thread beneath it.
  it("stacks the engine status line, then the divider, then the thread's own rows", () => {
    installFakeApi();
    renderThreadTab(EVENTS, STARTED_AT);

    const status = screen.getByTestId("engine-status");
    const divider = screen.getByTestId("panel-session-started");
    const thread = screen.getByTestId("thread-view");
    expect(status.compareDocumentPosition(divider)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(divider.compareDocumentPosition(thread)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("omits the divider while no session has started", () => {
    installFakeApi();
    renderThreadTab(EVENTS, null);

    expect(screen.queryByTestId("panel-session-started")).not.toBeInTheDocument();
  });

  it("renders the rows ThreadView renders for the given events", () => {
    installFakeApi();
    renderThreadTab(EVENTS, STARTED_AT);

    const thread = screen.getByTestId("thread-view");
    expect(thread).toHaveTextContent("so tell me about the migration");
    expect(thread).toHaveTextContent("it went well, mostly");
    expect(thread).toHaveTextContent("what is D22?");
    expect(thread).toHaveTextContent("the length-based cut");
    expect(screen.getByText("Checklist item c1")).toBeInTheDocument();
  });

  it("forwards the speaker sidecar so resolved names render in the thread", () => {
    installFakeApi();
    const speakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Ana" } },
    };
    render(
      <ThreadTestProviders>
        <ThreadTab
          events={[
            {
              t: 1_000,
              kind: "speech",
              speaker: "them",
              text: "hi there",
              voiceId: "them:1",
            },
          ]}
          sessionId="s1"
          sessionStartedAt={STARTED_AT}
          speakers={speakers}
        />
      </ThreadTestProviders>,
    );

    expect(screen.getByTestId("thread-view")).toHaveTextContent("Ana");
  });

  it("shows the engine status line, selected by its test id rather than by role", async () => {
    installFakeApi({ transcriptionState: { status: "ready", queueDepth: 2 } });
    renderThreadTab(EVENTS, STARTED_AT);

    await waitFor(() =>
      expect(screen.getByTestId("engine-status")).toHaveTextContent("2 segments processing"),
    );
    expect(screen.getByTestId("engine-status")).toHaveAttribute("data-status", "ready");
  });
});

describe("ThreadTab — live captions", () => {
  beforeEach(() => act(() => hydrateSettings({ ...TEST_SETTINGS, liveCaptions: true })));
  afterEach(() => act(() => hydrateSettings(TEST_SETTINGS)));

  function tab(events: readonly SessionEvent[]) {
    return (
      <ThreadTestProviders>
        <ThreadTab events={events} sessionId="s1" sessionStartedAt={STARTED_AT} />
      </ThreadTestProviders>
    );
  }

  function say(
    state: ReturnType<typeof installFakeApi>,
    channel: CaptureChannel,
    text: string | null,
    {
      sessionId = "s1",
      startedAt = 5_000,
      voiceId,
    }: {
      sessionId?: string;
      startedAt?: number;
      voiceId?: VoiceId;
    } = {},
  ): void {
    act(() =>
      state.emitLiveCaption({
        sessionId,
        channel,
        caption:
          text === null ? null : { sequence: 0, startedAt, text, ...(voiceId ? { voiceId } : {}) },
      }),
    );
  }

  const captions = () => screen.queryAllByTestId("live-caption");

  it("shows nothing while the setting is off", () => {
    act(() => hydrateSettings(TEST_SETTINGS));
    const state = installFakeApi();
    render(tab([]));

    say(state, "system", "so the plan is");

    expect(captions()).toHaveLength(0);
    expect(screen.getByTestId("thread-view")).toHaveTextContent("Nothing yet");
  });

  it("shows one provisional line per speaking channel, oldest first, instead of the empty text", () => {
    const state = installFakeApi();
    render(tab([]));

    say(state, "system", "so the plan is");

    expect(captions()).toHaveLength(1);
    expect(captions()[0]).toHaveAttribute("data-speaker", "them");
    expect(captions()[0]).toHaveTextContent("Them · Live · may change");
    expect(captions()[0]).toHaveTextContent("so the plan is");
    expect(screen.getByTestId("thread-view")).not.toHaveTextContent("Nothing yet");

    say(state, "mic", "right", { startedAt: 6_000 });
    say(state, "system", "so the plan is to ship");

    expect(captions().map((line) => line.getAttribute("data-speaker"))).toEqual(["them", "me"]);
    expect(captions()[0]).toHaveTextContent("so the plan is to ship");
  });

  it("is replaced by the committed bubble without ever showing the sentence twice", () => {
    const state = installFakeApi();
    const view = render(tab([]));
    say(state, "system", "so the plan is to ship");

    // Main appends the event first and removes the caption in a second message.
    view.rerender(
      tab([{ t: 5_000, kind: "speech", speaker: "them", text: "So the plan is to ship." }]),
    );

    expect(captions()).toHaveLength(0);
    expect(screen.getByTestId("thread-view")).toHaveTextContent("So the plan is to ship.");

    say(state, "system", null);
    expect(captions()).toHaveLength(0);

    say(state, "system", "next", { startedAt: 9_000 });
    expect(captions()).toHaveLength(1);
  });

  it("keeps the other speaker's line when one turn is committed", () => {
    const state = installFakeApi();
    const view = render(tab([]));
    say(state, "system", "so the plan is");
    say(state, "mic", "wait", { startedAt: 4_000 });

    view.rerender(tab([{ t: 5_000, kind: "speech", speaker: "them", text: "So the plan is." }]));

    expect(captions().map((line) => line.getAttribute("data-speaker"))).toEqual(["me"]);
  });

  it("ignores a caption of another session", () => {
    const state = installFakeApi();
    render(tab([]));

    say(state, "system", "from somewhere else", { sessionId: "other" });

    expect(captions()).toHaveLength(0);
  });

  it("labels a caption with its resolved voice, and keeps plain channel text without a voiceId (ADR-0096)", () => {
    const state = installFakeApi();
    const speakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Ana" } },
    };
    render(
      <ThreadTestProviders>
        <ThreadTab events={[]} sessionId="s1" sessionStartedAt={STARTED_AT} speakers={speakers} />
      </ThreadTestProviders>,
    );

    say(state, "system", "hello", { voiceId: "them:1" });
    expect(captions()[0]).toHaveTextContent("Ana · Live · may change");

    say(state, "system", "no voice yet");
    expect(captions()[0]).toHaveTextContent("Them · Live · may change");
    expect(captions()[0]).not.toHaveTextContent("Ana");
  });

  it("keeps the caption dedupe on channel and startedAt, not voiceId", () => {
    const state = installFakeApi();
    const view = render(
      <ThreadTestProviders>
        <ThreadTab events={[]} sessionId="s1" sessionStartedAt={STARTED_AT} />
      </ThreadTestProviders>,
    );
    say(state, "system", "so the plan is", { startedAt: 5_000, voiceId: "them:2" });

    view.rerender(
      <ThreadTestProviders>
        <ThreadTab
          events={[
            {
              t: 5_000,
              kind: "speech",
              speaker: "them",
              text: "So the plan is.",
              voiceId: "them:1",
            },
          ]}
          sessionId="s1"
          sessionStartedAt={STARTED_AT}
        />
      </ThreadTestProviders>,
    );

    expect(captions()).toHaveLength(0);
  });
});
