import { createServer } from "node:net";

/**
 * What every transcription engine's child process looks like to the service
 * that drives it, and the one helper they all need.
 *
 * This used to live in `whisper-process.ts` and be called
 * `WhisperProcessHandle`, which made the sherpa-onnx sidecar import a type
 * named after the engine it replaced (ADR-0025 removed Whisper). The shape was
 * never Whisper-specific: a pid, a port, a URL, a promise that settles when the
 * child dies, and a bounded stop.
 */
export interface EngineProcessHandle {
  readonly pid: number;
  readonly port: number;
  readonly baseUrl: string;
  /** Settles with the exit code when the child dies — the caller treats that as the engine dying. */
  readonly exited: Promise<number | null>;
  stop(): Promise<void>;
  /**
   * Kills the child at once (SIGKILL), with no grace period — for a wedged
   * engine, which by definition will not honour a SIGTERM in time
   * (ADR-0036). Optional so a handle without it falls back to `stop()`.
   */
  kill?(): void;
}

/**
 * A free localhost port, by binding one and letting the OS choose.
 *
 * Inherently racy — the port is released before the engine binds it — and
 * accepted as such: the alternative is a fixed port, which collides with a
 * previous run that has not died yet.
 */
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
