import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

/**
 * The lifecycle of the one `llama-server` child a reasoning run owns (spec
 * "local reasoning", §"llama-server lifecycle"). Deliberately mirrors
 * `transcription/whisper-process.ts` — same problem, same shape — rather
 * than importing it; see `task-2-report.md` for the measurement that led
 * here.
 *
 * Readiness is `GET /health` (200 ready, anything else — including a refused
 * connection — still loading), the same contract whisper-server uses. The
 * real binary (Homebrew llama.cpp 0.4.0 / build 10809, verified locally on
 * 2026-09-08) does not even open the port until the model has finished
 * loading, so "not ready" surfaces as a connection failure rather than a
 * 503 on an open port — the readiness loop below does not need to
 * distinguish the two, since both are simply "not 200 yet". That
 * discovery is real, measured against a real binary, and it is the actual
 * reason this file keeps its own readiness loop rather than calling into
 * `whisper-process.ts`'s.
 *
 * **Correction (I3, `final-review.md`):** an earlier version of this
 * comment attributed the *rest* of this file's duplication with
 * `whisper-process.ts` to that same readiness-profile discovery. That
 * overstates it — the discovery changed the readiness loop above, and
 * nothing else. `findFreePort`, `psStartTime`, `psCommand`, `listeningPid`,
 * `isAlive`, `readRecord`/`removeRecordOfRun`, `releaseBody`, `stop()`, and
 * `cleanupOrphanedLlamaServer`'s body are not runtime-specific by any
 * reading of what they do, and nothing about llama's readiness profile
 * argues against sharing them — they stayed duplicated (roughly 200 of this
 * file's 339 lines) because unifying two process-lifecycle modules is a
 * real refactor this block did not take on, not because there was a reason
 * not to. The only piece genuinely factored out is the
 * `runtimes/<name>/<version>/` path convention, in
 * `transcription/runtime-locator.ts` — see the "Phase 11 —
 * Local reasoning" entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--local-reasoning), where this is recorded as a named follow-up
 * rather than implied closed.
 */

const execFileAsync = promisify(execFile);

export interface LlamaServerHandle {
  readonly pid: number;
  readonly port: number;
  readonly baseUrl: string;
  readonly exited: Promise<void>;
  stop(): Promise<void>;
}

export interface StartLlamaServerOptions {
  signal?: AbortSignal;
  binaryPath: string;
  modelPath: string;
  userData: string;
  engineRunId: string;
  threads?: number;
  /** `-c`. Omitted (llama-server's own default: the size baked into the model) unless given. */
  contextSize?: number;
  readinessTimeoutMs?: number;
  pollIntervalMs?: number;
  killGraceMs?: number;
  /** Test seam: run `command.file` with `command.argsPrefix` before llama's own args (e.g. node + fixture script). */
  command?: { file: string; argsPrefix: string[] };
  fetchImpl?: typeof fetch;
  findFreePort?: () => Promise<number>;
  now?: () => number;
}

interface LlamaRecord {
  pid: number;
  port: number;
  binaryPath: string;
  engineRunId: string;
  spawnedAt: number;
  ownerPid: number;
  ownerStartTime: string | null;
  childStartTime: string | null;
}

export function llamaRecordPath(userData: string): string {
  return join(userData, "runtimes", "llama-server.json");
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** `ps -o lstart=` — the OS start time is the identity that survives PID reuse. `null` when the process is gone. */
async function psStartTime(pid: number): Promise<string | null> {
  try {
    return (await execFileAsync("ps", ["-o", "lstart=", "-p", String(pid)])).stdout.trim() || null;
  } catch {
    return null;
  }
}

async function psCommand(pid: number): Promise<string | null> {
  try {
    return (await execFileAsync("ps", ["-o", "command=", "-p", String(pid)])).stdout.trim() || null;
  } catch {
    return null;
  }
}

async function listeningPid(port: number): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
    const first = stdout.trim().split("\n")[0];
    return first ? Number(first) : null;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function readRecord(recordPath: string): Promise<LlamaRecord | null> {
  return readFile(recordPath, "utf8")
    .then((raw) => JSON.parse(raw) as LlamaRecord)
    .catch(() => null);
}

/**
 * Delete a record only if it still belongs to the run being cleaned up, so
 * old cleanup cannot remove a new run's record. Every decision to remove one
 * is separated from the removal by awaits (child shutdown, `ps`, `lsof`),
 * and a concurrently starting instance may have written its own record in
 * that window — so the file is re-read and matched before `rm`.
 */
async function removeRecordOfRun(
  recordPath: string,
  engineRunId: string,
  pid?: number,
): Promise<void> {
  const current = await readRecord(recordPath);
  if (current?.engineRunId !== engineRunId) return;
  if (pid !== undefined && current.pid !== pid) return;
  await rm(recordPath, { force: true });
}

export async function startLlamaServer(
  options: StartLlamaServerOptions,
): Promise<LlamaServerHandle> {
  options.signal?.throwIfAborted();
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const port = await (options.findFreePort ?? findFreePort)();
  const readinessTimeoutMs = options.readinessTimeoutMs ?? 60_000;
  const pollIntervalMs = options.pollIntervalMs ?? 250;
  const killGraceMs = options.killGraceMs ?? 3_000;
  const llamaArgs = [
    "-m",
    options.modelPath,
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "-t",
    String(options.threads ?? 4),
    // This process serves the app's own API calls only; the browser UI
    // llama-server would otherwise serve is neither needed nor wanted here.
    "--no-webui",
    // Thinking models (Qwen3.5) otherwise spend the whole budget in hidden
    // reasoning and return an empty answer; the app streams answers only.
    "--reasoning",
    "off",
    ...(options.contextSize !== undefined ? ["-c", String(options.contextSize)] : []),
  ];
  const file = options.command?.file ?? options.binaryPath;
  const args = [...(options.command?.argsPrefix ?? []), ...llamaArgs];

  const child = spawn(file, args, { stdio: ["ignore", "ignore", "pipe"] });
  const stderrTail: string[] = [];
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrTail.push(chunk.toString("utf8"));
    while (stderrTail.length > 20) stderrTail.shift();
  });
  const failure = (reason: string): Error =>
    new Error(`llama-process: ${reason}\n${stderrTail.join("")}`);

  // A child that cannot be spawned at all (ENOENT, EACCES, EPERM) emits
  // "error" asynchronously and never emits "exit". Without this listener the
  // emit becomes an uncaughtException in the main process; with it, the
  // failure settles `exitedWithCode` and leaves through the same rejection
  // path as every other start failure, carrying the reason and stderr tail.
  let spawnError: Error | undefined;
  const exitedWithCode = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
    child.once("error", (error: Error) => {
      spawnError = error;
      resolve(null);
    });
  });
  const exited = exitedWithCode.then(() => undefined);

  const recordPath = llamaRecordPath(options.userData);
  const pid = child.pid;
  if (pid === undefined) {
    // The "error" event is a tick away; wait for it so the rejection can say why.
    await exitedWithCode;
    await removeRecordOfRun(recordPath, options.engineRunId);
    throw failure(`spawn failed: ${spawnError?.message ?? "no pid"}`);
  }

  await mkdir(dirname(recordPath), { recursive: true });
  const record: LlamaRecord = {
    pid,
    port,
    binaryPath: options.binaryPath,
    engineRunId: options.engineRunId,
    spawnedAt: now(),
    ownerPid: process.pid,
    ownerStartTime: await psStartTime(process.pid),
    childStartTime: await psStartTime(pid),
  };
  await writeFile(recordPath, JSON.stringify(record, null, 2));

  const baseUrl = `http://127.0.0.1:${port}`;
  let exitedEarly: number | null | undefined;
  void exitedWithCode.then((code) => {
    exitedEarly = code;
  });

  const stop = async (): Promise<void> => {
    if (exitedEarly === undefined) {
      child.kill("SIGTERM");
      let graceTimer: NodeJS.Timeout | undefined;
      const timer = new Promise<"timeout">((resolve) => {
        graceTimer = setTimeout(() => resolve("timeout"), killGraceMs);
      });
      if ((await Promise.race([exitedWithCode, timer])) === "timeout") child.kill("SIGKILL");
      clearTimeout(graceTimer);
      await exitedWithCode;
    }
    await removeRecordOfRun(recordPath, options.engineRunId, pid);
  };

  const deadline = now() + readinessTimeoutMs;
  while (now() < deadline) {
    if (options.signal?.aborted) {
      await stop();
      throw options.signal.reason;
    }
    if (exitedEarly !== undefined) {
      await stop();
      throw spawnError
        ? failure(`spawn failed: ${spawnError.message}`)
        : failure(`exited with code ${String(exitedEarly)} before ready`);
    }
    // A child that binds the port but never answers would otherwise leave this
    // request pending past the deadline, so each one is bounded by whatever is
    // left of it.
    const perRequestMs = Math.max(1, Math.min(Math.max(pollIntervalMs, 1_000), deadline - now()));
    try {
      const response = await fetchImpl(`${baseUrl}/health`, {
        signal: AbortSignal.timeout(perRequestMs),
      });
      // Only the status matters here, but an unread body keeps undici's stream
      // open: when the socket later dies — the child is killed, the pool is
      // reclaimed — a chunk lands on a closed stream and throws
      // `ERR_INVALID_STATE` with nobody to catch it. Release it either way.
      await releaseBody(response);
      if (response.status === 200) return { pid, port, baseUrl, exited, stop };
    } catch {
      /* not listening yet, or this probe outlived its budget */
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  await stop();
  throw failure(`not ready after ${readinessTimeoutMs} ms`);
}

/**
 * Discard a response body we never read. `cancel()` rejects if the body is
 * already disturbed or locked, which is not a failure worth propagating — the
 * point is only that nothing is left holding an open stream.
 */
async function releaseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    /* already consumed, locked, or torn down — nothing left to release */
  }
}

export interface OrphanCleanupDeps {
  psCommand?: (pid: number) => Promise<string | null>;
  psStartTime?: (pid: number) => Promise<string | null>;
  listeningPid?: (port: number) => Promise<number | null>;
  kill?: (pid: number, signal: NodeJS.Signals) => boolean;
  isAlive?: (pid: number) => boolean;
}

/**
 * Kill a leftover child only when every identity check passes; anything
 * uncertain is left alone with the record kept for a human. Never touches a
 * record that a still-alive owner (another instance) wrote. Same identity
 * contract as `cleanupOrphanedWhisperServer` — see that function's comment
 * in `transcription/whisper-process.ts`.
 */
export async function cleanupOrphanedLlamaServer(
  userData: string,
  deps: OrphanCleanupDeps = {},
): Promise<"killed" | "skipped" | "none"> {
  const recordPath = llamaRecordPath(userData);
  const raw = await readFile(recordPath, "utf8").catch(() => null);
  if (raw === null) return "none";
  let record: LlamaRecord;
  try {
    record = JSON.parse(raw) as LlamaRecord;
  } catch {
    await rm(recordPath, { force: true });
    return "none";
  }
  const alive = deps.isAlive ?? isAlive;
  const command = deps.psCommand ?? psCommand;
  const startTime = deps.psStartTime ?? psStartTime;
  const owner = deps.listeningPid ?? listeningPid;
  const kill =
    deps.kill ??
    ((pid, signal) => {
      try {
        process.kill(pid, signal);
        return true;
      } catch {
        return false;
      }
    });

  if (!alive(record.pid)) {
    await removeRecordOfRun(recordPath, record.engineRunId, record.pid);
    return "none";
  }
  const ownerAlive =
    record.ownerPid !== process.pid &&
    alive(record.ownerPid) &&
    (await startTime(record.ownerPid)) === record.ownerStartTime;
  if (ownerAlive) return "skipped";
  const commandLine = await command(record.pid);
  if (!commandLine || !commandLine.startsWith(record.binaryPath)) return "skipped";
  if ((await startTime(record.pid)) !== record.childStartTime) return "skipped";
  const listener = await owner(record.port);
  if (listener !== null && listener !== record.pid) return "skipped";
  if (!kill(record.pid, "SIGTERM")) return "skipped";
  await removeRecordOfRun(recordPath, record.engineRunId, record.pid);
  return "killed";
}
