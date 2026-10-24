import type { ReactNode } from "react";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallAudioManifest, SessionEvent, SessionSummary } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import type { MockReplayEngine } from "./engine/mock-replay-engine";
import { peaksByteLength } from "./lane-layout";
import { ReplayPage } from "./replay-page";
import { useReplayPage } from "./replay-page-context";
import { exportTrackFilesOf } from "./create-engine";

const holder = vi.hoisted(() => ({ engines: [] as MockReplayEngine[] }));

vi.mock("./create-engine", async () => {
  const { createMockReplayEngine } = await import("./engine/mock-replay-engine");
  return {
    createEngine: vi.fn((input: { manifest: CallAudioManifest; partIndex: number }) => {
      const part = input.manifest.parts.find((entry) => entry.index === input.partIndex)!;
      const engine = createMockReplayEngine({
        durationMs: part.durationMs ?? 0,
        tracks: part.tracks.map((info) => info.track),
        tickMs: null,
      });
      holder.engines[input.partIndex] = engine;
      return engine;
    }),
    exportMixedAudio: vi.fn(async () => new Uint8Array([1])),
    exportTrackFilesOf: vi.fn(async () => [
      { track: "me", bytes: new Uint8Array([2]) },
      { track: "them", bytes: new Uint8Array([3]) },
    ]),
  };
});

// Part 1: 60 s from T0. Part 2: resumed an hour later, 40 s.
const T0 = 1_700_000_000_000;
const RESUMED = T0 + 3_600_000;
const TRACKS = [
  { track: "me" as const, source: "mic" as const, device: null },
  { track: "them" as const, source: "system" as const, device: null },
];

const CALL: SessionSummary = {
  sessionId: "s1",
  profileSlug: "sales",
  startedAt: T0,
  endedAt: RESUMED + 40_000,
  parts: [
    { index: 0, startedAt: T0, endedAt: T0 + 60_000 },
    { index: 1, startedAt: RESUMED, endedAt: RESUMED + 40_000 },
  ],
  digest: { status: "complete", attempts: 1 },
};

const MANIFEST: CallAudioManifest = {
  version: 1,
  status: "complete",
  codec: "opus",
  sampleRate: 16_000,
  bitrate: 32_000,
  peaksPerSecond: 50,
  parts: [0, 1].map((index) => ({
    index,
    startedAt: index === 0 ? T0 : RESUMED,
    durationMs: index === 0 ? 60_000 : 40_000,
    tracks: TRACKS,
    gaps: [],
    bytes: 1_000,
    audioBytes: 900,
    peaksBytes: peaksByteLength(index === 0 ? 60_000 : 40_000, 2),
  })),
};

const EVENTS: SessionEvent[] = [
  { t: T0 + 2_000, kind: "speech", speaker: "them", text: "Before the break", durationMs: 2_000 },
  { t: RESUMED, kind: "part", index: 1 },
  { t: RESUMED + 5_000, kind: "speech", speaker: "me", text: "We are back", durationMs: 2_000 },
];

/** Stands in for a recap chip: the instant goes through the page's own timeline. */
function ChipProbe({ at }: { at: number }) {
  const page = useReplayPage();
  const positionMs = page ? page.positionOf(at) : 0;
  return (
    <button type="button" onClick={() => page?.seek(positionMs)}>
      {`chip ${page?.formatPosition(positionMs) ?? ""}`}
    </button>
  );
}

function renderPage(children?: ReactNode) {
  const state = installFakeApi({
    callAudioManifests: { s1: MANIFEST },
    callAudioFiles: { s1: { peaks: new Uint8Array(peaksByteLength(60_000, 2)).fill(40) } },
  });
  renderWithProviders(
    <ReplayPage
      call={CALL}
      events={EVENTS}
      title="Call"
      meta={<p>meta</p>}
      backLabel="Back"
      onBack={() => {}}
      actions={null}
    >
      {children}
    </ReplayPage>,
  );
  return state;
}

async function ready(): Promise<void> {
  await screen.findByRole("group", { name: "Call audio" });
  await waitFor(() => expect(holder.engines[1]?.snapshot().state).toBe("ready"));
}

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

beforeEach(() => {
  holder.engines = [];
});

describe("Call replay of a call in two parts (ADR-0083)", () => {
  it("plays one timeline of both parts and labels where part 2 resumed, in the lanes and the transcript", async () => {
    renderPage();
    await ready();
    const label = `Part 2 · resumed ${formatClockTime("en", RESUMED)}`;

    expect(screen.getByTestId("replay-clock")).toHaveTextContent("Part 1 · 0:00 / 1:40");
    expect(screen.getByTestId("replay-part-separator")).toHaveTextContent(label);
    const divider = screen.getByTestId("replay-part-row");
    expect(divider).toHaveTextContent(label);
    // The divider sits between the two parts' lines.
    const rows = [...document.querySelectorAll("li")].map((li) => li.textContent ?? "");
    const at = rows.findIndex((text) => text === label);
    expect(rows.slice(0, at).some((text) => text.includes("Before the break"))).toBe(true);
    expect(rows.slice(at).some((text) => text.includes("We are back"))).toBe(true);
  });

  it("clicking a part-2 line plays part 2 from that line, and the readout names the part", async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();

    await user.click(screen.getByText("We are back"));

    await waitFor(() => expect(holder.engines[1]!.calls).toContain("play"));
    expect(holder.engines[1]!.calls).toContain("seek:5000");
    act(() => holder.engines[1]!.advance(1_000));
    expect(screen.getByTestId("replay-clock")).toHaveTextContent("Part 2 · 0:06 / 1:40");
  });

  it("exports the transcript on the concatenated timeline, without the hour between the parts", async () => {
    const user = userEvent.setup();
    const state = renderPage();
    await ready();

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: "Transcript as .srt" }),
    );

    await waitFor(() => expect(state.saveExportCalls).toHaveLength(1));
    const text = new TextDecoder().decode(state.saveExportCalls[0]!.bytes);
    expect(text).toContain("00:01:05,000 --> 00:01:07,000\nMe: We are back");
  });

  it("exports the two voices of the part under the playhead, named for the part", async () => {
    const user = userEvent.setup();
    const state = renderPage();
    await ready();
    await user.click(screen.getByText("We are back"));
    await waitFor(() => expect(holder.engines[1]!.calls).toContain("play"));

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: /Audio · Me and Them separately/ }));

    await waitFor(() => expect(state.saveExportCalls).toHaveLength(2));
    expect(vi.mocked(exportTrackFilesOf)).toHaveBeenLastCalledWith(expect.anything(), MANIFEST, 1);
    const [me, them] = state.saveExportCalls;
    expect(me!.suggestedName).toMatch(/^yui-call-.*-part-2-me\.opus$/);
    expect(them!.suggestedName).toMatch(/^yui-call-.*-part-2-them\.opus$/);
  });

  it("a recap chip into part 2 lands in part 2 and reads its part clock", async () => {
    const user = userEvent.setup();
    renderPage(<ChipProbe at={RESUMED + 5_000} />);
    await ready();

    const chip = screen.getByRole("button", { name: "chip Part 2 · 0:05" });
    await user.click(chip);

    await waitFor(() => expect(holder.engines[1]!.calls).toContain("seek:5000"));
  });
});
