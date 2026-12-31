import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptySessionSpeakers,
  type CallAudioManifest,
  type CallAudioTrack,
  type DesktopApi,
  type SessionEvent,
  type SessionReview,
  type SessionSpeakers,
  type SessionSummary,
} from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import type { MockReplayEngine } from "./engine/mock-replay-engine";
import { peaksByteLength } from "./lane-layout";
import { ReplayPage, SCRUB_SEEK_DEBOUNCE_MS } from "./replay-page";
import { useReplayPage } from "./replay-page-context";

const holder = vi.hoisted(() => ({ engine: null as MockReplayEngine | null }));

vi.mock("./create-engine", async () => {
  const { createMockReplayEngine } = await import("./engine/mock-replay-engine");
  return {
    createEngine: vi.fn((input: { manifest: CallAudioManifest; partIndex: number }) => {
      const part = input.manifest.parts[input.partIndex]!;
      holder.engine = createMockReplayEngine({
        durationMs: part.durationMs ?? 0,
        tracks: part.tracks.map((info) => info.track),
        tickMs: null,
      });
      return holder.engine;
    }),
    exportMixedAudio: vi.fn(async () => new Uint8Array([1, 2, 3])),
    exportTrackFilesOf: vi.fn(async () => [
      { track: "me", bytes: new Uint8Array([4]) },
      { track: "them", bytes: new Uint8Array([5]) },
    ]),
  };
});

const T0 = 1_700_000_000_000;
const DURATION = 120_000;

const CALL: SessionSummary = {
  sessionId: "s1",
  profileSlug: "sales",
  startedAt: T0,
  endedAt: T0 + DURATION,
  digest: { status: "complete", attempts: 1 },
};

function speech(atMs: number, speaker: "me" | "them", text: string, durationMs = 3_000) {
  return { t: T0 + atMs, kind: "speech", speaker, text, durationMs } as SessionEvent;
}

const EVENTS: SessionEvent[] = [
  speech(1_000, "them", "Shall we pick up the renewal"),
  speech(5_000, "me", "Yes I pulled the pricing sheet"),
  speech(10_000, "them", "What happens at sixty seats"),
  {
    t: T0 + 14_000,
    kind: "ask",
    question: "Seat price?",
    answer: "Keep 34 per seat.",
  } as SessionEvent,
  speech(20_000, "me", "the the the rate holds"),
];

function manifest(
  tracks: CallAudioTrack[] = ["me", "them"],
  over: Partial<CallAudioManifest> = {},
): CallAudioManifest {
  return {
    version: 1,
    status: "complete",
    codec: "opus",
    sampleRate: 16_000,
    bitrate: 32_000,
    peaksPerSecond: 50,
    parts: [
      {
        index: 0,
        startedAt: T0,
        durationMs: DURATION,
        tracks: tracks.map((track) => ({
          track,
          source: track === "me" ? "mic" : "system",
          // Phase 1 never knows the device name.
          device: null,
        })),
        gaps: [{ track: null, startMs: 30_000, endMs: 35_000, reason: "paused" }],
        bytes: 29_400_000,
        audioBytes: 29_000_000,
        peaksBytes: peaksByteLength(DURATION, tracks.length),
      },
    ],
    ...over,
  };
}

function install(
  options: {
    manifest?: CallAudioManifest | null;
    events?: SessionEvent[];
    review?: SessionReview;
    speakers?: Record<string, SessionSpeakers>;
    sessionSpeakers?: Partial<DesktopApi["sessionSpeakers"]>;
    diarization?: Partial<DesktopApi["diarization"]>;
  } = {},
) {
  const audio = options.manifest === undefined ? manifest() : options.manifest;
  const trackCount = audio?.parts[0]?.tracks.length ?? 0;
  const state = installFakeApi({
    callAudioManifests: audio ? { s1: audio } : {},
    callAudioFiles: {
      s1: { peaks: new Uint8Array(peaksByteLength(DURATION, trackCount)).fill(40) },
    },
    ...(options.review ? { sessionReviews: { s1: options.review } } : {}),
    ...(options.sessionSpeakers ? { sessionSpeakers: options.sessionSpeakers } : {}),
    ...(options.diarization ? { diarization: options.diarization } : {}),
  });
  if (options.speakers) state.sessionSpeakers = { ...state.sessionSpeakers, ...options.speakers };
  return state;
}

function speakers(over: Partial<SessionSpeakers> = {}): SessionSpeakers {
  return { ...emptySessionSpeakers(), ...over };
}

function voiced(
  atMs: number,
  speaker: "me" | "them",
  text: string,
  voiceId?: string,
): SessionEvent {
  return {
    ...(speech(atMs, speaker, text) as object),
    ...(voiceId ? { voiceId } : {}),
  } as SessionEvent;
}

const MULTI_EVENTS: SessionEvent[] = [
  voiced(1_000, "them", "Shall we pick up the renewal", "them:1"),
  voiced(5_000, "them", "I can share the seat count", "them:2"),
  voiced(10_000, "me", "Yes I pulled the pricing sheet", "me:1"),
  voiced(15_000, "them", "What happens at sixty seats", "them:1"),
];

const ANA_SPEAKERS = speakers({ labels: { "them:1": { name: "Ana" } } });

function renderPage(events: SessionEvent[] = EVENTS) {
  return renderWithProviders(
    <ReplayPage
      call={CALL}
      events={events}
      title="3 Sep · 10:00"
      meta={<p>2 min · Sales</p>}
      backLabel="Not in a thread"
      onBack={() => {}}
      actions={<button type="button">Delete…</button>}
    />,
  );
}

/** The lanes are on screen and the page holds a loaded engine. */
async function audioReady(): Promise<HTMLElement> {
  const lanes = await screen.findByRole("group", { name: "Call audio" });
  await waitFor(() => expect(holder.engine?.snapshot().state).toBe("ready"));
  return lanes;
}

function engine(): MockReplayEngine {
  if (!holder.engine) throw new Error("no engine was created");
  return holder.engine;
}

/** A transcript row by its text (the active row splits its text around the highlighted word). */
function rowFor(text: string): HTMLElement {
  const row = [...document.querySelectorAll<HTMLElement>("li[data-key]")].find((candidate) =>
    candidate.textContent?.includes(text),
  );
  if (!row) throw new Error(`no row for ${text}`);
  return row;
}

beforeAll(() => {
  // jsdom has no canvas; the bars are covered by lane-layout.test.ts.
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  // jsdom has no PointerEvent; without it fireEvent drops clientX/button.
  if (typeof window.PointerEvent === "undefined") {
    class PointerEventPolyfill extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    }
    window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
  }
});

beforeEach(() => {
  holder.engine = null;
});

describe("Call replay speaker labels and controls", () => {
  it("groups turns by voice, shows speaker filter pills and labels Subtitles with the resolved name", async () => {
    const user = userEvent.setup();
    install({ manifest: null, speakers: { s1: ANA_SPEAKERS } });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });

    expect(within(panel).getAllByRole("button", { name: "Name this speaker: Ana" })).toHaveLength(
      2,
    );
    expect(
      within(panel).getByRole("button", { name: "Name this speaker: Speaker 2" }),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /^All speakers/ })).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: /^Speaker 2/ }));
    expect(within(panel).getByText("I can share the seat count")).toBeInTheDocument();
    expect(within(panel).queryByText("Shall we pick up the renewal")).not.toBeInTheDocument();
  });

  it("renames a speaker from the turn header, with recent-name suggestions, and confirms with a toast", async () => {
    const user = userEvent.setup();
    const state = install({
      manifest: null,
      speakers: { s1: ANA_SPEAKERS },
      sessionSpeakers: { suggestions: async () => ["Bea"] },
    });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getAllByRole("button", { name: "Name this speaker: Ana" })[0]!);

    const dialog = screen.getByRole("dialog", { name: "Name this speaker" });
    expect(within(dialog).getByRole("button", { name: "Bea" })).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Merge into Speaker 2" }),
    ).toBeInTheDocument();
    const input = within(dialog).getByRole("textbox", { name: "Name this speaker" });
    expect(input).toHaveValue("Ana");
    await user.clear(input);
    await user.type(input, "Maria");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(state.sessionSpeakerPatches.at(-1)).toEqual({
        sessionId: "s1",
        op: "rename",
        voiceId: "them:1",
        name: "Maria",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Speaker named Maria");
    expect(
      within(panel).getAllByRole("button", { name: "Name this speaker: Maria" }).length,
    ).toBeGreaterThan(0);
  });

  it("saves a suggestion pill in one click", async () => {
    const user = userEvent.setup();
    const state = install({
      manifest: null,
      speakers: { s1: ANA_SPEAKERS },
      sessionSpeakers: { suggestions: async () => ["Bea"] },
    });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getAllByRole("button", { name: "Name this speaker: Ana" })[0]!);
    const dialog = screen.getByRole("dialog", { name: "Name this speaker" });
    await user.click(within(dialog).getByRole("button", { name: "Bea" }));

    await waitFor(() =>
      expect(state.sessionSpeakerPatches.at(-1)).toEqual({
        sessionId: "s1",
        op: "rename",
        voiceId: "them:1",
        name: "Bea",
      }),
    );
  });

  it("merges into another voice, offers Undo merge, and resets a filter whose voice was merged away", async () => {
    const user = userEvent.setup();
    const state = install({ manifest: null, speakers: { s1: ANA_SPEAKERS } });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getByRole("button", { name: /^Ana/ }));

    await user.click(within(panel).getAllByRole("button", { name: "Name this speaker: Ana" })[0]!);
    const dialog = screen.getByRole("dialog", { name: "Name this speaker" });
    await user.click(within(dialog).getByRole("button", { name: "Merge into Speaker 2" }));

    await waitFor(() =>
      expect(state.sessionSpeakerPatches.at(-1)).toEqual({
        sessionId: "s1",
        op: "merge",
        from: "them:1",
        into: "them:2",
      }),
    );
    const toast = await screen.findByRole("status");
    // The channel is left with one voice, so the target reads as plain "Them" now.
    expect(toast).toHaveTextContent("Merged into Them");
    // The filtered voice is gone: the panel shows every speaker again.
    expect(within(panel).getByRole("button", { name: /^All/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(within(toast).getByRole("button", { name: "Undo merge" }));
    await waitFor(() =>
      expect(state.sessionSpeakerPatches.at(-1)).toEqual({
        sessionId: "s1",
        op: "unmerge",
        voiceId: "them:1",
      }),
    );
  });

  it("reassigns a segment to another speaker or to a new speaker from the row action", async () => {
    const user = userEvent.setup();
    const state = install({ manifest: null, speakers: { s1: ANA_SPEAKERS } });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    const row = within(panel).getByText("I can share the seat count").closest("li")!;

    await user.click(within(row).getByRole("button", { name: "Change speaker" }));
    const dialog = screen.getByRole("dialog", { name: "Change speaker" });
    expect(within(dialog).getByRole("button", { name: "Ana" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "+ New speaker" }));

    await waitFor(() =>
      expect(state.sessionSpeakerPatches.at(-1)).toEqual({
        sessionId: "s1",
        op: "override",
        key: `${T0 + 5_000}:them`,
        voiceId: "them:3",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Speaker updated");
  });

  it("re-detects speakers from an in-DOM menu with Auto and 2..8", async () => {
    const user = userEvent.setup();
    const state = install({ speakers: { s1: ANA_SPEAKERS } });
    renderPage(MULTI_EVENTS);
    await audioReady();
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getByRole("button", { name: "Re-detect speakers…" }));

    const menu = screen.getByRole("menu", { name: "Re-detect speakers…" });
    expect(within(menu).getByRole("menuitem", { name: "Auto" })).toBeInTheDocument();
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(8);
    await user.click(within(menu).getByRole("menuitem", { name: "4 speakers" }));

    await waitFor(() =>
      expect(state.diarizationRedetects).toEqual([{ sessionId: "s1", numSpeakersHint: 4 }]),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Re-detecting speakers…");
  });

  it("handles an unregistered diarization:redetect handler without throwing", async () => {
    const user = userEvent.setup();
    install({
      speakers: { s1: ANA_SPEAKERS },
      diarization: {
        redetect: async () => {
          throw new Error("No handler registered for 'diarization:redetect'");
        },
      },
    });
    renderPage(MULTI_EVENTS);
    await audioReady();
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getByRole("button", { name: "Re-detect speakers…" }));
    await user.click(screen.getByRole("menuitem", { name: "Auto" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Could not re-detect speakers");
  });

  it("on a legacy call lists the channel default and offers no + New speaker", async () => {
    // With no detected voice a new one would still read as plain "Them", and
    // the default would vanish from the list: nothing visible, nothing to undo.
    const user = userEvent.setup();
    install({ manifest: null });
    renderPage();
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    const row = within(panel).getByText("Shall we pick up the renewal").closest("li")!;

    await user.click(within(row).getByRole("button", { name: "Change speaker" }));
    const dialog = screen.getByRole("dialog", { name: "Change speaker" });
    expect(within(dialog).getByRole("button", { name: "Them" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "+ New speaker" })).toBeNull();
  });

  it("gives unattributed rows on a multi-voice channel their own pill and no color dot", async () => {
    const user = userEvent.setup();
    install({ manifest: null, speakers: { s1: ANA_SPEAKERS } });
    renderPage([
      voiced(1_000, "them", "Shall we pick up the renewal", "them:1"),
      voiced(5_000, "them", "I can share the seat count", "them:2"),
      speech(10_000, "them", "Who said this one"),
    ]);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    const unknown = within(panel).getByRole("button", { name: /^Them · unknown/ });
    await user.click(unknown);
    expect(within(panel).getByText("Who said this one")).toBeInTheDocument();
    expect(within(panel).queryByText("Shall we pick up the renewal")).toBeNull();
    const header = within(panel)
      .getByText("Who said this one")
      .closest("ul")!
      .querySelector('[data-track="them"]');
    expect(header).not.toHaveAttribute("data-speaker-color");
  });

  it("picks the next voice above every source, including a merged-away voice", async () => {
    const user = userEvent.setup();
    const state = install({
      manifest: null,
      speakers: {
        s1: speakers({
          labels: { "them:1": { name: "Ana" } },
          merges: { "them:2": "them:1" },
        }),
      },
    });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    const row = within(panel).getByText("Shall we pick up the renewal").closest("li")!;

    await user.click(within(row).getByRole("button", { name: "Change speaker" }));
    const dialog = screen.getByRole("dialog", { name: "Change speaker" });
    await user.click(within(dialog).getByRole("button", { name: "+ New speaker" }));

    await waitFor(() =>
      expect(state.sessionSpeakerPatches.at(-1)).toEqual({
        sessionId: "s1",
        op: "override",
        key: `${T0 + 1_000}:them`,
        voiceId: "them:3",
      }),
    );
  });

  it("keeps a channel pill for an unattributed channel in multi-voice mode", async () => {
    const user = userEvent.setup();
    install({ manifest: null, speakers: { s1: ANA_SPEAKERS } });
    renderPage([
      voiced(1_000, "them", "Shall we pick up the renewal", "them:1"),
      voiced(5_000, "them", "I can share the seat count", "them:2"),
      speech(10_000, "me", "Yes I pulled the pricing sheet"),
      voiced(15_000, "them", "What happens at sixty seats", "them:1"),
    ]);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });

    expect(within(panel).getByRole("button", { name: /^All speakers/ })).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: /^Me/ }));
    expect(within(panel).getByText("Yes I pulled the pricing sheet")).toBeInTheDocument();
    expect(within(panel).queryByText("Shall we pick up the renewal")).not.toBeInTheDocument();
  });

  it("resets a Me/Them filter to All speakers when multi-voice mode turns on", async () => {
    const user = userEvent.setup();
    const merged = speakers({
      labels: { "them:1": { name: "Ana" } },
      merges: { "them:2": "them:1" },
    });
    const state = install({ manifest: null, speakers: { s1: merged } });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });

    await user.click(within(panel).getByRole("button", { name: /^Them/ }));
    expect(within(panel).queryByText("Yes I pulled the pricing sheet")).not.toBeInTheDocument();

    act(() => {
      state.sessionSpeakers.s1 = ANA_SPEAKERS;
      state.emitSessionSpeakersChanged("s1");
    });
    await waitFor(() =>
      expect(within(panel).getByRole("button", { name: /^All speakers/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(within(panel).getByText("Yes I pulled the pricing sheet")).toBeInTheDocument();
  });

  it("closes an open speaker popover when the transcript list scrolls", async () => {
    const user = userEvent.setup();
    install({ manifest: null, speakers: { s1: ANA_SPEAKERS } });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getAllByRole("button", { name: "Name this speaker: Ana" })[0]!);
    expect(screen.getByRole("dialog", { name: "Name this speaker" })).toBeInTheDocument();

    fireEvent.scroll(screen.getByTestId("replay-transcript-scroller"));
    expect(screen.queryByRole("dialog", { name: "Name this speaker" })).not.toBeInTheDocument();
  });

  it("shows the refining badge and announces complete when refinement finishes", async () => {
    const state = install({
      manifest: null,
      speakers: {
        s1: speakers({
          refinement: { status: "running", coversParts: [], attempts: 1 },
        }),
      },
    });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    expect(await within(panel).findByText("Refining speakers…")).toBeInTheDocument();

    act(() => {
      state.sessionSpeakers.s1 = speakers({
        labels: { "them:1": { name: "Ana" } },
        refinement: { status: "complete", coversParts: [0], attempts: 1, completedAt: T0 },
      });
      state.emitSessionSpeakersChanged("s1");
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Speakers updated");
  });

  it("announces a skipped re-detect with its reason", async () => {
    const state = install({
      manifest: null,
      speakers: {
        s1: speakers({ refinement: { status: "running", coversParts: [], attempts: 1 } }),
      },
    });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    expect(await within(panel).findByText("Refining speakers…")).toBeInTheDocument();

    act(() => {
      state.sessionSpeakers.s1 = speakers({
        refinement: {
          status: "skipped",
          coversParts: [],
          attempts: 1,
          lastError: "speaker diarization is disabled",
        },
      });
      state.emitSessionSpeakersChanged("s1");
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Speakers were not re-detected: speaker diarization is disabled",
    );
  });

  it("does not announce a cancelled run that restored the previous complete refinement", async () => {
    const done = { status: "complete" as const, coversParts: [0], attempts: 1, completedAt: T0 };
    const state = install({
      manifest: null,
      speakers: { s1: speakers({ refinement: { ...done, status: "running" } }) },
    });
    renderPage(MULTI_EVENTS);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    expect(await within(panel).findByText("Refining speakers…")).toBeInTheDocument();

    act(() => {
      state.sessionSpeakers.s1 = speakers({ refinement: done });
      state.emitSessionSpeakersChanged("s1");
    });
    await waitFor(() => expect(within(panel).queryByText("Refining speakers…")).toBeNull());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps Re-detect enabled when a running status on disk is stale", async () => {
    install({
      speakers: {
        s1: speakers({ refinement: { status: "running", coversParts: [], attempts: 1 } }),
      },
    });
    renderPage(MULTI_EVENTS);
    await audioReady();
    const panel = screen.getByRole("complementary", { name: "Call transcript" });
    expect(within(panel).getByRole("button", { name: "Re-detect speakers…" })).toBeEnabled();
  });

  it("exports named speakers in the transcript and shows the resolved name in Subtitles", async () => {
    const user = userEvent.setup();
    const state = install({ speakers: { s1: ANA_SPEAKERS } });
    renderPage(MULTI_EVENTS);
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Subtitles" }));
    await act(async () => {
      await engine().seek(1_500);
    });
    expect(screen.getByRole("region", { name: "Subtitles" })).toHaveTextContent("Ana");

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: "Transcript as .txt" }));
    await waitFor(() => expect(state.saveExportCalls).toHaveLength(1));
    expect(new TextDecoder().decode(state.saveExportCalls[0]!.bytes)).toContain("[0:01] Ana:");
  });
});

describe("Call replay with audio", () => {
  it("lights the row being played and scrolls the transcript to it as playback advances", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    await audioReady();
    const scroller = screen.getByTestId("replay-transcript-scroller");
    const scrolled = vi.fn();
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => 0,
      set: scrolled,
    });

    await user.click(screen.getByRole("button", { name: "Play" }));
    act(() => engine().advance(5_500));

    expect(rowFor("Yes I pulled the pricing sheet")).toHaveAttribute("aria-current", "true");
    expect(rowFor("Shall we pick up the renewal")).not.toHaveAttribute("aria-current");
    expect(scrolled).toHaveBeenCalled();
    expect(screen.getByTestId("replay-clock")).toHaveTextContent("0:05 / 2:00");
  });

  it("seeks to a row's start and plays when the row is clicked", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    await audioReady();

    await user.click(screen.getByText("What happens at sixty seats"));

    await waitFor(() => expect(engine().calls).toContain("play"));
    expect(engine().calls).toContain("seek:10000");
    expect(engine().snapshot().loop).toBeNull();
  });

  it("'Play this' seeks first, then loops the segment (setLoop does not seek)", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    await audioReady();

    await user.click(
      within(rowFor("What happens at sixty seats")).getByRole("button", { name: "Play this" }),
    );

    await waitFor(() => expect(engine().calls).toContain("play"));
    const calls = engine().calls;
    expect(calls.indexOf("seek:10000")).toBeLessThan(calls.indexOf("loop:10000-13000"));
    expect(screen.getByText(/looping this segment/)).toBeInTheDocument();
  });

  it("seeks where the lane is clicked, and debounces the seeks while dragging", async () => {
    install();
    renderPage();
    await audioReady();
    const lane = screen.getByTestId("replay-lane-me");
    lane.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1_000, height: 64, right: 1_000, bottom: 64 }) as DOMRect;

    fireEvent.pointerDown(lane, { button: 0, clientX: 500, pointerId: 1 });
    expect(engine().calls).toContain("seek:60000");
    expect(screen.getByText(/scrubbing/)).toBeInTheDocument();

    const before = engine().calls.length;
    for (const x of [510, 520, 530, 540]) fireEvent.pointerMove(lane, { clientX: x, pointerId: 1 });
    expect(engine().calls.length).toBe(before);
    await new Promise((resolve) => setTimeout(resolve, SCRUB_SEEK_DEBOUNCE_MS + 40));
    expect(engine().calls.slice(before)).toEqual(["seek:64800"]);

    fireEvent.pointerUp(lane, { clientX: 750, pointerId: 1 });
    await waitFor(() => expect(engine().calls.at(-1)).toBe("seek:90000"));
  });

  it("plays and seeks from the keyboard: space, ←/→ 5 s, ⇧←/→ 30 s", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    await audioReady();

    await user.keyboard(" ");
    expect(engine().snapshot().state).toBe("playing");
    await user.keyboard("{ArrowRight}");
    expect(engine().calls.at(-1)).toBe("seek:5000");
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(engine().calls.at(-1)).toBe("seek:35000");
    await user.keyboard(" ");
    expect(engine().snapshot().state).toBe("paused");
  });

  it("shows two lanes with mute and solo, the gap band and the Saved chip", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    const lanes = await audioReady();

    expect(within(lanes).getByText("· Microphone")).toBeInTheDocument();
    expect(within(lanes).getByText("· Call audio")).toBeInTheDocument();
    expect(within(lanes).getAllByRole("img", { name: "Paused" })).toHaveLength(2);
    expect(screen.getByText("Saved on this Mac")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mute Them" }));
    expect(engine().snapshot().tracks.them?.muted).toBe(true);
    await user.click(screen.getByRole("button", { name: "Solo Me" }));
    expect(engine().snapshot().solo).toBe("me");
  });

  it("opens Yui's answer from its marker on the lane", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Yui answered at 0:14" }));

    const card = screen.getByRole("region", { name: "Yui answered at 0:14" });
    expect(card).toHaveTextContent("Keep 34 per seat.");
    expect(card).toHaveTextContent("Them “What happens at sixty seats” · 0:10");
    expect(engine().calls).toContain("seek:14000");
  });

  it("subtitle mode hides the transcript panel and shows the current line", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Subtitles" }));
    expect(
      screen.queryByRole("complementary", { name: "Call transcript" }),
    ).not.toBeInTheDocument();
    await act(async () => {
      await engine().seek(1_500);
    });
    expect(screen.getByRole("region", { name: "Subtitles" })).toHaveTextContent(
      "Shall we pick up the renewal",
    );
  });

  it("offers every export and saves a transcript as .srt", async () => {
    const user = userEvent.setup();
    const state = install();
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Export" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("Audio · mixed")).toBeInTheDocument();
    expect(within(menu).getByText("Audio · Me and Them separately")).toBeInTheDocument();
    expect(within(menu).getByText("Transcript")).toBeInTheDocument();

    await user.click(within(menu).getByRole("menuitem", { name: "Transcript as .srt" }));

    await waitFor(() => expect(state.saveExportCalls).toHaveLength(1));
    const saved = state.saveExportCalls[0]!;
    expect(saved).toMatchObject({
      sessionId: "s1",
      kind: "transcript",
      mimeType: "application/x-subrip",
    });
    expect(saved.suggestedName).toMatch(/^yui-call-.*\.srt$/);
    const text = new TextDecoder().decode(saved.bytes);
    expect(text).toContain("00:00:01,000 --> 00:00:04,000\nThem: Shall we pick up the renewal");
    expect(await screen.findByRole("status")).toHaveTextContent(/^Saved yui-call-/);
  });

  it("exports the mixed audio as a WAV through the engine's helper", async () => {
    const user = userEvent.setup();
    const state = install();
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: /Audio · mixed/ }));

    await waitFor(() => expect(state.saveExportCalls).toHaveLength(1));
    expect(state.saveExportCalls[0]).toMatchObject({ kind: "audio-mixed", mimeType: "audio/wav" });
  });

  it("saves each voice as its own Ogg Opus file, Me first then Them", async () => {
    const user = userEvent.setup();
    const state = install();
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Export" }));
    const item = screen.getByRole("menuitem", { name: /Audio · Me and Them separately/ });
    expect(item).toHaveTextContent("Two files, same length");
    await user.click(item);

    await waitFor(() => expect(state.saveExportCalls).toHaveLength(2));
    const [me, them] = state.saveExportCalls;
    expect(me).toMatchObject({ kind: "audio-tracks", mimeType: "audio/ogg" });
    expect(me!.suggestedName).toMatch(/^yui-call-.*-me\.opus$/);
    expect(Array.from(me!.bytes)).toEqual([4]);
    expect(them!.suggestedName).toMatch(/^yui-call-.*-them\.opus$/);
    expect(Array.from(them!.bytes)).toEqual([5]);
  });

  it("does not open the Them save dialog after the person cancels the Me one", async () => {
    const user = userEvent.setup();
    const audio = manifest();
    const state = installFakeApi({
      callAudioManifests: { s1: audio },
      callAudioFiles: { s1: { peaks: new Uint8Array(peaksByteLength(DURATION, 2)).fill(40) } },
      saveExportResult: { savedTo: null },
    });
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: /Audio · Me and Them separately/ }));

    await waitFor(() => expect(state.saveExportCalls).toHaveLength(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(state.saveExportCalls).toHaveLength(1);
  });

  it("explains why an export was refused while a call runs, and stops the rest", async () => {
    const user = userEvent.setup();
    const audio = manifest();
    const state = installFakeApi({
      callAudioManifests: { s1: audio },
      callAudioFiles: { s1: { peaks: new Uint8Array(peaksByteLength(DURATION, 2)).fill(40) } },
      saveExportResult: { savedTo: null, refused: "session-active" },
    });
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: /Audio · Me and Them separately/ }));

    expect(await screen.findByText(/Export after the call ends/)).toBeTruthy();
    expect(state.saveExportCalls).toHaveLength(1);
  });

  it("names the audio size before deleting it, and keeps the transcript after", async () => {
    const user = userEvent.setup();
    const state = install();
    renderPage();
    await audioReady();

    await user.click(screen.getByRole("button", { name: "Delete audio…" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("The audio files (29 MB) are removed from this Mac.");
    await user.click(within(dialog).getByRole("button", { name: "Delete audio" }));

    await waitFor(() => expect(state.callAudioDeleteCalls).toEqual(["s1"]));
    expect(await screen.findByText("This call's audio was deleted.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Call audio" })).not.toBeInTheDocument();
    expect(screen.getByText("Shall we pick up the renewal")).toBeInTheDocument();
  });
});

describe("Call replay transcript and review", () => {
  it("filters by speaker with counts", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });

    expect(within(panel).getByText("2 min · 4 segments · 1 flagged")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Them 2" }));
    expect(within(panel).queryByText("Yes I pulled the pricing sheet")).not.toBeInTheDocument();
    expect(within(panel).getByText("What happens at sixty seats")).toBeInTheDocument();
  });

  it("underlines suspect lines only while Review is on", async () => {
    const user = userEvent.setup();
    install();
    renderPage();
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });

    expect(within(panel).queryByRole("img", { name: "May be wrong" })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Review" }));
    expect(within(panel).getByRole("button", { name: "Review" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const flagged = within(panel).getAllByRole("img", { name: "May be wrong" });
    expect(flagged).toHaveLength(1);
    expect(flagged[0]!.closest("li")).toHaveTextContent("the the the rate holds");
  });

  it("highlights the word being spoken by its stored time, in the active row and the Subtitles card", async () => {
    const user = userEvent.setup();
    install();
    // "pick" is spoken from 1.2 s to 2.5 s of a 3 s turn: at 1.3 s the even
    // split would still be on the second word ("we").
    const timed = {
      ...(speech(1_000, "them", "Shall we pick up the renewal") as object),
      words: [
        { w: "Shall", s: 0, e: 100 },
        { w: "we", s: 100, e: 200 },
        { w: "pick", s: 200, e: 1_500 },
        { w: "up", s: 1_500, e: 1_800 },
        { w: "the", s: 1_800, e: 2_000 },
        { w: "renewal", s: 2_000, e: 3_000 },
      ],
    } as SessionEvent;
    renderPage([timed, ...EVENTS.slice(1)]);
    await audioReady();

    await act(async () => {
      await engine().seek(1_300);
    });
    const row = rowFor("renewal");
    expect(row.querySelector("mark")).toHaveTextContent(/^pick$/);

    await user.click(screen.getByRole("button", { name: "Subtitles" }));
    const card = screen.getByRole("region", { name: "Subtitles" });
    expect(card.querySelector("mark")).toHaveTextContent(/^pick$/);
    expect(card).toHaveTextContent("Shall we pick up the renewal");
  });

  it("says why Review flags a line: low confidence from the engine, or garbled text on an old call", async () => {
    const user = userEvent.setup();
    install();
    const lowConfidence = {
      ...(speech(5_000, "me", "Yes I pulled the pricing sheet") as object),
      confidence: 0.4,
    } as SessionEvent;
    renderPage([EVENTS[0]!, lowConfidence, ...EVENTS.slice(2)]);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await user.click(within(panel).getByRole("button", { name: "Review" }));

    const flagged = within(panel).getAllByRole("img", { name: "May be wrong" });
    expect(flagged).toHaveLength(2);
    expect(rowFor("pricing sheet").querySelector('[role="tooltip"]')).toHaveTextContent(
      "Low confidence",
    );
    expect(rowFor("the rate holds").querySelector('[role="tooltip"]')).toHaveTextContent(
      "Looks garbled",
    );
    expect(flagged[0]).toHaveAccessibleDescription("Low confidence");
  });

  it("says nothing is flagged when the Flagged filter is empty", async () => {
    const user = userEvent.setup();
    install();
    renderPage(EVENTS.slice(0, 3));
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });

    await user.click(within(panel).getByRole("button", { name: "Flagged" }));
    expect(within(panel).getByText("Nothing flagged")).toBeInTheDocument();
    expect(
      within(panel).getByText(
        "Every segment came through with good confidence. Turn on Review to double-check anyway.",
      ),
    ).toBeInTheDocument();
  });

  it("marks a line as wrong through review.json and confirms with a toast", async () => {
    const user = userEvent.setup();
    const state = install();
    renderPage();
    await audioReady();

    await user.click(
      within(rowFor("What happens at sixty seats")).getByRole("button", { name: "Mark as wrong" }),
    );

    await waitFor(() =>
      expect(state.sessionReviewPatches).toEqual([
        { sessionId: "s1", key: `${T0 + 10_000}:them`, flagged: true },
      ]),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Marked as wrong · 0:10");
    expect(screen.getByText("2 min · 4 segments · 2 flagged")).toBeInTheDocument();
  });

  it("edits a line in place, keeps the original in a tooltip, and can restore it", async () => {
    const user = userEvent.setup();
    const state = install();
    renderPage();
    await audioReady();

    await user.click(
      within(rowFor("What happens at sixty seats")).getByRole("button", { name: "Edit text" }),
    );
    const editor = screen.getByRole("textbox", { name: "Corrected text" });
    await user.clear(editor);
    await user.type(editor, "What happens at 60 seats{Enter}");

    await waitFor(() =>
      expect(state.sessionReviewPatches.at(-1)).toEqual({
        sessionId: "s1",
        key: `${T0 + 10_000}:them`,
        editedText: "What happens at 60 seats",
      }),
    );
    const row = rowFor("What happens at 60 seats");
    expect(within(row).getByRole("tooltip")).toHaveTextContent(
      "Original: What happens at sixty seats",
    );

    await user.click(within(row).getByRole("button", { name: "Edit text" }));
    await user.click(within(row).getByRole("button", { name: "Restore original" }));
    await waitFor(() =>
      expect(state.sessionReviewPatches.at(-1)).toMatchObject({ editedText: null }),
    );
    expect(await screen.findByText("What happens at sixty seats")).toBeInTheDocument();
  });

  it("shows a stored edit and flag when the call is reopened", async () => {
    install({
      review: {
        version: 1,
        flagged: { [`${T0 + 5_000}:me`]: true },
        edits: { [`${T0 + 1_000}:them`]: "Shall we pick up the renewal today" },
      },
    });
    renderPage();
    expect(await screen.findByText("Shall we pick up the renewal today")).toBeInTheDocument();
    expect(screen.getByText("2 min · 4 segments · 2 flagged")).toBeInTheDocument();
  });

  it("renders only the rows on screen for a long call", async () => {
    install();
    const many = Array.from({ length: 400 }, (_, i) =>
      speech(i * 250, i % 2 === 0 ? "me" : "them", `line number ${i}`, 200),
    );
    renderPage(many);
    const panel = await screen.findByRole("complementary", { name: "Call transcript" });
    await waitFor(() => expect(rowFor("line number 0")).toBeInTheDocument());

    const rendered = panel.querySelectorAll("li[data-key]").length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(100);
    expect(within(panel).queryByText("line number 399")).not.toBeInTheDocument();
  });
});

describe("Call replay without audio", () => {
  it("says audio wasn't saved and drops the lanes, transport, Subtitles and audio export", async () => {
    const user = userEvent.setup();
    install({ manifest: null });
    renderPage();

    expect(await screen.findByText("Audio wasn’t saved for this call.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Recorded before saving audio was on. The transcript is complete; you can read it and export it.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Call audio" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Subtitles" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete audio…" })).not.toBeInTheDocument();
    expect(screen.queryByText("Saved on this Mac")).not.toBeInTheDocument();

    // The transcript and its review still work.
    const panel = screen.getByRole("complementary", { name: "Call transcript" });
    expect(within(panel).getByText("Shall we pick up the renewal")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Review" }));
    expect(within(panel).getAllByRole("img", { name: "May be wrong" })).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Export" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).queryByText("Audio · mixed")).not.toBeInTheDocument();
    expect(within(menu).queryByText("Audio · Me and Them separately")).not.toBeInTheDocument();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([".txt", ".srt", ".vtt"]);
  });

  it("says the audio was removed by retention", async () => {
    install({
      manifest: manifest(["me", "them"], { status: "deleted", deleteReason: "retention" }),
    });
    renderPage();
    expect(await screen.findByText("This call's audio was deleted.")).toBeInTheDocument();
    expect(screen.getByText(/the time you chose to keep audio ran out/)).toBeInTheDocument();
  });
});

describe("Call replay with only the microphone", () => {
  it("shows one lane, marks Them not captured, and hides its mixer, filter and separate export", async () => {
    const user = userEvent.setup();
    install({ manifest: manifest(["me"]) });
    renderPage();
    const lanes = await audioReady();

    expect(within(lanes).getByText("Not captured for this call")).toBeInTheDocument();
    expect(within(lanes).getAllByRole("button", { name: /^Mute/ })).toHaveLength(1);
    expect(within(lanes).queryByRole("button", { name: "Mute Them" })).not.toBeInTheDocument();
    expect(within(lanes).queryByRole("button", { name: "Solo Them" })).not.toBeInTheDocument();

    const panel = screen.getByRole("complementary", { name: "Call transcript" });
    expect(within(panel).queryByRole("button", { name: /^Them/ })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /^Me/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByText("Audio · mixed")).toBeInTheDocument();
    expect(screen.queryByText("Audio · Me and Them separately")).not.toBeInTheDocument();
  });
});

describe("Call replay with only the call audio", () => {
  it("shows the Them lane and marks Me not captured (a single track sits at position 0)", async () => {
    install({ manifest: manifest(["them"]) });
    renderPage();
    const lanes = await audioReady();

    expect(within(lanes).getByRole("button", { name: "Mute Them" })).toBeInTheDocument();
    expect(within(lanes).queryByRole("button", { name: "Mute Me" })).not.toBeInTheDocument();
    expect(within(lanes).getByText("Not captured for this call")).toBeInTheDocument();
    const panel = screen.getByRole("complementary", { name: "Call transcript" });
    expect(within(panel).queryByRole("button", { name: /^Me/ })).not.toBeInTheDocument();
  });
});

describe("History route", () => {
  it("opens a past call from History as the Call replay, with the call's own actions and Summary", async () => {
    const { HistoryPage } = await import("@renderer/features/history/history-page");
    installFakeApi({
      sessionHistory: [CALL],
      sessionEventsBySessionId: { s1: EVENTS },
      callAudioManifests: { s1: manifest() },
      callAudioFiles: { s1: { peaks: new Uint8Array(peaksByteLength(DURATION, 2)) } },
    });
    renderWithProviders(<HistoryPage initialSessionId="s1" />);

    expect(await screen.findByRole("group", { name: "Call audio" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "← Not in a thread" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to thread…" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete…" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete audio…" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Summary" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Call transcript" })).toHaveTextContent(
      "Shall we pick up the renewal",
    );
  });
});

/** Stands in for the recap card: uses the controls the page lends its children. */
function ControlsProbe({ segmentKey, atMs }: { segmentKey: string; atMs: number }) {
  const page = useReplayPage();
  return (
    <button
      type="button"
      onClick={() => {
        if (page?.hasAudio) page.seek(atMs);
        page?.highlightSegment(segmentKey);
      }}
    >
      probe chip
    </button>
  );
}

function renderWithProbe(segmentKey: string, atMs: number) {
  return renderWithProviders(
    <ReplayPage
      call={CALL}
      events={EVENTS}
      title="3 Sep · 10:00"
      meta={<p>2 min · Sales</p>}
      backLabel="Not in a thread"
      onBack={() => {}}
      actions={null}
    >
      <ControlsProbe segmentKey={segmentKey} atMs={atMs} />
    </ReplayPage>,
  );
}

describe("Call replay lends its controls to the cards below it (recap evidence)", () => {
  it("a chip seeks the engine and points at the segment in the transcript", async () => {
    const user = userEvent.setup();
    install();
    renderWithProbe(`${T0 + 10_000}:them`, 10_000);
    await audioReady();

    await user.click(screen.getByRole("button", { name: "probe chip" }));

    await waitFor(() => expect(engine().calls).toContain("seek:10000"));
    expect(rowFor("What happens at sixty seats")).toHaveAttribute("data-highlighted", "true");
    expect(rowFor("Shall we pick up the renewal")).not.toHaveAttribute("data-highlighted");
  });

  it("pointing at a segment hidden by a speaker filter shows every speaker again", async () => {
    const user = userEvent.setup();
    install({ manifest: null });
    renderWithProbe(`${T0 + 10_000}:them`, 10_000);
    await screen.findByTestId("replay-no-audio");
    await user.click(screen.getByRole("button", { name: /^Me/ }));
    expect(document.querySelector(`li[data-key="${T0 + 10_000}:them"]`)).toBeNull();

    await user.click(screen.getByRole("button", { name: "probe chip" }));

    expect(rowFor("What happens at sixty seats")).toHaveAttribute("data-highlighted", "true");
  });
});
