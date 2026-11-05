import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { isValidSessionId } from "@invisible-assistant/overlay-core/session-store";
import { dialog, ipcMain } from "electron";
import {
  CALL_AUDIO_BITRATES,
  CALL_AUDIO_EXPORT_KINDS,
  CALL_AUDIO_FILES,
  IPC_CHANNELS,
  isCallAudioTrack,
  type CallAudioBeginPartInput,
  type CallAudioEndPartInput,
  type CallAudioReadInput,
  type CallAudioRetentionDays,
  type CallAudioWriteInput,
  type SaveExportInput,
  type SaveExportResult,
} from "@shared/types";
import type { CallAudioStore } from "../call-audio/call-audio-store";
import { log, logError } from "../observability/log";

/** How often retention re-runs while the app stays open. */
export const CALL_AUDIO_RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface SaveDialogOptions {
  defaultPath: string;
  filters?: { name: string; extensions: string[] }[];
}

export interface RegisterCallAudioIpcOptions {
  store: CallAudioStore;
  /** The running session, or `null`: the only session the rail may begin recording into. */
  getActiveSessionId: () => string | null;
  /** Whether a sender is the session (rail) window, the one window that records. */
  isSessionWindow: (sender: Electron.WebContents) => boolean;
  /** The person's "Keep call audio for" setting, read at each run. */
  getRetentionDays: () => CallAudioRetentionDays;
  broadcast: (channel: string, payload: unknown) => void;
  /** Electron's save dialog, parented to the main window by `bootstrap()`. */
  showSaveDialog?: (
    options: SaveDialogOptions,
  ) => Promise<{ canceled: boolean; filePath?: string }>;
  writeExportFile?: (path: string, bytes: Uint8Array) => Promise<void>;
  now?: () => number;
  /** `false` in tests: no launch run and no 24 h timer. */
  scheduleRetention?: boolean;
}

export interface CallAudioIpc {
  /** Recovers interrupted parts, then applies retention; broadcasts each call it changed. */
  runMaintenance(): Promise<void>;
  dispose(): void;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isBeginPartInput(value: unknown): value is CallAudioBeginPartInput {
  if (!isObject(value)) return false;
  const tracks = value["tracks"];
  return (
    isValidSessionId(value["sessionId"]) &&
    typeof value["startedAt"] === "number" &&
    Number.isFinite(value["startedAt"]) &&
    typeof value["sampleRate"] === "number" &&
    Number.isInteger(value["sampleRate"]) &&
    (value["sampleRate"] as number) > 0 &&
    (CALL_AUDIO_BITRATES as readonly unknown[]).includes(value["bitrate"]) &&
    (value["partIndex"] === undefined ||
      (Number.isSafeInteger(value["partIndex"]) && (value["partIndex"] as number) >= 0)) &&
    Array.isArray(tracks) &&
    tracks.length > 0 &&
    tracks.length <= 2 &&
    tracks.every(
      (t: unknown) =>
        isObject(t) &&
        isCallAudioTrack(t["track"]) &&
        (t["source"] === "mic" || t["source"] === "system") &&
        (t["device"] === null || typeof t["device"] === "string"),
    ) &&
    new Set(tracks.map((t: { track: string }) => t.track)).size === tracks.length
  );
}

function hasSessionAndPart(value: unknown): value is { sessionId: string; partIndex: number } {
  return (
    isObject(value) &&
    isValidSessionId(value["sessionId"]) &&
    typeof value["partIndex"] === "number" &&
    Number.isInteger(value["partIndex"]) &&
    (value["partIndex"] as number) >= 0
  );
}

function isWriteInput(value: unknown): value is CallAudioWriteInput {
  return (
    hasSessionAndPart(value) &&
    (CALL_AUDIO_FILES as readonly unknown[]).includes((value as Record<string, unknown>)["file"]) &&
    ((value as Record<string, unknown>)["position"] === null ||
      typeof (value as Record<string, unknown>)["position"] === "number") &&
    (value as Record<string, unknown>)["bytes"] instanceof Uint8Array
  );
}

function isReadInput(value: unknown): value is CallAudioReadInput {
  if (!hasSessionAndPart(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    (CALL_AUDIO_FILES as readonly unknown[]).includes(v["file"]) &&
    typeof v["offset"] === "number" &&
    typeof v["length"] === "number"
  );
}

function isSaveExportInput(value: unknown): value is SaveExportInput {
  return (
    isObject(value) &&
    isValidSessionId(value["sessionId"]) &&
    (CALL_AUDIO_EXPORT_KINDS as readonly unknown[]).includes(value["kind"]) &&
    typeof value["suggestedName"] === "string" &&
    typeof value["mimeType"] === "string" &&
    value["bytes"] instanceof Uint8Array
  );
}

/** A bare file name for the dialog: the renderer suggests a name, never a place. */
export function exportFileName(suggestedName: string): string {
  const name = basename(suggestedName.replaceAll("\\", "/")).trim();
  return name.length > 0 && name !== "." && name !== ".." ? name : "export";
}

/**
 * Call audio IPC (`shared/types/call-audio.ts`, plan WP1). Two kinds of
 * caller with different trust:
 *
 * - The writer is the session (rail) window alone, and only for the running
 *   session: `begin-part` is refused for any other id or sender. `write` and
 *   `end-part` also accept a part this process opened for a session that has
 *   closed since (a close from elsewhere), so its last bytes and its manifest
 *   land instead of being left `recording`.
 * - Readers are any window, for any valid stored id. Main resolves every path;
 *   the renderer only ever names a session, a part and a file kind.
 *
 * `call-audio:changed` goes to every window when a part completes, when audio
 * is deleted, and when retention or crash recovery changes a manifest.
 */
export function registerCallAudioIpc(options: RegisterCallAudioIpcOptions): CallAudioIpc {
  const { store } = options;
  const now = options.now ?? Date.now;
  const showSaveDialog =
    options.showSaveDialog ?? ((dialogOptions) => dialog.showSaveDialog(dialogOptions));
  const writeExportFile = options.writeExportFile ?? ((path, bytes) => writeFile(path, bytes));
  const changed = (sessionId: string): void =>
    options.broadcast(IPC_CHANNELS.callAudioChanged, sessionId);

  const assertSessionWindow = (sender: Electron.WebContents, channel: string): void => {
    if (!options.isSessionWindow(sender)) {
      throw new Error(`${channel} is accepted only from the session window`);
    }
  };

  const assertWritable = (sessionId: string, channel: string): void => {
    if (sessionId === options.getActiveSessionId() || store.isRecording(sessionId)) return;
    throw new Error(`${channel} refused: ${sessionId} is not the session being recorded`);
  };

  ipcMain.handle(IPC_CHANNELS.callAudioBeginPart, async (event, input: unknown) => {
    assertSessionWindow(event.sender, IPC_CHANNELS.callAudioBeginPart);
    if (!isBeginPartInput(input)) {
      throw new Error("call-audio:begin-part expects a CallAudioBeginPartInput");
    }
    const active = options.getActiveSessionId();
    if (active === null || input.sessionId !== active) {
      throw new Error("call-audio:begin-part refused: only the running session records audio");
    }
    const result = await store.beginPart(input);
    log("info", "callAudio.partBegun", {
      partIndex: result.partIndex,
      tracks: input.tracks.length,
    });
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.callAudioWrite, async (event, input: unknown) => {
    assertSessionWindow(event.sender, IPC_CHANNELS.callAudioWrite);
    if (!isWriteInput(input)) throw new Error("call-audio:write expects a CallAudioWriteInput");
    assertWritable(input.sessionId, IPC_CHANNELS.callAudioWrite);
    await store.write(input);
  });

  ipcMain.handle(IPC_CHANNELS.callAudioEndPart, async (event, input: unknown) => {
    assertSessionWindow(event.sender, IPC_CHANNELS.callAudioEndPart);
    if (!hasSessionAndPart(input)) {
      throw new Error("call-audio:end-part expects a CallAudioEndPartInput");
    }
    assertWritable(input.sessionId, IPC_CHANNELS.callAudioEndPart);
    const manifest = await store.endPart(input as CallAudioEndPartInput);
    const part = manifest.parts.find((p) => p.index === input.partIndex);
    log("info", "callAudio.partEnded", {
      partIndex: input.partIndex,
      durationMs: part?.durationMs ?? null,
      bytes: part?.bytes ?? null,
      gaps: part?.gaps.length ?? 0,
    });
    changed(input.sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.callAudioGetManifest, (_event, sessionId: unknown) => {
    if (!isValidSessionId(sessionId))
      throw new Error("call-audio:get-manifest expects a session id");
    return store.readManifest(sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.callAudioRead, (_event, input: unknown) => {
    if (!isReadInput(input)) throw new Error("call-audio:read expects a CallAudioReadInput");
    return store.readRange(input);
  });

  ipcMain.handle(IPC_CHANNELS.callAudioDelete, async (_event, sessionId: unknown) => {
    if (!isValidSessionId(sessionId)) throw new Error("call-audio:delete expects a session id");
    if (sessionId === options.getActiveSessionId() || store.isRecording(sessionId)) {
      throw new Error("call-audio:delete refused: this call is still recording");
    }
    const deleted = await store.deleteAudio(sessionId, "user", now());
    if (deleted) {
      log("info", "callAudio.deleted", { reason: "user" });
      changed(sessionId);
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.callAudioSaveExport,
    async (_event, input: unknown): Promise<SaveExportResult> => {
      if (!isSaveExportInput(input)) {
        throw new Error("call-audio:save-export expects a SaveExportInput");
      }
      // The native save dialog is an OS window outside content protection: while a
      // session runs it would show in the screen share (ADR-0073).
      if (options.getActiveSessionId() !== null) {
        log("info", "callAudio.exportRefused", { reason: "session-active" });
        return { savedTo: null, refused: "session-active" };
      }
      const defaultPath = exportFileName(input.suggestedName);
      const dot = defaultPath.lastIndexOf(".");
      const extension = dot > 0 ? defaultPath.slice(dot + 1) : "";
      const picked = await showSaveDialog({
        defaultPath,
        ...(extension
          ? { filters: [{ name: extension.toUpperCase(), extensions: [extension] }] }
          : {}),
      });
      if (picked.canceled || !picked.filePath) return { savedTo: null };
      await writeExportFile(picked.filePath, input.bytes);
      log("info", "callAudio.exported", { kind: input.kind, bytes: input.bytes.byteLength });
      return { savedTo: picked.filePath };
    },
  );

  const runMaintenance = async (): Promise<void> => {
    try {
      for (const sessionId of await store.recoverInterrupted()) {
        log("warn", "callAudio.recovered");
        changed(sessionId);
      }
      const removed = await store.runRetention(now(), options.getRetentionDays());
      if (removed.length > 0) log("info", "callAudio.retention", { removed: removed.length });
      for (const sessionId of removed) changed(sessionId);
    } catch (error) {
      logError("call-audio.ipc:maintenance", error);
    }
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  if (options.scheduleRetention !== false) {
    void runMaintenance();
    timer = setInterval(() => void runMaintenance(), CALL_AUDIO_RETENTION_INTERVAL_MS);
    timer.unref?.();
  }

  return {
    runMaintenance,
    dispose: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
