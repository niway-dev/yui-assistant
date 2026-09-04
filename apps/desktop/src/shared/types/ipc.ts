/**
 * Every IPC channel the app uses, in one place. The main process registers
 * these names (`src/main/ipc/*`) and the preload bridge (`src/preload`)
 * consumes the very same object, so a typo shows up as a type error rather
 * than a silently dead handler — see `general-knowledge/desktop/ipc-contract.md`,
 * the pattern this file follows.
 */
export const IPC_CHANNELS = {
  appGetVersion: "app:get-version",
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  /** main -> renderer, broadcast whenever settings change (e.g. from the tray). */
  settingsChanged: "settings:changed",
  /**
   * The debug/demo content-protection override — never persisted, always
   * `false` on launch. See `docs/adr/0008-debug-capture-visibility-toggle.md`.
   */
  overlayGetCaptureVisible: "overlay:get-capture-visible",
  overlaySetCaptureVisible: "overlay:set-capture-visible",
  /** main -> renderer, broadcast whenever the override changes. */
  overlayCaptureVisibleChanged: "overlay:capture-visible-changed",
  /**
   * Click-through: `setIgnoreMouseEvents(enabled, { forward: true })` on the
   * overlay window. See `docs/execution-plan.md` Phase 3 and
   * `src/main/overlay/overlay-window.ts`'s `setClickThrough`.
   */
  overlayGetClickThrough: "overlay:get-click-through",
  overlaySetClickThrough: "overlay:set-click-through",
  /** main -> renderer, broadcast on every change — from the renderer or from a global shortcut. */
  overlayClickThroughChanged: "overlay:click-through-changed",
  /** The current, persisted accelerator per action. */
  shortcutsGet: "shortcuts:get",
  /** Rebind one action; persists then re-registers every shortcut. */
  shortcutsUpdate: "shortcuts:update",
  /** Per-action registration result — a binding can fail (malformed, or owned by another app). */
  shortcutsGetStatus: "shortcuts:get-status",
  /** Release every global shortcut — call before a renderer-side key recorder starts listening. */
  shortcutsSuspend: "shortcuts:suspend",
  /** Re-register every shortcut from the current settings — call after suspend, success or not. */
  shortcutsResume: "shortcuts:resume",
  /** main -> renderer, broadcast whenever the persisted bindings change. */
  shortcutsChanged: "shortcuts:changed",
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
