import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanupOrphanedWhisperServer,
  startWhisperServer,
  whisperRecordPath,
} from "./whisper-process";

// The fake executable stands in for whisper-server: same flags, a /health that
// is 503 until it "loads". No test here needs the real binary or a model file.
const FIXTURE = join(__dirname, "__fixtures__", "fake-whisper-server.cjs");

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "whisper-process-"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

const base = () => ({
  binaryPath: FIXTURE,
  modelPath: "/dev/null",
  userData,
  engineRunId: "run-1",
  command: { file: process.execPath, argsPrefix: [FIXTURE] },
});

describe("startWhisperServer", () => {
  it("resolves only once /health returns 200, exposes baseUrl, and writes the record file", async () => {
    const handle = await startWhisperServer({ ...base(), pollIntervalMs: 20 });
    try {
      const health = await fetch(`${handle.baseUrl}/health`);
      expect(health.status).toBe(200);
      const record = JSON.parse(await readFile(whisperRecordPath(userData), "utf8"));
      expect(record).toMatchObject({
        pid: handle.pid,
        port: handle.port,
        binaryPath: FIXTURE,
        engineRunId: "run-1",
        ownerPid: process.pid,
      });
      // `ps -o lstart=` does not exist on Windows, where the start time is null.
      if (process.platform !== "win32") expect(typeof record.childStartTime).toBe("string");
    } finally {
      await handle.stop();
    }
  });

  it("stop() terminates the child and removes the record", async () => {
    const handle = await startWhisperServer({ ...base(), pollIntervalMs: 20 });
    await handle.stop();
    await expect(handle.exited).resolves.not.toBeUndefined();
    await expect(readFile(whisperRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("gives up after readinessTimeoutMs with the stderr tail and kills the child", async () => {
    process.env.FAKE_LOADING_MS = "5000";
    try {
      await expect(
        startWhisperServer({ ...base(), readinessTimeoutMs: 300, pollIntervalMs: 20 }),
      ).rejects.toThrow(/not ready after 300 ms/);
    } finally {
      delete process.env.FAKE_LOADING_MS;
    }
  });

  it("rejects when the child exits before becoming ready", async () => {
    await expect(
      startWhisperServer({
        ...base(),
        // `--` ends node's own option parsing, so the whisper flags appended
        // after it are script arguments rather than "bad option: -m".
        command: { file: process.execPath, argsPrefix: ["-e", "process.exit(3)", "--"] },
        pollIntervalMs: 20,
      }),
    ).rejects.toThrow(/exited with code 3/);
  });
});

describe("cleanupOrphanedWhisperServer", () => {
  it("returns none without a record", async () => {
    expect(await cleanupOrphanedWhisperServer(userData)).toBe("none");
  });

  it("kills only when pid, executable, start time and port owner all match and the owner is gone", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    const record = {
      pid: 4242,
      port: 5555,
      binaryPath: "/x/whisper-server",
      engineRunId: "old",
      spawnedAt: 1,
      ownerPid: 999999,
      ownerStartTime: "Mon",
      childStartTime: "Tue",
    };
    await writeFile(whisperRecordPath(userData), JSON.stringify(record));
    const kill = vi.fn(() => true);
    const deps = {
      isAlive: (pid: number) => pid === 4242,
      psCommand: async (pid: number) =>
        pid === 4242 ? "/x/whisper-server -m model --port 5555" : null,
      psStartTime: async (pid: number) => (pid === 4242 ? "Tue" : null),
      listeningPid: async (port: number) => (port === 5555 ? 4242 : null),
      kill,
    };
    expect(await cleanupOrphanedWhisperServer(userData, deps)).toBe("killed");
    expect(kill).toHaveBeenCalledWith(4242, "SIGTERM");
    await expect(readFile(whisperRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("refuses when the start time differs (pid reused) and keeps the record for diagnosis", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(
      whisperRecordPath(userData),
      JSON.stringify({
        pid: 4242,
        port: 5555,
        binaryPath: "/x/whisper-server",
        engineRunId: "old",
        spawnedAt: 1,
        ownerPid: 999999,
        ownerStartTime: "Mon",
        childStartTime: "Tue",
      }),
    );
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedWhisperServer(userData, {
      isAlive: () => true,
      psCommand: async () => "/x/whisper-server",
      psStartTime: async () => "Wed",
      listeningPid: async () => 4242,
      kill,
    });
    expect(result).toBe("skipped");
    expect(kill).not.toHaveBeenCalled();
    await expect(readFile(whisperRecordPath(userData), "utf8")).resolves.toContain("4242");
  });

  it("refuses while the recorded owner process is still alive with the same start time", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(
      whisperRecordPath(userData),
      JSON.stringify({
        pid: 4242,
        port: 5555,
        binaryPath: "/x/whisper-server",
        engineRunId: "old",
        spawnedAt: 1,
        ownerPid: 777,
        ownerStartTime: "Mon",
        childStartTime: "Tue",
      }),
    );
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedWhisperServer(userData, {
      isAlive: () => true,
      psCommand: async () => "/x/whisper-server",
      psStartTime: async (pid) => (pid === 777 ? "Mon" : "Tue"),
      listeningPid: async () => 4242,
      kill,
    });
    expect(result).toBe("skipped");
  });
});
