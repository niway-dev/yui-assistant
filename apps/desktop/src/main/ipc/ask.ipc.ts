import { randomBytes } from "node:crypto";
import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/types";
import type { AskRequest, AskStreamEvent } from "@shared/types/ask";
import { runAsk, type AskSessionDeps } from "../ai/ask-session";

export interface RegisterAskIpcOptions {
  askSessionDeps: AskSessionDeps;
}

function isValidAskRequest(value: unknown): value is AskRequest {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate["profileSlug"] !== "string" || candidate["profileSlug"].length === 0)
    return false;
  if (typeof candidate["question"] !== "string" || candidate["question"].trim().length === 0)
    return false;
  if (
    "imageRef" in candidate &&
    candidate["imageRef"] !== null &&
    typeof candidate["imageRef"] !== "string"
  ) {
    return false;
  }
  return true;
}

/**
 * The Ask IPC transport (`docs/execution-plan.md` Phase 8): `ask:ask`
 * (invoke) kicks off `runAsk` in the background and returns immediately with
 * an id; every event `runAsk` yields is broadcast on `ask:chunk`, tagged
 * with that same id, to every window — the renderer's own transport
 * (`use-ask.ts`) filters to the run it started. This mirrors
 * `thread.ipc.ts`'s established "one broadcast channel, main owns delivery"
 * shape, not a direct Electron-channel subscription in a React component
 * (`09` §6's own architecture instruction).
 */
export function registerAskIpc(options: RegisterAskIpcOptions): void {
  const broadcastChunk = (askId: string, event: AskStreamEvent): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.askChunk, { askId, event });
    }
  };

  const runAndBroadcast = async (askId: string, request: AskRequest): Promise<void> => {
    try {
      for await (const event of runAsk(request, options.askSessionDeps)) {
        broadcastChunk(askId, event);
      }
    } catch (error) {
      // A defensive last resort — `runAsk` itself already turns every
      // expected failure (missing profile, refusal, provider error) into a
      // yielded event; this only fires for a genuinely unexpected exception
      // (e.g. a filesystem error reading the profile), and still reports it
      // on the same channel rather than leaving the renderer's pending state
      // hanging forever.
      const message = error instanceof Error ? error.message : "An unknown error occurred.";
      broadcastChunk(askId, { type: "error", message });
    }
  };

  ipcMain.handle(IPC_CHANNELS.askAsk, (_event, request: unknown) => {
    if (!isValidAskRequest(request)) {
      throw new Error(
        "ask:ask expects { profileSlug: string, question: string, imageRef?: string | null }",
      );
    }
    const askId = randomBytes(8).toString("hex");
    void runAndBroadcast(askId, request);
    return { askId };
  });
}
