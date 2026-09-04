import type { AskRequest, AskStartResult, AskStreamEvent } from "./ask";
import type {
  CaptureDisplayOption,
  PermissionKind,
  PermissionStatus,
  SystemAudioStrategy,
} from "./capture";
import type {
  CreateProfileInput,
  DeleteProfileInput,
  DeleteProfileNoteInput,
  ProfileChecklistDto,
  ProfileDocumentDto,
  ProfileEditorSnapshotDto,
  ProfileNoteDto,
  ProfileOperationResult,
  ProfileSummaryDto,
  UpdateProfileChecklistInput,
  UpdateProfileDocumentInput,
  UpdateProfileNoteInput,
} from "./profiles";
import type { AppSettings } from "./settings";
import type { ShortcutAction, ShortcutSettings } from "./shortcuts";
import type { SessionEvent, ThreadNavigateAction } from "./thread";

/**
 * The surface the preload bridge exposes on `window.api`. This is the app's
 * real boundary: the renderer never touches Node or the filesystem — it only
 * calls these methods, and every one is backed by a live handler registered
 * in `src/main/ipc/*` (see `docs/execution-plan.md` Phase 1).
 */
export interface DesktopApi {
  app: {
    getVersion(): Promise<string>;
  };
  settings: {
    get(): Promise<AppSettings>;
    /** Merge a partial change; the main process validates and persists it. */
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    /** Subscribe to changes made outside the renderer. Returns an unsubscribe. */
    onChanged(listener: (settings: AppSettings) => void): () => void;
  };
  overlay: {
    /**
     * The debug/demo content-protection override
     * (`docs/adr/0008-debug-capture-visibility-toggle.md`). Never persisted —
     * always `false` right after launch, regardless of what a previous
     * session left it as.
     */
    getCaptureVisible(): Promise<boolean>;
    /** Returns the protection state actually applied (see `setCaptureVisible` on `OverlayWindow`). */
    setCaptureVisible(visible: boolean): Promise<boolean>;
    onCaptureVisibleChanged(listener: (visible: boolean) => void): () => void;
    /** Whether mouse clicks currently pass through the overlay to whatever is behind it. */
    getClickThrough(): Promise<boolean>;
    /** Returns the state actually applied (see `setClickThrough` on `OverlayWindow`). */
    setClickThrough(enabled: boolean): Promise<boolean>;
    onClickThroughChanged(listener: (enabled: boolean) => void): () => void;
  };
  shortcuts: {
    get(): Promise<ShortcutSettings>;
    /** Rebind one action; the main process validates, persists, and re-registers every shortcut. */
    update(action: ShortcutAction, accelerator: string): Promise<ShortcutSettings>;
    /** Per-action registration result — a binding that failed to register reads `false`. */
    getStatus(): Promise<Record<ShortcutAction, boolean>>;
    /** Release every global shortcut. Call before a renderer-side key recorder starts listening. */
    suspend(): Promise<void>;
    /** Re-register every shortcut from the current settings. Call after suspend, success or not. */
    resume(): Promise<void>;
    onChanged(listener: (shortcuts: ShortcutSettings) => void): () => void;
  };
  permissions: {
    /** Real, re-read OS status for every kind. Never inferred from a preference. */
    check(): Promise<PermissionStatus>;
    /** Prompts if the platform/state allows a native prompt, else deep-links System Settings; always returns the re-read status. */
    request(kind: PermissionKind): Promise<PermissionStatus>;
    openSystemSettings(kind: PermissionKind): Promise<void>;
  };
  capture: {
    /** The physical-display picker list for the "capture display" preference. */
    listDisplays(): Promise<CaptureDisplayOption[]>;
    /**
     * A fresh `desktopCapturer` source for the given display (or the primary
     * display when `displayId` is omitted) — `null` when no screen source is
     * available at all (e.g. the Screen Recording permission is not granted).
     */
    getScreenSource(
      displayId?: string | null,
    ): Promise<{ id: string; name: string; displayId: string } | null>;
    /** Which real Electron capability this platform has for system audio — see `src/main/capture/system-audio-strategy.ts`. */
    getSystemAudioStrategy(): Promise<SystemAudioStrategy>;
  };
  /**
   * The profile editor (`docs/execution-plan.md` Phase 6). Every mutating
   * call returns a {@link ProfileOperationResult} rather than throwing on a
   * revision conflict — see `src/shared/types/profiles.ts`'s doc comment for
   * why, and `profile-editor.tsx`'s autosave hook for how the renderer uses
   * `current` to offer reload/copy instead of silently overwriting an
   * external edit (D30).
   */
  profiles: {
    list(): Promise<ProfileSummaryDto[]>;
    /** `null` when no profile exists at that slug. */
    get(slug: string): Promise<ProfileEditorSnapshotDto | null>;
    create(input: CreateProfileInput): Promise<ProfileOperationResult<ProfileDocumentDto>>;
    /** Writes the whole document as one call — see `IPC_CHANNELS.profilesUpdateDocument`'s own comment. */
    updateDocument(
      input: UpdateProfileDocumentInput,
    ): Promise<ProfileOperationResult<ProfileDocumentDto>>;
    updateChecklist(
      input: UpdateProfileChecklistInput,
    ): Promise<ProfileOperationResult<ProfileChecklistDto>>;
    /** Also creates a new note when `expectedRevision` is `null`. */
    updateNote(input: UpdateProfileNoteInput): Promise<ProfileOperationResult<ProfileNoteDto>>;
    deleteNote(input: DeleteProfileNoteInput): Promise<ProfileOperationResult<undefined>>;
    delete(input: DeleteProfileInput): Promise<ProfileOperationResult<undefined>>;
    /** The Phase 8/9 "lock the editor during a live session" seam — always `false` in this build. */
    isLocked(): Promise<boolean>;
  };
  /**
   * The live session thread (`docs/execution-plan.md` Phase 7). Renders
   * `SessionEvent[]` through `@invisible-assistant/overlay-core/thread-view`'s
   * `projectThread` — see `src/renderer/src/features/thread/thread-view.tsx`.
   */
  thread: {
    /** The full current event array (whatever the placeholder event log currently holds). */
    getEvents(): Promise<SessionEvent[]>;
    /**
     * Captures a still image of the preference-selected display, saves it as
     * a PNG under the screenshots directory, appends the resulting `screen`
     * event to the log, and returns it. `null` when no screen source is
     * available at all (e.g. the Screen Recording permission is not
     * granted) — never a fabricated event.
     */
    captureScreenshot(): Promise<SessionEvent | null>;
    /** Fired once per newly appended event — this is "live arrival" from the renderer's point of view. */
    onEventAppended(listener: (event: SessionEvent) => void): () => void;
    /**
     * Reads a screenshot file by its event `imageRef` and returns a `data:`
     * URL for display, or `null` if it cannot be read. Transient/in-memory
     * only — the event log itself never stores this.
     */
    getScreenshot(imageRef: string): Promise<string | null>;
    /** Fired when a thread-navigation global shortcut (previous/next answer, scroll up/down) is pressed. */
    onNavigate(listener: (action: ThreadNavigateAction) => void): () => void;
  };
  /**
   * The Ask feature (`docs/execution-plan.md` Phase 8; D15). `ask()` returns
   * an id immediately; the real work streams over `onChunk`, tagged with
   * that id — the renderer's own `use-ask.ts` hook is the one place this
   * surface is consumed, not individual components (`09` §6's own
   * architecture instruction).
   */
  ask: {
    ask(request: AskRequest): Promise<AskStartResult>;
    onChunk(listener: (payload: { askId: string; event: AskStreamEvent }) => void): () => void;
  };
  /**
   * Credentials (`docs/execution-plan.md` Phase 8; `09` §6). The renderer
   * never receives the key itself back — only whether one is configured.
   */
  credentials: {
    geminiHasKey(): Promise<boolean>;
    geminiSetKey(apiKey: string): Promise<void>;
    geminiClearKey(): Promise<void>;
  };
}
