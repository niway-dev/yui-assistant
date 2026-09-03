import type { AppSettings } from "./settings";
import type { ShortcutAction, ShortcutSettings } from "./shortcuts";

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
}
