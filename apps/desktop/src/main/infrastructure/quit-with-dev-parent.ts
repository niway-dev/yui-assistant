/**
 * Quits a development run when the process that launched it goes away.
 *
 * `bun run dev` starts Electron as a child of `electron-vite`. Ctrl+C reaches
 * Electron as SIGINT and quits it, but closing the terminal window kills
 * `electron-vite` and leaves Electron running, re-parented to launchd (pid 1):
 * windows, audio capture and the transcription engine all stay up with no
 * terminal to stop them. Observed on 2026-10-05: an app started on 2026-10-01
 * was still running as an orphan, its capture had silently stopped, and a
 * meeting recorded nothing until it was killed by hand.
 *
 * Development only. A packaged app is *meant* to have launchd as its parent,
 * so the same check would quit it on launch.
 */

export interface QuitWithDevParentOptions {
  isPackaged: boolean;
  quit: () => void;
  /** Read on every tick; `process.ppid` in production. */
  getParentPid?: () => number;
  /** The process signals that mean "the terminal is gone". */
  onSignal?: (signal: "SIGHUP", handler: () => void) => void;
  setInterval?: (handler: () => void, ms: number) => { unref?: () => void };
  intervalMs?: number;
}

/** launchd adopts every orphan on macOS (and init on Linux). */
const ORPHAN_PARENT_PID = 1;

export function quitWithDevParent(options: QuitWithDevParentOptions): void {
  if (options.isPackaged) return;
  const getParentPid = options.getParentPid ?? (() => process.ppid);
  const onSignal = options.onSignal ?? ((signal, handler) => void process.on(signal, handler));
  const schedule = options.setInterval ?? ((handler, ms) => setInterval(handler, ms));

  let quitting = false;
  const quitOnce = (): void => {
    if (quitting) return;
    quitting = true;
    options.quit();
  };

  // A terminal that closes sends SIGHUP to its process group; Electron does
  // not treat it as a quit on its own.
  onSignal("SIGHUP", quitOnce);

  // The parent can also die without Electron receiving any signal (it was
  // killed, or it exited first). Re-parenting to launchd is the one thing
  // every such case has in common.
  const timer = schedule(() => {
    if (getParentPid() === ORPHAN_PARENT_PID) quitOnce();
  }, options.intervalMs ?? 2_000);
  // Never the reason the process stays alive.
  timer.unref?.();
}
