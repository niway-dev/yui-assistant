/**
 * Measures how much later the final text arrives when live captions re-decode
 * the open segments of two channels on the same engine.
 *
 * `provisional-probe.ts` is serial and one-channel, so it cannot show
 * contention. This one plays two channels on a real-time clock against a real
 * sherpa-onnx server and schedules the two kinds of decode the way the app
 * would:
 *
 * - **finals**: one serial queue, submitted when the VAD closes a segment, with
 *   the app's rule that a mic segment yields to an overlapping system segment
 *   (`transcription-service.ts`, `nextSegment`).
 * - **previews**: per channel at most one every `--interval-ms`, only with
 *   `--min-open-ms` or more of open audio that advanced since the last one; one
 *   latest-wins slot per channel; one decode at a time, channels alternating;
 *   started only with no final queued or in flight; after a preview of D ms the
 *   next waits `--rest` x D; `--timeout-ms` deadline; two consecutive failures
 *   turn previews off. A final never waits for a running preview.
 *
 * Both channels' timelines are built before anything runs, with the app's own
 * VAD reducer, so every mode gets the same audio at the same moments.
 *
 * Clips come from a segments directory (`segment.ts`), dealt alternately to the
 * two channels. `overlap` plays both channels at once; `turns` never lets them
 * overlap.
 *
 * Run (with the sherpa server up):
 *   `bun tools/stt-bench/contention-probe.ts <segments-dir> --url ws://127.0.0.1:18200`
 *   `[--schedule overlap|turns|both] [--previews off|on|both] [--runs 3]`
 *   `[--interval-ms 600] [--rest 2] [--min-open-ms 600] [--timeout-ms 2000]`
 *   `[--gap-ms 900] [--offset-ms 1700] [--out results.json]`
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join } from "node:path";
import {
  createInitialVadState,
  DEFAULT_VAD_CONFIG,
  vadFlush,
  vadStep,
  type VadSegment,
  type VadState,
} from "../../packages/overlay-core/src/vad";
import { readWav16, type SegmentIndexEntry } from "./segment";
import { transcribeSamples } from "./sherpa-ws-client";

const CHANNELS = ["mic", "system"] as const;
type Channel = (typeof CHANNELS)[number];
type Schedule = "overlap" | "turns";
type Mode = "off" | "on";

const [dir] = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
};
if (!dir || dir.startsWith("--")) {
  console.error("usage: bun tools/stt-bench/contention-probe.ts <segments-dir> [--url ws://…]");
  process.exit(2);
}
const url = flag("--url", "ws://127.0.0.1:18200");
const scheduleFlag = flag("--schedule", "both");
const previewsFlag = flag("--previews", "both");
const runs = Number(flag("--runs", "3"));
const intervalMs = Number(flag("--interval-ms", "600"));
const restMultiplier = Number(flag("--rest", "2"));
const minOpenMs = Number(flag("--min-open-ms", "600"));
const timeoutMs = Number(flag("--timeout-ms", "2000"));
const gapMs = Number(flag("--gap-ms", "900"));
const offsetMs = Number(flag("--offset-ms", "1700"));
const outPath = flag("--out", "");

// A typo must not run one thing and report it under another name.
const invalid = [
  ["--schedule", ["both", "overlap", "turns"].includes(scheduleFlag)],
  ["--previews", ["both", "off", "on"].includes(previewsFlag)],
  ["--runs", Number.isInteger(runs) && runs > 0],
  [
    "a time (a number, 0 or more)",
    [restMultiplier, minOpenMs, gapMs, offsetMs].every((n) => Number.isFinite(n) && n >= 0),
  ],
  [
    "--interval-ms or --timeout-ms (above 0)",
    [intervalMs, timeoutMs].every((n) => Number.isFinite(n) && n > 0),
  ],
].filter(([, ok]) => !ok);
if (invalid.length > 0) {
  console.error(`invalid ${invalid.map(([name]) => name).join(", ")}`);
  process.exit(2);
}

const frameMs = DEFAULT_VAD_CONFIG.frameDurationMs;

interface Job {
  channel: Channel;
  /** The number of the final this audio belongs to, counted per channel. */
  sequence: number;
  /** When the app would submit it, in ms from the start of the run. */
  atMs: number;
  startedAt: number;
  closedAt: number;
  samples: Float32Array;
}

type TimelineEvent = Job & { kind: "final" | "preview" };

function concat(frames: Float32Array[]): Float32Array {
  const out = new Float32Array(frames.reduce((total, f) => total + f.length, 0));
  let at = 0;
  for (const frame of frames) {
    out.set(frame, at);
    at += frame.length;
  }
  return out;
}

const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as {
  segments: SegmentIndexEntry[];
};
let sampleRate = 0;
const clips = index.segments.map((segment) => {
  const wav = readWav16(join(dir, segment.file));
  sampleRate = wav.sampleRate;
  return wav.samples;
});

/** One continuous audio stream per channel: the clips, separated by silence. */
function composeStreams(schedule: Schedule): Record<Channel, Float32Array> {
  const samplesFor = (ms: number): number => Math.round((ms / 1000) * sampleRate);
  const placed: Record<Channel, { at: number; clip: Float32Array }[]> = { mic: [], system: [] };
  const end: Record<Channel, number> = { mic: 0, system: samplesFor(offsetMs) };
  let turnEnd = 0;
  clips.forEach((clip, i) => {
    const channel = CHANNELS[i % 2]!;
    const at = schedule === "overlap" ? end[channel] : turnEnd;
    placed[channel].push({ at, clip });
    end[channel] = at + clip.length + samplesFor(gapMs);
    turnEnd = at + clip.length + samplesFor(gapMs);
  });
  const stream = (channel: Channel): Float32Array => {
    const last = placed[channel].at(-1);
    // A trailing second of silence, so the last segment closes by itself.
    const length = last ? last.at + last.clip.length + samplesFor(1000) : 0;
    const out = new Float32Array(length);
    for (const { at, clip } of placed[channel]) out.set(clip, at);
    return out;
  };
  return { mic: stream("mic"), system: stream("system") };
}

/** Runs the app's VAD over one channel and records what the capture engine would send, and when. */
function channelTimeline(channel: Channel, stream: Float32Array): TimelineEvent[] {
  const frameSamples = (sampleRate * frameMs) / 1000;
  const events: TimelineEvent[] = [];
  let state: VadState = createInitialVadState();
  let sequence = 0;
  let previewAt = Number.NEGATIVE_INFINITY;
  let previewEndFrame = -1;

  const final = (segment: VadSegment, atMs: number): void => {
    events.push({
      kind: "final",
      channel,
      sequence,
      atMs,
      startedAt: segment.startTimeMs,
      closedAt: segment.endTimeMs,
      samples: concat(segment.frames),
    });
    sequence += 1;
  };

  const count = Math.floor(stream.length / frameSamples);
  for (let i = 0; i < count; i += 1) {
    const atMs = (i + 1) * frameMs;
    const step = vadStep(state, {
      index: i,
      samples: stream.subarray(i * frameSamples, (i + 1) * frameSamples),
    });
    state = step.state;
    if (step.completedSegment) final(step.completedSegment, atMs);

    // The open segment without its trailing silence, and only while it holds speech.
    if (state.mode !== "speech" || !state.segment) continue;
    const open = state.segment.frames.length - state.consecutiveSilenceFrames;
    if (open <= 0 || open * frameMs < minOpenMs) continue;
    const frames = state.segment.frames.slice(0, open);
    const endFrame = frames.at(-1)!.index;
    if (atMs - previewAt < intervalMs || endFrame <= previewEndFrame) continue;
    previewAt = atMs;
    previewEndFrame = endFrame;
    events.push({
      kind: "preview",
      channel,
      sequence,
      atMs,
      startedAt: frames[0]!.index * frameMs,
      closedAt: (endFrame + 1) * frameMs,
      samples: concat(frames.map((entry) => entry.samples)),
    });
  }
  const tail = vadFlush(state, count - 1);
  if (tail.completedSegment) final(tail.completedSegment, count * frameMs);
  return events;
}

function buildTimeline(schedule: Schedule): TimelineEvent[] {
  const streams = composeStreams(schedule);
  return CHANNELS.flatMap((channel) => channelTimeline(channel, streams[channel])).sort(
    (a, b) => a.atMs - b.atMs,
  );
}

interface FinalRecord {
  key: string;
  audioMs: number;
  waitMs: number;
  decodeMs: number;
  duringPreview: boolean;
  text: string;
}

interface RunRecord {
  schedule: Schedule;
  mode: Mode;
  run: number;
  startedAt: string;
  loadStart: number;
  loadEnd: number;
  durationMs: number;
  finals: FinalRecord[];
  previews: {
    sent: number;
    run: number;
    /** A newer preview of the same channel took the slot before this one started. */
    replaced: number;
    /** Its segment closed before it could start. */
    stale: number;
    timedOut: number;
    failed: number;
    disabled: boolean;
    decodeMs: number[];
  };
}

const sleepUntil = async (at: number): Promise<void> => {
  const wait = at - performance.now();
  if (wait > 0) await Bun.sleep(wait);
};

async function play(timeline: TimelineEvent[], schedule: Schedule, mode: Mode, run: number) {
  const record: RunRecord = {
    schedule,
    mode,
    run,
    startedAt: new Date().toISOString(),
    loadStart: loadavg()[0]!,
    loadEnd: 0,
    durationMs: 0,
    finals: [],
    previews: {
      sent: 0,
      run: 0,
      replaced: 0,
      stale: 0,
      timedOut: 0,
      failed: 0,
      disabled: false,
      decodeMs: [],
    },
  };
  const queue: (Job & { submittedAt: number })[] = [];
  const slots: Partial<Record<Channel, Job>> = {};
  let finalInFlight = false;
  let previewInFlight = false;
  let lastPreviewChannel: Channel = "system";
  let restUntil = 0;
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  let consecutiveFailures = 0;
  let idle: (() => void) | null = null;

  const settleIdle = (): void => {
    if (!finalInFlight && !previewInFlight && queue.length === 0) idle?.();
  };

  const nextFinal = () => {
    const head = queue[0];
    if (head?.channel === "mic") {
      const overlapping = queue.findIndex(
        (job) => job.channel === "system" && job.startedAt < head.closedAt,
      );
      if (overlapping > 0) return queue.splice(overlapping, 1)[0];
    }
    return queue.shift();
  };

  const pumpFinals = async (): Promise<void> => {
    if (finalInFlight) return;
    const job = nextFinal();
    if (!job) return;
    finalInFlight = true;
    const duringPreview = previewInFlight;
    const startedAt = performance.now();
    const result = await transcribeSamples(job.samples, sampleRate, { url }).catch((error) => {
      // A run with a missing final has nothing to compare: stop, keeping the `.partial` file.
      console.error(`final ${job.channel}:${job.sequence} failed: ${error}`);
      process.exit(1);
    });
    const doneAt = performance.now();
    record.finals.push({
      key: `${job.channel}:${job.sequence}`,
      audioMs: Math.round((job.samples.length / sampleRate) * 1000),
      waitMs: doneAt - job.submittedAt,
      decodeMs: doneAt - startedAt,
      duringPreview,
      text: result.text,
    });
    finalInFlight = false;
    void pumpFinals();
    pumpPreviews();
    settleIdle();
  };

  const pumpPreviews = (): void => {
    if (record.previews.disabled || previewInFlight || finalInFlight || queue.length > 0) return;
    const other: Channel = lastPreviewChannel === "mic" ? "system" : "mic";
    const channel = slots[other] ? other : lastPreviewChannel;
    const job = slots[channel];
    if (!job) return;
    const rest = restUntil - performance.now();
    if (rest > 0) {
      restTimer ??= setTimeout(() => {
        restTimer = null;
        pumpPreviews();
      }, rest);
      return;
    }
    delete slots[channel];
    lastPreviewChannel = channel;
    void decodePreview(job);
  };

  const decodePreview = async (job: Job): Promise<void> => {
    previewInFlight = true;
    record.previews.run += 1;
    const startedAt = performance.now();
    try {
      await transcribeSamples(job.samples, sampleRate, { url, timeoutMs });
      consecutiveFailures = 0;
    } catch (error) {
      if (error instanceof Error && error.message.includes("timed out")) {
        record.previews.timedOut += 1;
      } else record.previews.failed += 1;
      consecutiveFailures += 1;
      if (consecutiveFailures >= 2) {
        record.previews.disabled = true;
        for (const channel of CHANNELS) delete slots[channel];
      }
    }
    const decodeMs = performance.now() - startedAt;
    record.previews.decodeMs.push(decodeMs);
    restUntil = performance.now() + restMultiplier * decodeMs;
    previewInFlight = false;
    pumpPreviews();
    settleIdle();
  };

  const t0 = performance.now() + 50;
  for (const event of timeline) {
    if (event.kind === "preview" && mode === "off") continue;
    await sleepUntil(t0 + event.atMs);
    const { kind, ...job } = event;
    if (kind === "final") {
      const pending = slots[job.channel];
      if (pending && pending.sequence <= job.sequence) {
        delete slots[job.channel];
        record.previews.stale += 1;
      }
      queue.push({ ...job, submittedAt: performance.now() });
      void pumpFinals();
    } else if (!record.previews.disabled) {
      record.previews.sent += 1;
      if (slots[job.channel]) record.previews.replaced += 1;
      slots[job.channel] = job;
      pumpPreviews();
    }
  }
  await new Promise<void>((resolve) => {
    idle = resolve;
    settleIdle();
  });
  if (restTimer) clearTimeout(restTimer);
  record.durationMs = Math.round(performance.now() - t0);
  record.loadEnd = loadavg()[0]!;
  return record;
}

/** Nearest-rank percentile. */
function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!;
}
const ms = (value: number): number => Math.round(value);

function summarize(records: RunRecord[]) {
  const finals = records.flatMap((r) => r.finals);
  const waits = finals.map((f) => f.waitMs);
  const decodes = finals.map((f) => f.decodeMs);
  const previewDecodes = records.flatMap((r) => r.previews.decodeMs);
  const sum = (pick: (r: RunRecord) => number): number =>
    records.reduce((total, r) => total + pick(r), 0);
  return {
    runs: records.length,
    finalsPerRun: records.map((r) => r.finals.length),
    finalWaitMs: {
      p50: ms(percentile(waits, 0.5)),
      p95: ms(percentile(waits, 0.95)),
      max: ms(Math.max(...waits)),
      p95PerRun: records.map((r) =>
        ms(
          percentile(
            r.finals.map((f) => f.waitMs),
            0.95,
          ),
        ),
      ),
    },
    finalDecodeMs: { p50: ms(percentile(decodes, 0.5)), p95: ms(percentile(decodes, 0.95)) },
    previews: {
      sent: sum((r) => r.previews.sent),
      run: sum((r) => r.previews.run),
      replaced: sum((r) => r.previews.replaced),
      stale: sum((r) => r.previews.stale),
      timedOut: sum((r) => r.previews.timedOut),
      failed: sum((r) => r.previews.failed),
      disabledRuns: records.filter((r) => r.previews.disabled).length,
      decodeMs: {
        p50: ms(percentile(previewDecodes, 0.5)),
        p95: ms(percentile(previewDecodes, 0.95)),
      },
    },
    finalsStartedDuringPreview: Number(
      (finals.filter((f) => f.duringPreview).length / Math.max(1, finals.length)).toFixed(3),
    ),
    load1m: {
      min: Number(Math.min(...records.flatMap((r) => [r.loadStart, r.loadEnd])).toFixed(2)),
      max: Number(Math.max(...records.flatMap((r) => [r.loadStart, r.loadEnd])).toFixed(2)),
    },
  };
}

const schedules: Schedule[] =
  scheduleFlag === "both" ? ["overlap", "turns"] : [scheduleFlag as Schedule];
const modes: Mode[] = previewsFlag === "both" ? ["off", "on"] : [previewsFlag as Mode];
const timelines = new Map(schedules.map((schedule) => [schedule, buildTimeline(schedule)]));

// Warm-up, discarded: the first decodes of a fresh server are not representative.
const warmup = timelines
  .get(schedules[0]!)!
  .filter((event) => event.kind === "final")
  .slice(0, 8);
for (const job of warmup) await transcribeSamples(job.samples, sampleRate, { url });
for (let i = 0; i + 1 < warmup.length; i += 2) {
  await Promise.all(
    [warmup[i]!, warmup[i + 1]!].map((job) => transcribeSamples(job.samples, sampleRate, { url })),
  );
}

/** Per-final timings without the text: numbers are all a later reading needs. */
const withoutText = (all: RunRecord[]) =>
  all.map((r) => ({ ...r, finals: r.finals.map(({ text: _text, ...numbers }) => numbers) }));

const records: RunRecord[] = [];
for (let run = 1; run <= runs; run += 1) {
  for (const schedule of schedules) {
    // Order alternates between runs, so a drift in machine load does not favour one mode.
    for (const mode of run % 2 === 1 ? modes : [...modes].reverse()) {
      const record = await play(timelines.get(schedule)!, schedule, mode, run);
      records.push(record);
      // A final that fails ends the process: keep what the earlier runs measured.
      if (outPath) writeFileSync(`${outPath}.partial`, `${JSON.stringify(withoutText(records))}\n`);
      console.error(
        `run ${run} ${schedule} previews=${mode}: ${record.finals.length} finals, ` +
          `wait p95 ${ms(
            percentile(
              record.finals.map((f) => f.waitMs),
              0.95,
            ),
          )} ms, ` +
          `${record.previews.run} previews, load ${record.loadEnd.toFixed(2)}`,
      );
    }
  }
}

const summary = schedules.map((schedule) => {
  const of = (mode: Mode) => records.filter((r) => r.schedule === schedule && r.mode === mode);
  // Every final of every run against the first run's, which is the previews-off one when both ran.
  const all = records.filter((r) => r.schedule === schedule);
  const reference = new Map(all[0]!.finals.map((f) => [f.key, f.text]));
  const textMismatches = (mode: Mode): number =>
    of(mode)
      .flatMap((r) => r.finals)
      .filter((f) => reference.get(f.key) !== f.text).length;

  const result: Record<string, unknown> = { schedule };
  for (const mode of modes) {
    result[mode] = { ...summarize(of(mode)), textMismatches: textMismatches(mode) };
  }
  if (modes.length === 2) {
    const off = summarize(of("off")).finalWaitMs;
    const on = summarize(of("on")).finalWaitMs;
    // The same final in the same run number, previews on minus off.
    const deltas = of("on").flatMap((r) => {
      const twin = of("off").find((o) => o.run === r.run)!;
      const waits = new Map(twin.finals.map((f) => [f.key, f.waitMs]));
      return r.finals.map((f) => ({
        collided: f.duringPreview,
        delta: f.waitMs - waits.get(f.key)!,
      }));
    });
    // Split by whether a preview was running when the final started: previews
    // can also make the other finals faster (a busier engine), which would hide
    // the cost of a collision inside the overall difference.
    const spread = (rows: typeof deltas) => {
      const values = rows.map((row) => row.delta);
      return {
        n: values.length,
        p50: ms(percentile(values, 0.5)),
        p95: ms(percentile(values, 0.95)),
        max: ms(percentile(values, 1)),
      };
    };
    result["addedFinalWaitMs"] = {
      p50: on.p50 - off.p50,
      p95: on.p95 - off.p95,
      max: on.max - off.max,
      p95PerRun: on.p95PerRun.map((value, i) => value - off.p95PerRun[i]!),
      perFinalDelta: {
        all: spread(deltas),
        collided: spread(deltas.filter((row) => row.collided)),
        clear: spread(deltas.filter((row) => !row.collided)),
      },
    };
  }
  return result;
});

const report = {
  settings: {
    url,
    runs,
    intervalMs,
    restMultiplier,
    minOpenMs,
    timeoutMs,
    gapMs,
    offsetMs,
    clips: clips.length,
    finalAudioMs: schedules.map((schedule) => {
      const lengths = timelines
        .get(schedule)!
        .filter((event) => event.kind === "final")
        .map((event) => (event.samples.length / sampleRate) * 1000);
      return {
        schedule,
        finals: lengths.length,
        p50: ms(percentile(lengths, 0.5)),
        max: ms(Math.max(...lengths)),
      };
    }),
  },
  summary,
};
console.log(JSON.stringify(report, null, 2));
if (outPath) {
  // Per-final timings without the text: numbers are all a later reading needs.
  writeFileSync(outPath, `${JSON.stringify({ ...report, records: withoutText(records) })}\n`);
}
