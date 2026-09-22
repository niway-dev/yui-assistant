import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

/**
 * The lifecycle of the one `whisper-server` child an engine run owns (spec §4).
 *
 * Readiness is `GET /health` (200 ready, 503 still loading the model), never
 * "the port accepts connections": whisper-server binds the socket long before
 * the model is in memory, so a connect check would hand out a server that
 * fails the first transcription. Shutdown is SIGTERM, then SIGKILL after the
 * grace period. A record file under `userData` carries enough identity for the
 * next run to recognise an orphan of ours — see `cleanupOrphanedWhisperServer`.
 */

const execFileAsync = promisify(execFile);

export interface WhisperProcessHandle {
  readonly pid: number;
  readonly port: number;
  readonly baseUrl: string;
  readonly exited: Promise<number | null>;
  stop(): Promise<void>;
}

export interface StartWhisperServerOptions {
  binaryPath: string;
  modelPath: string;
  /**
   * Silero VAD weights. When set, whisper-server runs its speech gate on
   * every request, so a clip with no speech in it (typing, a knock on the
   * desk, room noise) comes back empty instead of as an invented "Thank
   * you." (ADR-0016). Upstream defaults for every VAD threshold — they are
   * the values this project measured.
   */
  vadModelPath?: string | null;
  userData: string;
  engineRunId: string;
  threads?: number;
  readinessTimeoutMs?: number;
  pollIntervalMs?: number;
  killGraceMs?: number;
  /** Test seam: run `command.file` with `command.argsPrefix` before whisper's own args (e.g. node + fixture script). */
  command?: { file: string; argsPrefix: string[] };
  fetchImpl?: typeof fetch;
  findFreePort?: () => Promise<number>;
  now?: () => number;
}

interface WhisperRecord {
  pid: number;
  port: number;
  binaryPath: string;
  engineRunId: string;
  spawnedAt: number;
  ownerPid: number;
  ownerStartTime: string | null;
  childStartTime: string | null;
}

export function whisperRecordPath(userData: string): string {
  return join(userData, "runtimes", "whisper-server.json");
}

export async function findFreePort(): Promise<number> {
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

/** `ps -o lstart=` — the OS start time is the identity that survives PID reuse (spec §4). `null` when the process is gone. */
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

async function readRecord(recordPath: string): Promise<WhisperRecord | null> {
  return readFile(recordPath, "utf8")
    .then((raw) => JSON.parse(raw) as WhisperRecord)
    .catch(() => null);
}

/**
 * Spec §4: "delete a record only if it still belongs to the run being cleaned
 * up, so old cleanup cannot remove a new run's record". Every decision to
 * remove one is separated from the removal by awaits (child shutdown, `ps`,
 * `lsof`), and a concurrently starting instance may have written its own
 * record in that window — so the file is re-read and matched before `rm`.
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

/** whisper-server's own arguments, split out so they are unit-tested without spawning anything. */
export function whisperServerArgs(
  options: Pick<StartWhisperServerOptions, "modelPath" | "vadModelPath" | "threads">,
  port: number,
): string[] {
  // No conversion flag: the app always sends 16 kHz mono 16-bit WAV (spec §4).
  return [
    "-m",
    options.modelPath,
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "-t",
    String(options.threads ?? 4),
    ...(options.vadModelPath ? ["--vad", "--vad-model", options.vadModelPath] : []),
  ];
}

export async function startWhisperServer(
  options: StartWhisperServerOptions,
): Promise<WhisperProcessHandle> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const port = await (options.findFreePort ?? findFreePort)();
  const readinessTimeoutMs = options.readinessTimeoutMs ?? 60_000;
  const pollIntervalMs = options.pollIntervalMs ?? 250;
  const killGraceMs = options.killGraceMs ?? 3_000;
  const whisperArgs = whisperServerArgs(options, port);
  const file = options.command?.file ?? options.binaryPath;
  const args = [...(options.command?.argsPrefix ?? []), ...whisperArgs];

  const child = spawn(file, args, { stdio: ["ignore", "ignore", "pipe"] });
  const stderrTail: string[] = [];
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrTail.push(chunk.toString("utf8"));
    while (stderrTail.length > 20) stderrTail.shift();
  });
  const failure = (reason: string): Error =>
    new Error(`whisper-process: ${reason}\n${stderrTail.join("")}`);

  // A child that cannot be spawned at all (ENOENT, EACCES, EPERM) emits
  // "error" asynchronously and never emits "exit". Without this listener the
  // emit becomes an uncaughtException in the main process; with it, the
  // failure settles `exited` and leaves through the same rejection path as
  // every other start failure, carrying the reason and the stderr tail.
  let spawnError: Error | undefined;
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
    child.once("error", (error: Error) => {
      spawnError = error;
      resolve(null);
    });
  });

  const recordPath = whisperRecordPath(options.userData);
  const pid = child.pid;
  if (pid === undefined) {
    // The "error" event is a tick away; wait for it so the rejection can say why.
    await exited;
    await removeRecordOfRun(recordPath, options.engineRunId);
    throw failure(`spawn failed: ${spawnError?.message ?? "no pid"}`);
  }

  await mkdir(dirname(recordPath), { recursive: true });
  const record: WhisperRecord = {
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
  void exited.then((code) => {
    exitedEarly = code;
  });

  const stop = async (): Promise<void> => {
    if (exitedEarly === undefined) {
      child.kill("SIGTERM");
      let graceTimer: NodeJS.Timeout | undefined;
      const timer = new Promise<"timeout">((resolve) => {
        graceTimer = setTimeout(() => resolve("timeout"), killGraceMs);
      });
      if ((await Promise.race([exited, timer])) === "timeout") child.kill("SIGKILL");
      clearTimeout(graceTimer);
      await exited;
    }
    await removeRecordOfRun(recordPath, options.engineRunId, pid);
  };

  const deadline = now() + readinessTimeoutMs;
  while (now() < deadline) {
    if (exitedEarly !== undefined) {
      await stop();
      throw spawnError
        ? failure(`spawn failed: ${spawnError.message}`)
        : failure(`exited with code ${String(exitedEarly)} before ready`);
    }
    // A child that binds the port but never answers would otherwise leave this
    // request pending past the deadline, so each one is bounded by whatever is
    // left of it (spec §4: readiness gives up after readinessTimeoutMs).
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
 * Spec §4 "Orphan cleanup with identity, not just a PID": kill a leftover
 * child only when every identity check passes; anything uncertain is left
 * alone with the record kept for a human. Never touches a record that a
 * still-alive owner (another instance) wrote.
 */
export async function cleanupOrphanedWhisperServer(
  userData: string,
  deps: OrphanCleanupDeps = {},
): Promise<"killed" | "skipped" | "none"> {
  const recordPath = whisperRecordPath(userData);
  const raw = await readFile(recordPath, "utf8").catch(() => null);
  if (raw === null) return "none";
  let record: WhisperRecord;
  try {
    record = JSON.parse(raw) as WhisperRecord;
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
