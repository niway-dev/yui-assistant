import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { bundledEnginesDirectory, preferBundled } from "./bundled-engines";
import { engineRecordPath, removeEngineRecord, writeEngineRecord } from "./engine-record";
import { findFreePort, type EngineProcessHandle } from "./engine-process";

/**
 * The `sherpa-onnx-offline-websocket-server` child this app runs for Parakeet
 * transcription (ADR-0017), the counterpart of `whisper-process.ts`.
 *
 * Why a child process rather than a library: `sherpa-onnx-node`, the N-API
 * addon, throws "External buffers are not allowed" inside Electron 44.1.1, so
 * the engine cannot run in the main process at all. `sherpa-onnx-offline-websocket-server`
 * from the same project is the child-process counterpart of `whisper-server`,
 * which is the shape this app already runs (`whisper-process.ts`).
 *
 * Differences from `startWhisperServer` that this deliberately does not hide:
 *
 * - **There is no `/health`.** whisper-server answers 503 while loading; this
 *   server only prints "Started!" and then accepts connections whose first
 *   utterance may still wait on the model. Readiness here is its own log line
 *   plus a real decode of 100 ms of silence, which is the only honest signal.
 * - **A malformed payload kills it.** Observed while learning the wire format:
 *   the process exits rather than closing the connection, so a caller must
 *   treat an exit as the engine dying, exactly as the whisper path does.
 * - An orphan record (`engine-record.ts`) carries the child's identity, so a
 *   launch after a crash can reap the ~1.2 GB child the dead one left behind.
 */

export const SHERPA_VERSION = "v1.13.8";
/**
 * The checkpoint directory, named after the checkpoint on purpose: the four
 * files are one unit, so v3 installs beside v2 rather than over it and a
 * half-finished migration cannot leave a v3 encoder next to v2's tokens.
 */
export const PARAKEET_MODEL_DIR = "parakeet-tdt-0.6b-v3-int8";

export interface StartSherpaServerOptions {
  userData: string;
  /** Written into the orphan record, so a leftover child can be tied to its run. */
  engineRunId?: string;
  threads?: number;
  readinessTimeoutMs?: number;
  /** Test seam, mirroring `StartWhisperServerOptions.command`. */
  command?: { file: string; argsPrefix: string[] };
  findFreePort?: () => Promise<number>;
  /** Test seam: one readiness attempt against the server's URL. */
  probe?: (url: string, timeoutMs: number) => Promise<boolean>;
}

/**
 * The pause between readiness attempts. A refused connection fails at once,
 * so without it the loop spins for the whole ~8 s model load (the 2026-09-04
 * pipeline spec's whisper rule, carried over).
 */
export const READINESS_PROBE_INTERVAL_MS = 250;

/**
 * The signed app's own copy first (ADR-0024), then the development install
 * under `userData`. Both keep the upstream `bin/` + `lib/` layout because the
 * server finds `libonnxruntime.dylib` through its `@loader_path/../lib` rpath.
 */
function sherpaRoot(userData: string, resourcesPath: string | undefined): string {
  const engines = bundledEnginesDirectory(resourcesPath);
  const bundled = engines && join(engines, "sherpa-onnx");
  const development = join(userData, "runtimes", "sherpa-onnx", SHERPA_VERSION);
  return preferBundled(bundled, development);
}

export function sherpaBinaryPath(
  userData: string,
  resourcesPath: string | undefined = process.resourcesPath,
): string {
  return join(sherpaRoot(userData, resourcesPath), "bin", "sherpa-onnx-offline-websocket-server");
}

/** The Stage B offline diarization binary, shipped beside the websocket server (ADR-0096). */
export function sherpaDiarizationBinaryPath(
  userData: string,
  resourcesPath: string | undefined = process.resourcesPath,
): string {
  return join(
    sherpaRoot(userData, resourcesPath),
    "bin",
    "sherpa-onnx-offline-speaker-diarization",
  );
}

export function sherpaLibraryPath(
  userData: string,
  resourcesPath: string | undefined = process.resourcesPath,
): string {
  return join(sherpaRoot(userData, resourcesPath), "lib");
}

export function parakeetModelDirectory(userData: string): string {
  return join(userData, "models", "parakeet", PARAKEET_MODEL_DIR);
}

/**
 * `threads` defaults to 4, not the upstream example's 2: measured on an M5
 * Pro, two work threads put the median segment at 278 ms and four at 84 ms on
 * the same audio (`tools/stt-bench`).
 */
export function sherpaServerArgs(userData: string, port: number, threads = 4): string[] {
  const model = parakeetModelDirectory(userData);
  return [
    `--port=${port}`,
    `--num-work-threads=${threads}`,
    `--tokens=${join(model, "tokens.txt")}`,
    `--encoder=${join(model, "encoder.int8.onnx")}`,
    `--decoder=${join(model, "decoder.int8.onnx")}`,
    `--joiner=${join(model, "joiner.int8.onnx")}`,
    "--model-type=nemo_transducer",
  ];
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function resolveSherpaRuntime(
  userData: string,
): Promise<{ ok: true } | { ok: false; missing: string[] }> {
  const model = parakeetModelDirectory(userData);
  const required = [
    sherpaBinaryPath(userData),
    join(model, "encoder.int8.onnx"),
    join(model, "decoder.int8.onnx"),
    join(model, "joiner.int8.onnx"),
    join(model, "tokens.txt"),
  ];
  const missing: string[] = [];
  for (const path of required) if (!(await exists(path))) missing.push(path);
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

/** 100 ms of digital silence, in this server's wire format — the readiness probe's payload. */
function silenceUtterance(sampleRate = 16_000): Uint8Array {
  const samples = new Float32Array(sampleRate / 10);
  const payload = new Uint8Array(8 + samples.byteLength);
  const view = new DataView(payload.buffer);
  view.setInt32(0, sampleRate, true);
  view.setInt32(4, samples.byteLength, true);
  return payload;
}

async function probe(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    const timer = setTimeout(() => {
      socket.close();
      done(false);
    }, timeoutMs);
    socket.onopen = () => socket.send(silenceUtterance().slice().buffer);
    socket.onmessage = () => {
      clearTimeout(timer);
      socket.close();
      done(true);
    };
    socket.onerror = () => {
      clearTimeout(timer);
      done(false);
    };
    socket.onclose = () => {
      clearTimeout(timer);
      done(false);
    };
  });
}

export async function startSherpaServer(
  options: StartSherpaServerOptions,
): Promise<EngineProcessHandle> {
  const port = await (options.findFreePort ?? findFreePort)();
  const deadline = Date.now() + (options.readinessTimeoutMs ?? 60_000);
  const args = sherpaServerArgs(options.userData, port, options.threads);
  const file = options.command?.file ?? sherpaBinaryPath(options.userData);
  const child = spawn(file, [...(options.command?.argsPrefix ?? []), ...args], {
    stdio: ["ignore", "ignore", "pipe"],
    // The prebuilt release links its shared libraries relatively; without this
    // the binary starts and immediately dies looking for `libsherpa-onnx-c-api`.
    env: { ...process.env, DYLD_LIBRARY_PATH: sherpaLibraryPath(options.userData) },
  });

  const stderrTail: string[] = [];
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrTail.push(chunk.toString("utf8"));
    while (stderrTail.length > 20) stderrTail.shift();
  });

  let exitCode: number | null = null;
  let spawnError: Error | null = null;
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => {
      exitCode = code;
      resolve(code);
    });
  });
  // A spawn failure (`ENOENT`, `EACCES`) is emitted as `error` on the child,
  // and an `error` with no listener is thrown as an uncaught exception in
  // main. Caught here, it fails this start like any other start failure.
  child.once("error", (error) => {
    spawnError = error;
  });

  // The orphan record (D5): written as soon as there is a PID, removed when
  // the child exits, so only a child whose owner died leaves one behind.
  const recordPath = engineRecordPath(options.userData, "sherpa-onnx");
  const pid = child.pid;
  if (pid !== undefined) {
    void exited.then(() => removeEngineRecord(recordPath, pid).catch(() => {}));
    await writeEngineRecord({
      path: recordPath,
      pid,
      port,
      binaryPath: file,
      engineRunId: options.engineRunId ?? "",
    }).catch(() => {
      // Best effort: a record that could not be written costs only the reap.
    });
  }
  const failure = (): Error | null => {
    const tail = stderrTail.join("").trim();
    if (spawnError) return new Error(`sherpa-onnx server could not start: ${spawnError.message}`);
    if (exitCode !== null) return new Error(`sherpa-onnx server exited with ${exitCode}: ${tail}`);
    return null;
  };

  const url = `ws://127.0.0.1:${port}`;
  const attempt = options.probe ?? probe;
  let first = true;
  while (Date.now() < deadline) {
    if (!first) await new Promise((r) => setTimeout(r, READINESS_PROBE_INTERVAL_MS));
    first = false;
    const failed = failure();
    if (failed) throw failed;
    if (await attempt(url, 2_000)) {
      return {
        pid: child.pid ?? -1,
        port,
        baseUrl: url,
        exited,
        stop: async () => {
          if (exitCode !== null) return;
          child.kill("SIGTERM");
          const killer = setTimeout(() => child.kill("SIGKILL"), 3_000);
          await exited;
          clearTimeout(killer);
        },
        kill: () => {
          if (exitCode === null) child.kill("SIGKILL");
        },
      };
    }
  }
  const failed = failure();
  if (failed) throw failed;
  child.kill("SIGKILL");
  throw new Error(`sherpa-onnx server was not ready in time: ${stderrTail.join("").trim()}`);
}
