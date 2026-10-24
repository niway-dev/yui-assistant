import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import {
  AUTO_CLOSE_PART_MS,
  AUTO_CLOSE_SLEEP_MS,
  audioModeWantsChannel,
  type CurrentSession,
  type PartEndReason,
} from "@shared/types";
import { log, logError } from "../observability/log";
import type { PowerMonitorLike } from "../ipc/power-events";

export interface SessionAutoCloseDeps {
  powerMonitor: PowerMonitorLike;
  getCurrentSession: () => CurrentSession | null;
  /** Appends to the current session's log (`SessionManager.eventLog.append`). */
  appendEvent: (event: SessionEvent) => Promise<void>;
  /** Closes the current part through the normal path, so the digest (and recap) run. */
  close: (endReason: PartEndReason) => Promise<unknown>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface SessionAutoClose {
  /** Re-arms the 8 h timer for whatever part is current now; call after every start, continue and close. */
  sync(): void;
  dispose(): void;
}

/**
 * The part ends by itself (ADR-0083, spec "Sessions: pause, end and resume"):
 * when the Mac slept longer than {@link AUTO_CLOSE_SLEEP_MS}, or when the
 * open part reaches {@link AUTO_CLOSE_PART_MS}. App quit is the third case,
 * handled in `bootstrap()`'s `will-quit`.
 *
 * A long sleep writes one `gap` per captured channel (reason `mac-asleep`)
 * over the time the Mac was asleep before it closes, so the Thread, the
 * digest and the model see that nothing was heard, rather than reading the
 * hole as silence. The 8 h cap loses no audio and writes no gap; the part's
 * `endReason` records it.
 */
export function registerSessionAutoClose(deps: SessionAutoCloseDeps): SessionAutoClose {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  let suspendedAt: number | null = null;
  let timer: unknown = null;
  let armedFor: string | null = null;
  let disposed = false;

  const disarm = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    armedFor = null;
  };

  const closeFor = async (reason: PartEndReason, expectedKey: string): Promise<void> => {
    const session = deps.getCurrentSession();
    // The part this was scheduled for may already have ended by hand.
    if (!session || partKey(session) !== expectedKey) return;
    log("info", "session.autoClose", { reason });
    await deps.close(reason).catch((error: unknown) => {
      logError("session.autoClose", error, { reason });
    });
  };

  const sync = (): void => {
    if (disposed) return;
    const session = deps.getCurrentSession();
    if (!session) {
      disarm();
      return;
    }
    const key = partKey(session);
    if (armedFor === key) return;
    disarm();
    const partStartedAt = session.partStartedAt ?? session.startedAt;
    const remaining = Math.max(0, partStartedAt + AUTO_CLOSE_PART_MS - now());
    armedFor = key;
    timer = setTimer(() => {
      timer = null;
      armedFor = null;
      void closeFor("part-limit", key);
    }, remaining);
  };

  deps.powerMonitor.on("suspend", () => {
    suspendedAt = now();
  });
  deps.powerMonitor.on("resume", () => {
    const slept = suspendedAt;
    suspendedAt = null;
    if (disposed || slept === null) return;
    const asleepMs = now() - slept;
    const session = deps.getCurrentSession();
    if (!session) return;
    if (asleepMs <= AUTO_CLOSE_SLEEP_MS) {
      // A short sleep keeps the part; the 8 h timer is re-armed from the
      // wall clock, since a timer may not count the time the Mac slept.
      disarm();
      sync();
      return;
    }
    // A part started while the Mac was asleep (it cannot be) never had audio to lose before it began.
    const from = Math.max(slept, session.partStartedAt ?? session.startedAt);
    const key = partKey(session);
    void (async () => {
      for (const channel of ["mic", "system"] as const) {
        if (!audioModeWantsChannel(session.settings.audioMode, channel)) continue;
        await deps
          .appendEvent({
            kind: "gap",
            t: from,
            channel,
            durationMs: Math.max(0, now() - from),
            reason: "mac-asleep",
          })
          .catch(() => {});
      }
      await closeFor("sleep", key);
    })();
  });

  return {
    sync,
    dispose: () => {
      disposed = true;
      disarm();
    },
  };
}

function partKey(session: CurrentSession): string {
  return `${session.sessionId}#${session.partIndex ?? 0}`;
}
