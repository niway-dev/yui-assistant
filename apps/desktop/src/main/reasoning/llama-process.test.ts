import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupOrphanedLlamaServer, llamaRecordPath, startLlamaServer } from "./llama-process";

// The fake executable stands in for llama-server: same flags, a /health that
// is 503 until it "loads". No test here needs the real binary or a model file.
const FIXTURE = join(__dirname, "__fixtures__", "fake-llama-server.cjs");

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "llama-process-"));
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

describe("startLlamaServer", () => {
  it("resolves only once /health returns 200, exposes baseUrl, and writes the record file", async () => {
    const handle = await startLlamaServer({ ...base(), pollIntervalMs: 20 });
    try {
      const health = await fetch(`${handle.baseUrl}/health`);
      expect(health.status).toBe(200);
      // Read it rather than walking away: `handle.stop()` below kills the
      // child, and an unread body would be reclaimed mid-flight.
      await health.text();
      const record = JSON.parse(await readFile(llamaRecordPath(userData), "utf8"));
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

  // Same regression whisper-process.ts guards against (CI, 2026-09-07): an
  // unread readiness-probe body keeps undici's stream open, and a chunk
  // arriving after the socket is reclaimed throws `ERR_INVALID_STATE` with no
  // owner to catch it. Every probe must release its body, whatever the
  // status says — this is the one piece of whisper-process.ts's logic copied
  // verbatim rather than re-derived, because getting it wrong is silent
  // until minutes later in an unrelated test.
  it("releases each readiness response body, on the 503 probes and on the 200", async () => {
    const released: boolean[] = [];
    const trackedResponse = (status: number): Response => {
      const index = released.push(false) - 1;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"status":"x"}'));
          },
          cancel() {
            released[index] = true;
          },
        }),
        { status },
      );
    };
    let call = 0;
    const fetchImpl = (async () =>
      trackedResponse(++call < 3 ? 503 : 200)) as unknown as typeof fetch;

    const handle = await startLlamaServer({ ...base(), pollIntervalMs: 20, fetchImpl });
    try {
      expect(call).toBe(3);
      expect(released).toEqual([true, true, true]);
    } finally {
      await handle.stop();
    }
  });

  it("stop() terminates the child and removes the record", async () => {
    const handle = await startLlamaServer({ ...base(), pollIntervalMs: 20 });
    await handle.stop();
    await expect(handle.exited).resolves.toBeUndefined();
    await expect(readFile(llamaRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("cancels model loading and reaps the child before rejecting", async () => {
    const controller = new AbortController();
    let pid = 0;
    const fetchImpl = (async () => {
      pid = JSON.parse(await readFile(llamaRecordPath(userData), "utf8")).pid;
      controller.abort(new Error("loading cancelled"));
      return new Response("loading", { status: 503 });
    }) as typeof fetch;
    await expect(
      startLlamaServer({ ...base(), pollIntervalMs: 20, fetchImpl, signal: controller.signal }),
    ).rejects.toThrow("loading cancelled");
    expect(pid).toBeGreaterThan(0);
    expect(() => process.kill(pid, 0)).toThrow();
    await expect(readFile(llamaRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("gives up after readinessTimeoutMs with the stderr tail and kills the child", async () => {
    process.env.FAKE_LOADING_MS = "5000";
    try {
      await expect(
        startLlamaServer({ ...base(), readinessTimeoutMs: 300, pollIntervalMs: 20 }),
      ).rejects.toThrow(/not ready after 300 ms/);
    } finally {
      delete process.env.FAKE_LOADING_MS;
    }
  });

  it("rejects when the child exits before becoming ready", async () => {
    await expect(
      startLlamaServer({
        ...base(),
        // `--` ends node's own option parsing, so the llama flags appended
        // after it are script arguments rather than "bad option: -m".
        command: { file: process.execPath, argsPrefix: ["-e", "process.exit(3)", "--"] },
        pollIntervalMs: 20,
      }),
    ).rejects.toThrow(/exited with code 3/);
  });

  it("reports a spawn failure through the rejection instead of crashing the process", async () => {
    // `ChildProcess` emits "error" asynchronously when the process cannot be
    // spawned and never emits "exit"; with no listener that emit becomes an
    // uncaughtException in the main process. The sentinel below both detects
    // one and keeps it from killing this worker.
    const crashes: unknown[] = [];
    const sentinel = (error: unknown): void => {
      crashes.push(error);
    };
    process.on("uncaughtException", sentinel);
    try {
      await expect(
        startLlamaServer({
          ...base(),
          command: { file: join(userData, "does-not-exist"), argsPrefix: [] },
          pollIntervalMs: 20,
        }),
      ).rejects.toThrow(/spawn failed/);
      // Give any stray emit the tick it would have arrived on.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(crashes).toEqual([]);
      await expect(readFile(llamaRecordPath(userData), "utf8")).rejects.toThrow();
    } finally {
      process.off("uncaughtException", sentinel);
    }
  });

  // Regression for the previous task's review: the real binary does not open
  // the port at all until the model has finished loading, so "not ready"
  // surfaces as a genuine connection refused rather than a 503 on an
  // already-open port. This was previously only argued by symmetry with the
  // caught-fetch-error branch; this fixture reproduces the real shape by
  // deferring the fake server's own `listen()` call.
  // Regression for THIS task's own review: the test above previously
  // asserted only that startLlamaServer resolved with a 200 — true of a
  // server that was never delayed at all, so stripping FAKE_DELAY_LISTEN_MS
  // from the fixture still passed. Pinned two ways below: a wrapped
  // fetchImpl counts every rejected probe (a real connection refused), and
  // the elapsed time is bounded below by the delay itself — neither can be
  // satisfied by a fixture whose port opens immediately.
  it("polls through a real connection-refused before the port opens, then succeeds once it does", async () => {
    // FAKE_LOADING_MS: "0" isolates the connection-refused window from the
    // separate 503-while-loading window covered by the tests above — this
    // one is only about the port not existing yet.
    process.env.FAKE_DELAY_LISTEN_MS = "150";
    process.env.FAKE_LOADING_MS = "0";
    let rejectedProbes = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      try {
        return await fetch(input, init);
      } catch (error) {
        rejectedProbes++;
        throw error;
      }
    };
    const startedAt = Date.now();
    try {
      const handle = await startLlamaServer({
        ...base(),
        readinessTimeoutMs: 5_000,
        pollIntervalMs: 20,
        fetchImpl,
      });
      try {
        const elapsedMs = Date.now() - startedAt;
        const health = await fetch(`${handle.baseUrl}/health`);
        expect(health.status).toBe(200);
        await health.text();
        // The fixture's own listen() was deferred 150ms — readiness cannot
        // have resolved before that without a real refused connection
        // having been polled through in the meantime.
        expect(elapsedMs).toBeGreaterThanOrEqual(150);
        expect(rejectedProbes).toBeGreaterThan(0);
      } finally {
        await handle.stop();
      }
    } finally {
      delete process.env.FAKE_DELAY_LISTEN_MS;
      delete process.env.FAKE_LOADING_MS;
    }
  });

  // The single most fragile line of the Qwen3.5 tiers change: without
  // `--reasoning off`, a thinking model spends its whole budget in hidden
  // reasoning and streams back an empty answer (see the comment above
  // llamaArgs in llama-process.ts). A future "clean up flags" edit could
  // drop it silently unless a test pins the exact spawn argv.
  it("spawns llama-server with --reasoning off, --no-webui, and -c <contextSize>", async () => {
    const handle = await startLlamaServer({ ...base(), pollIntervalMs: 20, contextSize: 8192 });
    try {
      const response = await fetch(`${handle.baseUrl}/argv`);
      const argv: string[] = await response.json();
      expect(argv).toEqual(expect.arrayContaining(["--reasoning", "off"]));
      expect(argv).toContain("--no-webui");
      const contextIndex = argv.indexOf("-c");
      expect(contextIndex).toBeGreaterThanOrEqual(0);
      expect(argv[contextIndex + 1]).toBe("8192");
    } finally {
      await handle.stop();
    }
  });

  it("omits -c when contextSize is not given", async () => {
    const handle = await startLlamaServer({ ...base(), pollIntervalMs: 20 });
    try {
      const response = await fetch(`${handle.baseUrl}/argv`);
      const argv: string[] = await response.json();
      expect(argv).not.toContain("-c");
    } finally {
      await handle.stop();
    }
  });

  it("bounds each /health request so a child that never answers still hits the deadline", async () => {
    process.env.FAKE_HEALTH_HANG = "1";
    try {
      await expect(
        startLlamaServer({ ...base(), readinessTimeoutMs: 300, pollIntervalMs: 20 }),
      ).rejects.toThrow(/not ready after 300 ms/);
      await expect(readFile(llamaRecordPath(userData), "utf8")).rejects.toThrow();
    } finally {
      delete process.env.FAKE_HEALTH_HANG;
    }
  });
});

describe("cleanupOrphanedLlamaServer", () => {
  it("returns none without a record", async () => {
    expect(await cleanupOrphanedLlamaServer(userData)).toBe("none");
  });

  it("kills only when pid, executable, start time and port owner all match and the owner is gone", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    const record = {
      pid: 4242,
      port: 5555,
      binaryPath: "/x/llama-server",
      engineRunId: "old",
      spawnedAt: 1,
      ownerPid: 999999,
      ownerStartTime: "Mon",
      childStartTime: "Tue",
    };
    await writeFile(llamaRecordPath(userData), JSON.stringify(record));
    const kill = vi.fn(() => true);
    const deps = {
      isAlive: (pid: number) => pid === 4242,
      psCommand: async (pid: number) =>
        pid === 4242 ? "/x/llama-server -m model --port 5555" : null,
      psStartTime: async (pid: number) => (pid === 4242 ? "Tue" : null),
      listeningPid: async (port: number) => (port === 5555 ? 4242 : null),
      kill,
    };
    expect(await cleanupOrphanedLlamaServer(userData, deps)).toBe("killed");
    expect(kill).toHaveBeenCalledWith(4242, "SIGTERM");
    await expect(readFile(llamaRecordPath(userData), "utf8")).rejects.toThrow();
  });

  it("keeps a newer run's record when one is written while the identity checks run", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    const old = {
      pid: 4242,
      port: 5555,
      binaryPath: "/x/llama-server",
      engineRunId: "old",
      spawnedAt: 1,
      ownerPid: 999999,
      ownerStartTime: "Mon",
      childStartTime: "Tue",
    };
    await writeFile(llamaRecordPath(userData), JSON.stringify(old));
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedLlamaServer(userData, {
      isAlive: (pid: number) => pid === 4242,
      // A concurrently starting instance takes the file over mid-check.
      psCommand: async () => {
        await writeFile(
          llamaRecordPath(userData),
          JSON.stringify({ ...old, engineRunId: "new", pid: 5151 }),
        );
        return "/x/llama-server -m model --port 5555";
      },
      psStartTime: async (pid: number) => (pid === 4242 ? "Tue" : null),
      listeningPid: async () => 4242,
      kill,
    });
    expect(result).toBe("killed");
    expect(kill).toHaveBeenCalledWith(4242, "SIGTERM");
    const onDisk = JSON.parse(await readFile(llamaRecordPath(userData), "utf8"));
    expect(onDisk).toMatchObject({ engineRunId: "new", pid: 5151 });
  });

  it("refuses when the start time differs (pid reused) and keeps the record for diagnosis", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(
      llamaRecordPath(userData),
      JSON.stringify({
        pid: 4242,
        port: 5555,
        binaryPath: "/x/llama-server",
        engineRunId: "old",
        spawnedAt: 1,
        ownerPid: 999999,
        ownerStartTime: "Mon",
        childStartTime: "Tue",
      }),
    );
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedLlamaServer(userData, {
      isAlive: () => true,
      psCommand: async () => "/x/llama-server",
      psStartTime: async () => "Wed",
      listeningPid: async () => 4242,
      kill,
    });
    expect(result).toBe("skipped");
    expect(kill).not.toHaveBeenCalled();
    await expect(readFile(llamaRecordPath(userData), "utf8")).resolves.toContain("4242");
  });

  it("refuses while the recorded owner process is still alive with the same start time", async () => {
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(userData, "runtimes"), { recursive: true });
    await writeFile(
      llamaRecordPath(userData),
      JSON.stringify({
        pid: 4242,
        port: 5555,
        binaryPath: "/x/llama-server",
        engineRunId: "old",
        spawnedAt: 1,
        ownerPid: 777,
        ownerStartTime: "Mon",
        childStartTime: "Tue",
      }),
    );
    const kill = vi.fn(() => true);
    const result = await cleanupOrphanedLlamaServer(userData, {
      isAlive: () => true,
      psCommand: async () => "/x/llama-server",
      psStartTime: async (pid) => (pid === 777 ? "Mon" : "Tue"),
      listeningPid: async () => 4242,
      kill,
    });
    expect(result).toBe("skipped");
  });
});
