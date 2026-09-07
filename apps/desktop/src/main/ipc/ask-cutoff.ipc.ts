import { randomBytes } from "node:crypto";
import { ipcMain } from "electron";
import {
  IPC_CHANNELS,
  isCaptureCutoff,
  type AskCutoffReply,
  type AskCutoffRequest,
  type CaptureCutoff,
} from "@shared/types";

/**
 * How long main waits for the capture owner to answer before giving the Ask
 * `null`. Short on purpose: this sits in front of every Ask, and the reply is
 * a synchronous read of the VAD's frame index on the other side — a wait this
 * long means the owner is not answering at all, and the honest response to
 * that is the same `null` that no capture at all produces, not a slower Ask.
 *
 * It covers one thing only: a window that is gone or wedged. A mounted capture
 * owner that simply is not capturing answers `null` itself, straight away, so
 * an Ask made while capture is paused never pays this — paying it for an
 * ordinary state would stall an honest path for half a second.
 *
 * Much smaller than `ASK_PREPARATION_LIMIT_MS`, which bounds the real work
 * (flush plus barrier) that happens *after* a cutoff exists.
 */
export const ASK_CUTOFF_LIMIT_MS = 500;

/**
 * The slice of `WebContents` this broker needs — narrowed so the module stays
 * testable with a plain fake, the same way `window-router.ts` narrows
 * `BrowserWindow` to `RoutedWindow`.
 */
export interface CutoffTarget {
  send(channel: string, payload: unknown): void;
}

export interface RegisterAskCutoffIpcOptions {
  /** The renderer that owns audio capture — the widget window — or `null` when there is no such window. */
  captureOwner: () => CutoffTarget | null;
  /** `false` when no session is running: nothing is capturing, so there is nothing to freeze and nobody to ask. */
  isSessionActive: () => boolean;
}

export interface AskCutoffIpc {
  /**
   * How many cutoff requests are still waiting on the capture owner. Back to
   * `0` once every request has been answered or has expired — a waiter left
   * behind by the timeout path would leak one entry, and its timer, per Ask,
   * so the invariant is observable rather than internal.
   */
  pendingRequests(): number;
}

function isAskCutoffReply(value: unknown): value is AskCutoffReply {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate["requestId"] !== "string") return false;
  // `null` is a real answer here — "I am mounted and I have no run" — not a
  // missing one, so it passes validation and resolves the request like any
  // other reply.
  return candidate["cutoff"] === null || isCaptureCutoff(candidate["cutoff"]);
}

/**
 * Brokers the Ask cutoff between the window that activates an Ask and the
 * window that owns capture (spec §7, spec "Two windows, both protected").
 *
 * The composer lives in the panel window now, and `markCutoff()` reads the
 * live VAD frame index off the capture rigs — which exist only in the widget's
 * renderer. A cutoff frozen in the panel is therefore always empty, and an
 * empty cutoff makes `ask-session.ts` skip its barrier entirely: no waiting
 * for queued speech, and no "recent speech is still processing" left at all.
 * So the panel asks here, main relays to the one window that can answer, and
 * that window freezes it from its own rigs.
 *
 * Main never manufactures a cutoff. There are exactly four honest ways to get
 * `null` back — no session, no capture owner, a capture owner that answers
 * `null` because it holds no run, and no answer at all within
 * {@link ASK_CUTOFF_LIMIT_MS} — and `null` is precisely the value the composer
 * itself used to produce when its own engine was not running, so the barrier
 * is skipped exactly as it legitimately was before and never in a new way.
 *
 * Only the last of those four is a *wait*. The first two are decided here
 * without asking anyone, and the third is the owner's own immediate answer, so
 * the deadline is reached only by a window that is gone or wedged — never by
 * an Ask made while capture is merely paused.
 *
 * `requestId` correlates request and reply because `webContents.send` has no
 * return value — the identical shape `transcription.ipc.ts`'s flush protocol
 * already uses, and for the identical reason.
 */
export function registerAskCutoffIpc(options: RegisterAskCutoffIpcOptions): AskCutoffIpc {
  const waiters = new Map<string, (cutoff: CaptureCutoff | null) => void>();

  ipcMain.handle(IPC_CHANNELS.askCutoffReply, (_event, reply: unknown) => {
    if (!isAskCutoffReply(reply)) {
      throw new Error("ask:cutoff-reply expects an AskCutoffReply");
    }
    // A cutoff nobody is waiting for (an owner answering past the deadline, a
    // cancelled Ask) is dropped: the waiter's own deadline already answered.
    waiters.get(reply.requestId)?.(reply.cutoff);
  });

  ipcMain.handle(IPC_CHANNELS.askRequestCutoff, (): Promise<CaptureCutoff | null> => {
    // Order matters: with no session there is no run to freeze, so the widget
    // window is not even asked — an Ask outside a session pays nothing for a
    // wait whose answer is already known.
    const owner = options.isSessionActive() ? options.captureOwner() : null;
    if (!owner) return Promise.resolve(null);

    const requestId = randomBytes(8).toString("hex");
    return new Promise<CaptureCutoff | null>((resolve) => {
      const timer = setTimeout(() => {
        waiters.delete(requestId);
        resolve(null);
      }, ASK_CUTOFF_LIMIT_MS);
      waiters.set(requestId, (cutoff) => {
        clearTimeout(timer);
        waiters.delete(requestId);
        resolve(cutoff);
      });
      owner.send(IPC_CHANNELS.askCutoffRequest, { requestId } satisfies AskCutoffRequest);
    });
  });

  return { pendingRequests: () => waiters.size };
}
