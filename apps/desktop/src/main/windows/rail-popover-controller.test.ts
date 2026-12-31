import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS, type RailPopoverContent, type RailPopoverState } from "@shared/types";
import {
  createRailPopover,
  POPOVER_FALLBACK_HEIGHT,
  REOPEN_GUARD_MS,
  REVEAL_FALLBACK_MS,
  type PopoverHost,
  type RailPopover,
  type RailHost,
} from "./rail-popover-controller";
import type { Rect } from "./display-recovery";

const WORK_AREA: Rect = { x: 0, y: 25, width: 1920, height: 1055 };
const RAIL_BOUNDS: Rect = { x: 1640, y: 95, width: 280, height: 620 };

const DISPLAYS = [
  {
    id: 1,
    label: "Studio Display",
    size: { width: 2560, height: 1440 },
    scaleFactor: 2,
    internal: false,
    workArea: WORK_AREA,
  },
  {
    id: 2,
    label: "",
    size: { width: 1512, height: 982 },
    scaleFactor: 2,
    internal: true,
    workArea: { x: 1920, y: 0, width: 1512, height: 982 },
  },
];

const MIC: RailPopoverContent = {
  menu: "mic",
  devices: [{ id: "usb", label: "USB Microphone" }],
  selectedId: "usb",
  unavailable: null,
  level: 0,
  live: true,
  soundSettings: true,
};
const DISPLAY: RailPopoverContent = { menu: "display", selectedId: "1" };
const ANCHOR = { x: 12, y: 340, width: 256, height: 48 };

/** A stand-in for the popover's `BrowserWindow` that records what the controller asks of it. */
function fakeHost() {
  const host = {
    visible: false,
    destroyed: false,
    bounds: [] as Rect[],
    sent: [] as Array<{ channel: string; payload: unknown }>,
    protection: [] as boolean[],
    shadow: [] as boolean[],
    shows: 0,
    hides: 0,
    setBounds: (bounds: Rect) => host.bounds.push(bounds),
    show: () => {
      host.visible = true;
      host.shows += 1;
    },
    hide: () => {
      host.visible = false;
      host.hides += 1;
    },
    isVisible: () => host.visible,
    isDestroyed: () => host.destroyed,
    send: (channel: string, payload: unknown) => host.sent.push({ channel, payload }),
    setContentProtection: (enabled: boolean) => host.protection.push(enabled),
    setHasShadow: (hasShadow: boolean) => host.shadow.push(hasShadow),
  };
  return host satisfies PopoverHost;
}

function fakeRail() {
  const listeners: Record<string, Array<() => void>> = {};
  const rail = {
    bounds: RAIL_BOUNDS,
    destroyed: false,
    focused: 0,
    sent: [] as Array<{ channel: string; payload: unknown }>,
    getBounds: () => rail.bounds,
    isDestroyed: () => rail.destroyed,
    focus: () => {
      rail.focused += 1;
    },
    send: (channel: string, payload: unknown) => rail.sent.push({ channel, payload }),
    on: (event: "move" | "resize", listener: () => void) => {
      (listeners[event] ??= []).push(listener);
    },
    emit: (event: "move" | "resize") => listeners[event]?.forEach((listener) => listener()),
  };
  return rail satisfies RailHost & Record<string, unknown>;
}

interface Setup {
  popover: RailPopover;
  host: ReturnType<typeof fakeHost>;
  rail: ReturnType<typeof fakeRail>;
  created: () => number;
  blur: () => void;
  openSoundSettings: ReturnType<typeof vi.fn>;
  clock: { now: number };
}

function setup(
  overrides: { baseProtectionEnabled?: boolean; platform?: NodeJS.Platform } = {},
): Setup {
  const host = fakeHost();
  const rail = fakeRail();
  const clock = { now: 1_000 };
  let createdCount = 0;
  let onBlur: () => void = () => {};
  const openSoundSettings = vi.fn();
  const popover = createRailPopover({
    rail,
    screen: {
      getAllDisplays: () => DISPLAYS,
      getDisplayMatching: () => DISPLAYS[0]!,
    },
    createHost: (blur) => {
      createdCount += 1;
      onBlur = blur;
      return host;
    },
    getSide: () => "right",
    baseProtectionEnabled: overrides.baseProtectionEnabled ?? true,
    platform: overrides.platform ?? "darwin",
    openSoundSettings,
    now: () => clock.now,
  });
  return {
    popover,
    host,
    rail,
    created: () => createdCount,
    blur: () => onBlur(),
    openSoundSettings,
    clock,
  };
}

const stateSent = (host: ReturnType<typeof fakeHost>): unknown[] =>
  host.sent.filter((m) => m.channel === IPC_CHANNELS.railPopoverState).map((m) => m.payload);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("opening", () => {
  it("creates nothing until a menu opens, then creates exactly one window for both menus", () => {
    const s = setup();
    expect(s.created()).toBe(0);

    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.close("request");
    s.popover.open({ anchor: ANCHOR, content: DISPLAY });

    expect(s.created()).toBe(1);
  });

  it("protects the window the moment it exists, before anything else touches it", () => {
    const s = setup({ baseProtectionEnabled: true });
    s.popover.open({ anchor: ANCHOR, content: MIC });
    expect(s.host.protection).toEqual([true]);
    // The OS shadow would be captured around the excluded window (ADR-0066).
    expect(s.host.shadow).toEqual([false]);
  });

  it("does not protect it in the dev build that cannot protect at all", () => {
    const s = setup({ baseProtectionEnabled: false });
    s.popover.open({ anchor: ANCHOR, content: MIC });
    expect(s.host.protection).toEqual([false]);
  });

  it("follows the app-wide capture-visible override, before and after the window exists", () => {
    const s = setup();
    expect(s.popover.setCaptureVisible(true)).toBe(false);
    s.popover.open({ anchor: ANCHOR, content: MIC });
    expect(s.host.protection).toEqual([false]); // created with the override already applied

    expect(s.popover.setCaptureVisible(false)).toBe(true);
    expect(s.host.protection).toEqual([false, true]);
    expect(s.host.shadow).toEqual([true, false]);
    expect(s.popover.contentProtectionEnabled).toBe(true);
  });

  it("hands the popover its state before showing it, and shows it only once it knows its height", () => {
    const s = setup();

    expect(s.popover.open({ anchor: ANCHOR, content: MIC })).toBe(true);
    expect(stateSent(s.host)).toEqual([MIC]);
    expect(s.host.shows).toBe(0);

    s.popover.reportHeight(312);
    expect(s.host.shows).toBe(1);
    expect(s.host.bounds.at(-1)).toMatchObject({ height: 312, width: 316 });
  });

  it("shows it anyway at the last known height if its first report never comes", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });

    vi.advanceTimersByTime(REVEAL_FALLBACK_MS);

    expect(s.host.shows).toBe(1);
    expect(s.host.bounds.at(-1)!.height).toBe(POPOVER_FALLBACK_HEIGHT);
  });

  it("converts the trigger's rectangle from the rail's window to the screen", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);

    // Left of a right-edge rail, 10px away; top on the trigger: 95 + 340.
    expect(s.host.bounds.at(-1)).toEqual({
      x: 1640 - 10 - 316,
      y: 95 + 340,
      width: 316,
      height: 300,
    });
  });

  it("is focusable: it is shown, not shown inactive, so Esc and the arrows reach it", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);
    expect(s.host.shows).toBe(1);
    expect(s.popover.isOpen).toBe(true);
  });

  it("repositions at once when the other menu is chosen while it is up", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);
    const showsBefore = s.host.shows;

    s.popover.open({ anchor: { ...ANCHOR, y: 400 }, content: DISPLAY });

    expect(s.host.shows).toBe(showsBefore);
    expect(s.host.bounds.at(-1)!.y).toBe(95 + 400);
  });

  it("refuses to open for a rail that is gone", () => {
    const s = setup();
    s.rail.destroyed = true;
    expect(s.popover.open({ anchor: ANCHOR, content: MIC })).toBe(false);
    expect(s.created()).toBe(0);
  });
});

describe("the display menu's state", () => {
  it("is built in main from the real displays, naming the one the rail is on", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: DISPLAY });

    const state = s.popover.getState() as Extract<RailPopoverState, { menu: "display" }>;
    expect(state.selectedId).toBe("1");
    expect(state.side).toBe("right");
    expect(state.displays).toEqual([
      {
        id: "1",
        name: "Studio Display",
        width: 2560,
        height: 1440,
        scaleFactor: 2,
        internal: false,
        hostsRail: true,
      },
      {
        id: "2",
        name: "Display 2", // no platform label: numbered by position
        width: 1512,
        height: 982,
        scaleFactor: 2,
        internal: true,
        hostsRail: false,
      },
    ]);
  });
});

describe("updating", () => {
  it("passes a changed mic content on to an open popover", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });

    s.popover.update({ ...MIC, level: 0.75 } as RailPopoverContent);

    expect(stateSent(s.host).at(-1)).toMatchObject({ menu: "mic", level: 0.75 });
  });

  it("ignores an update for the other menu or for a popover that is closed", () => {
    const s = setup();
    s.popover.update(MIC);
    s.popover.open({ anchor: ANCHOR, content: MIC });
    const sentBefore = s.host.sent.length;

    s.popover.update(DISPLAY);

    expect(s.host.sent).toHaveLength(sentBefore);
  });
});

describe("closing", () => {
  function opened(): Setup {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);
    return s;
  }

  it("hides the window, clears what it draws and tells the rail why", () => {
    const s = opened();

    s.popover.close("request");

    expect(s.host.visible).toBe(false);
    expect(stateSent(s.host).at(-1)).toBeNull();
    expect(s.rail.sent.at(-1)).toEqual({
      channel: IPC_CHANNELS.railPopoverClosed,
      payload: "request",
    });
    expect(s.popover.isOpen).toBe(false);
    expect(s.popover.getState()).toBeNull();
  });

  it("hands focus back to the rail on Esc and on a selection", () => {
    for (const reason of ["escape", "select"] as const) {
      const s = opened();
      s.popover.close(reason);
      expect(s.rail.focused, reason).toBe(1);
    }
  });

  it("leaves focus alone when the person clicked elsewhere, the session ended or the rail moved", () => {
    for (const reason of ["blur", "session-ended", "rail-moved", "request"] as const) {
      const s = opened();
      s.popover.close(reason);
      expect(s.rail.focused, reason).toBe(0);
    }
  });

  it("closes on blur — a click outside", () => {
    const s = opened();
    s.blur();
    expect(s.popover.isOpen).toBe(false);
    expect(s.rail.sent.at(-1)!.payload).toBe("blur");
  });

  it("does not take the blur that follows its own close for a click outside", () => {
    const s = opened();
    s.popover.close("escape");
    s.blur();
    expect(s.rail.sent.filter((m) => m.channel === IPC_CHANNELS.railPopoverClosed)).toHaveLength(1);
  });

  it("closes when the session ends", () => {
    const s = opened();
    s.popover.close("session-ended");
    expect(s.host.visible).toBe(false);
    expect(s.rail.sent.at(-1)!.payload).toBe("session-ended");
  });

  it("closes when the rail moves or resizes (it collapsed, was dragged, or changed height)", () => {
    for (const event of ["move", "resize"] as const) {
      const s = opened();
      s.rail.emit(event);
      expect(s.popover.isOpen, event).toBe(false);
      expect(s.rail.sent.at(-1)!.payload).toBe("rail-moved");
    }
  });

  it("is a no-op when nothing is open", () => {
    const s = setup();
    s.popover.close("escape");
    expect(s.rail.sent).toEqual([]);
    expect(s.rail.focused).toBe(0);
  });

  it("never shows a window whose popover was closed while it waited for its height", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.close("request");

    vi.advanceTimersByTime(REVEAL_FALLBACK_MS * 2);
    s.popover.reportHeight(300);

    expect(s.host.shows).toBe(0);
  });
});

describe("the click that closed it", () => {
  it("does not reopen the same menu when its own trigger was the click outside", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);
    s.blur(); // mouse down on the rail blurs the popover...
    s.clock.now += 40;

    expect(s.popover.open({ anchor: ANCHOR, content: MIC })).toBe(false); // ...then the click lands on the trigger
    expect(s.popover.isOpen).toBe(false);
  });

  it("does open the other menu straight after, and the same one again once the guard has passed", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.blur();

    expect(s.popover.open({ anchor: ANCHOR, content: DISPLAY })).toBe(true);
    s.blur();
    s.clock.now += REOPEN_GUARD_MS;
    expect(s.popover.open({ anchor: ANCHOR, content: DISPLAY })).toBe(true);
  });

  it("only guards a blur, not an Esc or a selection", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.close("escape");
    expect(s.popover.open({ anchor: ANCHOR, content: MIC })).toBe(true);
  });
});

describe("selecting", () => {
  it("relays the choice to the rail, closes and returns focus there", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);

    s.popover.select({ menu: "mic", id: "usb" });

    expect(s.rail.sent).toEqual([
      { channel: IPC_CHANNELS.railPopoverSelected, payload: { menu: "mic", id: "usb" } },
      { channel: IPC_CHANNELS.railPopoverClosed, payload: "select" },
    ]);
    expect(s.rail.focused).toBe(1);
    expect(s.popover.isOpen).toBe(false);
  });

  it("ignores a choice from a menu that is not the one open", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });

    s.popover.select({ menu: "display", id: "2" });

    expect(s.rail.sent).toEqual([]);
    expect(s.popover.isOpen).toBe(true);
  });
});

describe("reporting a height", () => {
  it("resizes a popover that is already up when its content grows", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(300);

    s.popover.reportHeight(364.2);

    expect(s.host.bounds.at(-1)!.height).toBe(365);
    expect(s.host.shows).toBe(1);
  });

  it("ignores a nonsense height", () => {
    const s = setup();
    s.popover.open({ anchor: ANCHOR, content: MIC });
    s.popover.reportHeight(0);
    s.popover.reportHeight(Number.NaN);
    expect(s.host.shows).toBe(0);
  });
});

describe("Sound settings", () => {
  it("opens the OS sound settings on macOS", () => {
    const s = setup({ platform: "darwin" });
    s.popover.openSoundSettings();
    expect(s.openSoundSettings).toHaveBeenCalledTimes(1);
  });

  it("does nothing elsewhere, even if asked", () => {
    for (const platform of ["win32", "linux"] as const) {
      const s = setup({ platform });
      s.popover.openSoundSettings();
      expect(s.openSoundSettings).not.toHaveBeenCalled();
    }
  });
});
