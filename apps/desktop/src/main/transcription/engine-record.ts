import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { log } from "../observability/log";

/**
 * The record that lets the next launch recognise an engine child this app
 * left behind (spec 2026-09-04 pipeline §4, carried to sherpa-onnx by the
 * 2026-10-13 transcription reliability spec, D5).
 *
 * A main process that crashes or is SIGKILLed takes no child down with it,
 * and the sherpa server keeps ~1.2 GB resident. A PID alone is not identity —
 * PIDs are reused — so the record carries the child's executable and OS start
 * time, and its owner's. The next start kills a recorded child only when
 * every one of those matches and the owner is gone; anything uncertain is
 * logged and left alone.
 */

const execFileAsync = promisify(execFile);

export interface EngineRecord {
  pid: number;
  port: number;
  binaryPath: string;
  engineRunId: string;
  spawnedAt: number;
  ownerPid: number;
  ownerStartTime: string | null;
  childStartTime: string | null;
}

export function engineRecordPath(userData: string, engine: string): string {
  return join(userData, "runtimes", `${engine}.json`);
}

/** `ps -o lstart=` — the OS start time, the identity that survives PID reuse. `null` when the process is gone. */
export async function processStartTime(pid: number): Promise<string | null> {
  try {
    return (await execFileAsync("ps", ["-o", "lstart=", "-p", String(pid)])).stdout.trim() || null;
  } catch {
    return null;
  }
}

/** `ps -o comm=` — the executable the process runs. `null` when the process is gone. */
export async function processCommand(pid: number): Promise<string | null> {
  try {
    return (await execFileAsync("ps", ["-o", "comm=", "-p", String(pid)])).stdout.trim() || null;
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

async function readRecord(path: string): Promise<EngineRecord | null> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as EngineRecord;
    return typeof parsed?.pid === "number" ? parsed : null;
  } catch {
    return null;
  }
}

export interface WriteEngineRecordOptions {
  path: string;
  pid: number;
  port: number;
  binaryPath: string;
  engineRunId: string;
  now?: () => number;
  startTime?: (pid: number) => Promise<string | null>;
}

export async function writeEngineRecord(options: WriteEngineRecordOptions): Promise<void> {
  const startTime = options.startTime ?? processStartTime;
  const record: EngineRecord = {
    pid: options.pid,
    port: options.port,
    binaryPath: options.binaryPath,
    engineRunId: options.engineRunId,
    spawnedAt: (options.now ?? Date.now)(),
    ownerPid: process.pid,
    ownerStartTime: await startTime(process.pid),
    childStartTime: await startTime(options.pid),
  };
  await mkdir(dirname(options.path), { recursive: true });
  await writeFile(options.path, JSON.stringify(record, null, 2));
}

/**
 * Removes the record only while it still names `pid`: a later generation may
 * have written its own in the meantime, and an old exit must not delete it.
 */
export async function removeEngineRecord(path: string, pid: number): Promise<void> {
  const current = await readRecord(path);
  if (current && current.pid !== pid) return;
  await rm(path, { force: true });
}

export interface OrphanCleanupDeps {
  isAlive?: (pid: number) => boolean;
  startTime?: (pid: number) => Promise<string | null>;
  command?: (pid: number) => Promise<string | null>;
  kill?: (pid: number) => boolean;
}

export type OrphanCleanupOutcome = "none" | "killed" | "owner-alive" | "unknown-identity";

/**
 * Kills a leftover engine child only when its PID exists, its executable and
 * start time match the record, and the app instance that owned it is gone.
 * An owner still alive (another instance, or this process's own child) is
 * left alone; a mismatch is logged and never killed.
 */
export async function cleanupOrphanedEngine(
  path: string,
  deps: OrphanCleanupDeps = {},
): Promise<OrphanCleanupOutcome> {
  const record = await readRecord(path);
  if (!record) {
    await rm(path, { force: true });
    return "none";
  }
  const alive = deps.isAlive ?? isAlive;
  const startTime = deps.startTime ?? processStartTime;
  const command = deps.command ?? processCommand;
  const kill =
    deps.kill ??
    ((pid: number) => {
      try {
        process.kill(pid, "SIGKILL");
        return true;
      } catch {
        return false;
      }
    });

  if (!alive(record.pid)) {
    await removeEngineRecord(path, record.pid);
    return "none";
  }
  const ownerAlive =
    record.ownerPid === process.pid ||
    (alive(record.ownerPid) && (await startTime(record.ownerPid)) === record.ownerStartTime);
  if (ownerAlive) return "owner-alive";

  const executable = await command(record.pid);
  const childStart = await startTime(record.pid);
  const sameExecutable =
    executable !== null &&
    (executable === record.binaryPath || basename(executable) === basename(record.binaryPath));
  if (!sameExecutable || childStart === null || childStart !== record.childStartTime) {
    // Logged, never killed: a reused PID now belongs to someone else's process.
    log("warn", "transcription.orphanSkipped", { pid: record.pid, cause: "unknown-identity" });
    await removeEngineRecord(path, record.pid);
    return "unknown-identity";
  }
  if (!kill(record.pid)) return "unknown-identity";
  log("info", "transcription.orphanReaped", { pid: record.pid });
  await removeEngineRecord(path, record.pid);
  return "killed";
}
