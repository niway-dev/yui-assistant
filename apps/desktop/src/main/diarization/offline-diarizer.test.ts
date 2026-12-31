import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { diarizationModelPath } from "./diarization-download";
import {
  DIARIZATION_CLUSTER_THRESHOLDS,
  diarizationTimeoutMs,
  offlineDiarizerArgs,
  parseSherpaDiarizationOutput,
  runOfflineDiarizer,
} from "./offline-diarizer";
import { engineRecordPath } from "../transcription/engine-record";
import { sherpaLibraryPath } from "../transcription/sherpa-process";

let userData: string;

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), "offline-diarizer-"));
});

afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

describe("offlineDiarizerArgs", () => {
  const base = {
    segmentationModel: "/models/seg.onnx",
    embeddingModel: "/models/emb.onnx",
    wavPath: "/tmp/track.wav",
  };

  it("uses the verified v1.13.8 pyannote and embedding flags with channel thresholds", () => {
    expect(offlineDiarizerArgs({ ...base, channel: "me", numSpeakers: null })).toEqual([
      "--segmentation.pyannote-model=/models/seg.onnx",
      "--embedding.model=/models/emb.onnx",
      `--clustering.cluster-threshold=${DIARIZATION_CLUSTER_THRESHOLDS.me}`,
      "/tmp/track.wav",
    ]);
    expect(offlineDiarizerArgs({ ...base, channel: "them", numSpeakers: undefined })).toEqual([
      "--segmentation.pyannote-model=/models/seg.onnx",
      "--embedding.model=/models/emb.onnx",
      "--clustering.cluster-threshold=0.55",
      "/tmp/track.wav",
    ]);
    const all = offlineDiarizerArgs({ ...base, channel: "them", numSpeakers: 3 });
    expect(all).toContain("--clustering.num-clusters=3");
    expect(all.join(" ")).not.toContain("--clustering.threshold");
  });
});

describe("diarizationTimeoutMs", () => {
  it("clamps between 30 s and 120 s at 45 s per audio hour", () => {
    expect(diarizationTimeoutMs(0)).toBe(30_000);
    expect(diarizationTimeoutMs(3_600_000)).toBe(45_000);
    expect(diarizationTimeoutMs(20 * 3_600_000)).toBe(120_000);
  });
});

describe("runOfflineDiarizer", () => {
  it("passes the exact flags and DYLD_LIBRARY_PATH and parses stdout spans", async () => {
    const out = join(userData, "invocation.txt");
    const script = [
      `printf '%s\\n' "$@" > '${out}'`,
      `printf '%s\\n' "$DYLD_LIBRARY_PATH" >> '${out}'`,
      "printf '0.000 -- 1.250 speaker_00\\n1.250 -- 2.500 speaker_01\\n'",
    ].join("; ");
    const spans = await runOfflineDiarizer(
      { userData, command: { file: "/bin/sh", argsPrefix: ["-c", script, "sh"] } },
      { wavPath: "/tmp/track.wav", channel: "them", durationMs: 1_000 },
    );
    expect(spans).toEqual([
      { startMs: 0, endMs: 1250, clusterId: 0 },
      { startMs: 1250, endMs: 2500, clusterId: 1 },
    ]);
    const lines = readFileSync(out, "utf8").trim().split("\n");
    expect(lines[0]).toBe(
      `--segmentation.pyannote-model=${diarizationModelPath(userData, "segmentation")}`,
    );
    expect(lines[1]).toBe(`--embedding.model=${diarizationModelPath(userData, "embedding")}`);
    expect(lines[2]).toBe("--clustering.cluster-threshold=0.55");
    expect(lines[3]).toBe("/tmp/track.wav");
    expect(lines[4]).toBe(sherpaLibraryPath(userData));
    expect(existsSync(engineRecordPath(userData, "sherpa-diarization"))).toBe(false);
  });

  it("uses --clustering.num-clusters when a speaker count hint is given", async () => {
    const out = join(userData, "args.txt");
    const script = `printf '%s\\n' "$@" > '${out}'`;
    await runOfflineDiarizer(
      { userData, command: { file: "/bin/sh", argsPrefix: ["-c", script, "sh"] } },
      { wavPath: "/tmp/track.wav", channel: "me", durationMs: 1_000, numSpeakers: 4 },
    );
    const args = readFileSync(out, "utf8").trim().split("\n");
    expect(args[2]).toBe("--clustering.num-clusters=4");
  });

  it("writes the orphan record while running (port 0) and removes it on exit", async () => {
    const script = "sleep 0.2; printf '0.000 -- 1.000 speaker_00\\n'";
    const promise = runOfflineDiarizer(
      { userData, command: { file: "/bin/sh", argsPrefix: ["-c", script, "sh"] } },
      {
        wavPath: "/tmp/track.wav",
        channel: "them",
        durationMs: 1_000,
        engineRunId: "run-1",
      },
    );
    const recordPath = engineRecordPath(userData, "sherpa-diarization");
    await vi.waitFor(() => expect(existsSync(recordPath)).toBe(true));
    expect(JSON.parse(readFileSync(recordPath, "utf8"))).toMatchObject({
      port: 0,
      engineRunId: "run-1",
      binaryPath: "/bin/sh",
      ownerPid: process.pid,
    });
    await expect(promise).resolves.toEqual([{ startMs: 0, endMs: 1000, clusterId: 0 }]);
    await vi.waitFor(() => expect(existsSync(recordPath)).toBe(false));
  });

  it("times out a stuck child and rejects with TimeoutError", async () => {
    const started = Date.now();
    await expect(
      runOfflineDiarizer(
        { userData, command: { file: "/bin/sh", argsPrefix: ["-c", "exec sleep 5", "sh"] } },
        { wavPath: "/tmp/track.wav", channel: "them", durationMs: 0, timeoutMs: 40 },
      ),
    ).rejects.toMatchObject({ name: "TimeoutError" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("sends SIGKILL after the grace period when the child ignores SIGTERM", async () => {
    const started = Date.now();
    await expect(
      runOfflineDiarizer(
        {
          userData,
          killGraceMs: 40,
          command: {
            file: "/bin/sh",
            argsPrefix: ["-c", "trap '' TERM; while :; do :; done", "sh"],
          },
        },
        { wavPath: "/tmp/track.wav", channel: "them", durationMs: 0, timeoutMs: 30 },
      ),
    ).rejects.toMatchObject({ name: "TimeoutError" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("aborts the running child and rejects with AbortError", async () => {
    const controller = new AbortController();
    const promise = runOfflineDiarizer(
      { userData, command: { file: "/bin/sh", argsPrefix: ["-c", "exec sleep 5", "sh"] } },
      {
        wavPath: "/tmp/track.wav",
        channel: "them",
        durationMs: 1_000,
        signal: controller.signal,
      },
    );
    const recordPath = engineRecordPath(userData, "sherpa-diarization");
    await vi.waitFor(() => expect(existsSync(recordPath)).toBe(true));
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(existsSync(recordPath)).toBe(false));
  });

  it("rejects a spawn failure and a non-zero exit with stderr text", async () => {
    await expect(
      runOfflineDiarizer(
        { userData, command: { file: join(userData, "missing-binary"), argsPrefix: [] } },
        { wavPath: "/tmp/track.wav", channel: "them", durationMs: 0 },
      ),
    ).rejects.toThrow(/could not start/);

    await expect(
      runOfflineDiarizer(
        {
          userData,
          command: {
            file: "/bin/sh",
            argsPrefix: ["-c", "echo 'bad model' >&2; exit 7", "sh"],
          },
        },
        { wavPath: "/tmp/track.wav", channel: "them", durationMs: 0 },
      ),
    ).rejects.toThrow(/exited with 7: bad model/);
  });

  it("re-exports the pure parser", () => {
    expect(parseSherpaDiarizationOutput("0.000 -- 0.500 speaker_00\n")).toEqual([
      { startMs: 0, endMs: 500, clusterId: 0 },
    ]);
  });
});
