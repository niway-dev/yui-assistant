import {
  IPC_CHANNELS,
  type RailPopoverCloseReason,
  type RailPopoverContent,
  type RailPopoverMenu,
  type RailPopoverOpenRequest,
  type RailPopoverSelection,
  type RailPopoverState,
  type RailSide,
} from "@shared/types";
import { displayName, type DisplayLike } from "../capture/display-info";
import { resolveContentProtection } from "../overlay/capture-visibility";
import type { Rect } from "./display-recovery";
import { popoverBounds } from "./rail-placement";

/** The part of the popover's `BrowserWindow` the controller touches, so a fake can stand in for it in tests. */
export interface PopoverHost {
  setBounds(bounds: Rect): void;
  /** Shows the window and gives it focus without activating the app: the popover is keyboard-driven (Esc, arrows). */
  show(): void;
  hide(): void;
  isVisible(): boolean;
  isDestroyed(): boolean;
  /** main -> the popover's renderer. */
  send(channel: string, payload: unknown): void;
  setContentProtection(enabled: boolean): void;
  /** The OS shadow leaks into a share around a protected window, so it is off while protected (ADR-0066). */
  setHasShadow(hasShadow: boolean): void;
}

/** The part of the rail's window the controller touches. */
export interface RailHost {
  getBounds(): Rect;
  isDestroyed(): boolean;
  /** Hands keyboard focus back to the rail window. Never shows or activates the panel. */
  focus(): void;
  /** main -> the rail's renderer only (not a broadcast: the other windows have no business with it). */
  send(channel: string, payload: unknown): void;
  on(event: "move" | "resize", listener: () => void): unknown;
}

interface ScreenDisplay extends DisplayLike {
  workArea: Rect;
}

/** The part of Electron's `screen` the controller reads. */
export interface PopoverScreenLike {
  getAllDisplays(): ScreenDisplay[];
  getDisplayMatching(rect: Rect): ScreenDisplay;
}

export interface RailPopoverControllerOptions {
  rail: RailHost;
  screen: PopoverScreenLike;
  /** Creates the popover's window the first time it is needed; `onBlur` is its click-outside signal. */
  createHost(onBlur: () => void): PopoverHost;
  getSide(): RailSide;
  /** Whether this build can protect at all (`false` only in the dev capture-control build). */
  baseProtectionEnabled: boolean;
  platform: NodeJS.Platform;
  /** Opens the OS sound settings. Only ever called on macOS. */
  openSoundSettings(): void;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface RailPopover {
  readonly contentProtectionEnabled: boolean;
  /** The same "Visible in screen share" request the other windows take, applied to the popover too. */
  setCaptureVisible(visible: boolean): boolean;
  /** `false` when the click only dismissed that same menu a moment ago (see `REOPEN_GUARD_MS`). */
  open(request: RailPopoverOpenRequest): boolean;
  update(content: RailPopoverContent): void;
  close(reason: RailPopoverCloseReason): void;
  select(selection: RailPopoverSelection): void;
  reportHeight(height: number): void;
  getState(): RailPopoverState | null;
  openSoundSettings(): void;
  readonly isOpen: boolean;
}

/** Until the popover reports how tall its content is. Close to a mic menu with a few devices. */
export const POPOVER_FALLBACK_HEIGHT = 260;

/** How long a freshly opened popover waits for its first height before showing at the last one it knew. */
export const REVEAL_FALLBACK_MS = 120;

/**
 * A click on a trigger whose menu is open first blurs the popover (the rail
 * window takes focus), which closes it, and then lands on the trigger as a
 * click — which would open the same menu again. A menu that was dismissed by
 * a blur this recently is not reopened by the same menu's trigger, so the
 * click reads as the toggle-off it was meant to be.
 */
export const REOPEN_GUARD_MS = 250;

/**
 * Owns the selector popover: one small protected window, created the first
 * time a menu opens and reused for both menus after that.
 *
 * The decisions that matter are all here and none of them need Electron:
 * where the window goes (`popoverBounds`, from the trigger rectangle the rail
 * measured), when it is shown (once its content has reported a height, so it
 * never flashes at the wrong size or with the other menu's rows), and when it
 * goes away — Esc and selection hand focus back to the rail, a click outside
 * (blur) does not, and the session ending or the rail moving or resizing
 * closes it under the person without touching focus.
 *
 * It never moves the rail and never touches the panel: focus returns to the
 * rail window only.
 */
export function createRailPopover(options: RailPopoverControllerOptions): RailPopover {
  const { rail, screen } = options;
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer =
    options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  let host: PopoverHost | null = null;
  let state: RailPopoverState | null = null;
  let anchor: Rect | null = null;
  let height = POPOVER_FALLBACK_HEIGHT;
  let open = false;
  let revealed = false;
  let revealTimer: unknown;
  let lastBlurClose: { menu: RailPopoverMenu; at: number } | null = null;

  // Same two-piece derivation as every other window: fixed-per-process
  // `baseProtectionEnabled`, and the one visibility request `setCaptureVisible`
  // may change. Kept here, not on the window, because the window does not
  // exist until the first menu opens and must come up with the right answer.
  let captureVisibleRequested = false;
  let contentProtectionEnabled = resolveContentProtection({
    baseProtectionEnabled: options.baseProtectionEnabled,
    captureVisibleRequested,
  });

  const liveHost = (): PopoverHost | null => (host && !host.isDestroyed() ? host : null);

  const ensureHost = (): PopoverHost => {
    const existing = liveHost();
    if (existing) return existing;
    const created = options.createHost(() => {
      // A blur that arrives after the popover was already closed (Esc, a
      // selection) is the echo of that close, not a click outside.
      if (open) close("blur");
    });
    // The load-bearing call, immediately after construction.
    created.setContentProtection(contentProtectionEnabled);
    created.setHasShadow(!contentProtectionEnabled);
    host = created;
    return created;
  };

  const buildState = (content: RailPopoverContent): RailPopoverState => {
    if (content.menu === "mic") return content;
    const displays = screen.getAllDisplays();
    const hostDisplay = screen.getDisplayMatching(rail.getBounds());
    return {
      menu: "display",
      selectedId: content.selectedId,
      side: options.getSide(),
      displays: displays.map((display, index) => ({
        id: String(display.id),
        name: displayName(display, index),
        width: display.size.width,
        height: display.size.height,
        scaleFactor: display.scaleFactor,
        internal: display.internal,
        hostsRail: display.id === hostDisplay.id,
      })),
    };
  };

  const place = (): void => {
    const target = liveHost();
    if (!target || !anchor || rail.isDestroyed()) return;
    const railBounds = rail.getBounds();
    const workArea = screen.getDisplayMatching(railBounds).workArea;
    target.setBounds(popoverBounds(railBounds, options.getSide(), anchor, workArea, height));
  };

  const reveal = (): void => {
    if (!open || revealed) return;
    const target = liveHost();
    if (!target) return;
    revealed = true;
    place();
    target.show();
  };

  const cancelReveal = (): void => {
    if (revealTimer !== undefined) clearTimer(revealTimer);
    revealTimer = undefined;
  };

  function close(reason: RailPopoverCloseReason): void {
    if (!open) return;
    const menu = state?.menu ?? null;
    open = false;
    revealed = false;
    state = null;
    anchor = null;
    cancelReveal();
    if (reason === "blur" && menu) lastBlurClose = { menu, at: now() };

    const target = liveHost();
    if (target) {
      // Cleared first so the next open can only ever draw what it was given,
      // never the previous menu's rows for a frame.
      target.send(IPC_CHANNELS.railPopoverState, null);
      target.hide();
    }
    if (!rail.isDestroyed()) {
      rail.send(IPC_CHANNELS.railPopoverClosed, reason);
      // Only a keyboard or selection close hands focus back to the trigger. A
      // click elsewhere put focus where the person wanted it.
      if (reason === "escape" || reason === "select") rail.focus();
    }
  }

  // The popover is positioned from a rectangle measured in the rail's window:
  // once the rail moves or resizes, that rectangle no longer points at the
  // trigger, so the menu goes rather than hang in the wrong place.
  const onRailChanged = (): void => close("rail-moved");
  rail.on("move", onRailChanged);
  rail.on("resize", onRailChanged);

  return {
    get contentProtectionEnabled() {
      return contentProtectionEnabled;
    },
    setCaptureVisible: (visible) => {
      captureVisibleRequested = visible;
      contentProtectionEnabled = resolveContentProtection({
        baseProtectionEnabled: options.baseProtectionEnabled,
        captureVisibleRequested,
      });
      const live = liveHost();
      live?.setContentProtection(contentProtectionEnabled);
      live?.setHasShadow(!contentProtectionEnabled);
      return contentProtectionEnabled;
    },
    open: (request) => {
      if (rail.isDestroyed()) return false;
      const menu = request.content.menu;
      if (
        lastBlurClose &&
        lastBlurClose.menu === menu &&
        now() - lastBlurClose.at < REOPEN_GUARD_MS
      ) {
        lastBlurClose = null;
        return false;
      }
      lastBlurClose = null;

      const railBounds = rail.getBounds();
      anchor = {
        x: railBounds.x + request.anchor.x,
        y: railBounds.y + request.anchor.y,
        width: request.anchor.width,
        height: request.anchor.height,
      };
      state = buildState(request.content);
      const target = ensureHost();
      open = true;
      target.send(IPC_CHANNELS.railPopoverState, state);

      if (target.isVisible()) {
        // Moving from one menu to the other: the window is already up, so it
        // follows the new trigger at once instead of waiting to be revealed.
        revealed = true;
        place();
      } else {
        revealed = false;
        cancelReveal();
        revealTimer = setTimer(reveal, REVEAL_FALLBACK_MS);
      }
      return true;
    },
    update: (content) => {
      if (!open || !state || state.menu !== content.menu) return;
      state = buildState(content);
      liveHost()?.send(IPC_CHANNELS.railPopoverState, state);
    },
    close,
    select: (selection) => {
      if (!open || !state || state.menu !== selection.menu) return;
      if (!rail.isDestroyed()) rail.send(IPC_CHANNELS.railPopoverSelected, selection);
      close("select");
    },
    reportHeight: (reported) => {
      if (!open || !Number.isFinite(reported) || reported <= 0) return;
      height = Math.ceil(reported);
      if (revealed) place();
      else {
        cancelReveal();
        reveal();
      }
    },
    getState: () => state,
    openSoundSettings: () => {
      if (options.platform === "darwin") options.openSoundSettings();
    },
    get isOpen() {
      return open;
    },
  };
}
