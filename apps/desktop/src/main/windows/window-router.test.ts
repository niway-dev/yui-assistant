import { afterEach, describe, expect, it, vi } from "vitest";
import { createWindowRouter, type WindowRouterOptions } from "./window-router";

function fakeWindow() {
  const w = {
    visible: false,
    show: () => {
      w.visible = true;
    },
    hide: () => {
      w.visible = false;
    },
    isVisible: () => w.visible,
  };
  return w;
}

function make(
  overrides: Partial<
    Pick<WindowRouterOptions, "widgetOnly" | "appSwitcherPresence" | "widgetLingerMs">
  > = {},
) {
  const main = fakeWindow();
  const widget = fakeWindow();
  const panel = fakeWindow();
  const router = createWindowRouter({ main, widget, panel, ...overrides });
  return { router, main, widget, panel };
}

describe("window router", () => {
  it("start shows main only, with the widget and panel both hidden", () => {
    const r = make();
    r.router.start();
    expect([r.main.visible, r.widget.visible, r.panel.visible]).toEqual([true, false, false]);
  });

  it("shows the widget and the panel when a session starts, and hides both when it ends", () => {
    const r = make();
    r.router.onSessionStarted();
    expect(r.widget.isVisible()).toBe(true);
    expect(r.panel.isVisible()).toBe(true);
    expect(r.main.isVisible()).toBe(false);
    r.router.onSessionClosed();
    expect(r.widget.isVisible()).toBe(false);
    expect(r.panel.isVisible()).toBe(false);
    expect(r.main.isVisible()).toBe(true);
  });

  describe("widgetLingerMs — the rail's Session ended card", () => {
    afterEach(() => vi.useRealTimers());

    it("keeps the widget up for the delay while main and the panel switch at once, then hides it", () => {
      vi.useFakeTimers();
      const r = make({ widgetLingerMs: 3000 });
      r.router.onSessionStarted();
      r.router.onSessionClosed();
      expect([r.main.visible, r.panel.visible, r.widget.visible]).toEqual([true, false, true]);
      expect(r.router.isSessionActive()).toBe(false);
      vi.advanceTimersByTime(2999);
      expect(r.widget.visible).toBe(true);
      vi.advanceTimersByTime(1);
      expect(r.widget.visible).toBe(false);
    });

    it("a session started during the delay keeps the widget, and the stale hide never fires", () => {
      vi.useFakeTimers();
      const r = make({ widgetLingerMs: 3000 });
      r.router.onSessionStarted();
      r.router.onSessionClosed();
      vi.advanceTimersByTime(1000);
      r.router.onSessionStarted();
      vi.advanceTimersByTime(10_000);
      expect(r.widget.visible).toBe(true);
      expect(r.panel.visible).toBe(true);
    });

    it("a second close restarts the delay from the second close", () => {
      vi.useFakeTimers();
      const r = make({ widgetLingerMs: 3000 });
      r.router.onSessionStarted();
      r.router.onSessionClosed();
      vi.advanceTimersByTime(2000);
      r.router.onSessionStarted();
      r.router.onSessionClosed();
      vi.advanceTimersByTime(2000);
      expect(r.widget.visible).toBe(true);
      vi.advanceTimersByTime(1000);
      expect(r.widget.visible).toBe(false);
    });

    it("hides at once with no delay configured", () => {
      const r = make();
      r.router.onSessionStarted();
      r.router.onSessionClosed();
      expect(r.widget.visible).toBe(false);
    });
  });

  it("toggles the panel without ever touching the widget", () => {
    const r = make();
    r.router.onSessionStarted();
    r.router.togglePanel();
    expect(r.panel.isVisible()).toBe(false);
    expect(r.widget.isVisible()).toBe(true);
    r.router.togglePanel();
    expect(r.panel.isVisible()).toBe(true);
    expect(r.widget.isVisible()).toBe(true);
  });

  it("does nothing when the panel is toggled with no session", () => {
    const r = make();
    r.router.togglePanel();
    expect(r.panel.isVisible()).toBe(false);
    expect(r.main.isVisible()).toBe(false); // start() has not run either
  });

  it("reopens the session with the panel visible, whatever it was when the last one ended", () => {
    const r = make();
    r.router.onSessionStarted();
    r.router.togglePanel();
    r.router.onSessionClosed();
    r.router.onSessionStarted();
    expect(r.panel.isVisible()).toBe(true);
  });

  it("keeps the widget the only window under widgetOnly, in every path", () => {
    const r = make({ widgetOnly: true });
    r.router.start();
    r.router.showBase();
    r.router.activate();
    r.router.onSessionClosed();
    expect(r.main.isVisible()).toBe(false);
    expect(r.panel.isVisible()).toBe(false);
    expect(r.router.widgetTarget()).toBe(r.widget);
  });

  it("isPanelVisible reports the panel's real state", () => {
    const r = make();
    expect(r.router.isPanelVisible()).toBe(false);
    r.router.onSessionStarted();
    expect(r.router.isPanelVisible()).toBe(true);
    r.router.togglePanel();
    expect(r.router.isPanelVisible()).toBe(false);
  });

  it("widgetTarget is null without a session; activate shows the right window", () => {
    const r = make();
    r.router.start();
    expect(r.router.widgetTarget()).toBeNull();
    r.main.hide();
    r.router.activate();
    expect(r.main.visible).toBe(true);
    r.router.onSessionStarted();
    r.widget.hide();
    r.router.activate();
    expect(r.widget.visible).toBe(true);
  });

  it("showBase brings main forward without touching the widget or the panel", () => {
    const r = make();
    r.router.start();
    r.router.onSessionStarted();
    r.router.showBase();
    expect([r.main.visible, r.widget.visible, r.panel.visible]).toEqual([true, true, true]);
  });

  describe("app switcher presence", () => {
    function withPresence(widgetOnly?: boolean) {
      const calls: boolean[] = [];
      const r = make({ widgetOnly, appSwitcherPresence: { setListed: (l) => calls.push(l) } });
      return { ...r, calls };
    }

    it("is listed at launch, unlisted for the session, and listed again once it closes", () => {
      const r = withPresence();
      r.router.start();
      expect(r.calls).toEqual([true]);
      r.router.onSessionStarted();
      expect(r.calls).toEqual([true, false]);
      r.router.onSessionClosed();
      expect(r.calls).toEqual([true, false, true]);
    });

    it("stays unlisted when the base app is brought forward during a session", () => {
      const r = withPresence();
      r.router.onSessionStarted();
      r.router.showBase();
      r.router.activate();
      r.router.togglePanel();
      expect(r.calls).toEqual([false]);
    });

    it("is never listed under widgetOnly", () => {
      const r = withPresence(true);
      r.router.start();
      r.router.onSessionStarted();
      r.router.onSessionClosed();
      expect(r.calls.every((l) => l === false)).toBe(true);
    });

    it("is optional: the router works with no presence hook at all", () => {
      const r = make();
      expect(() => {
        r.router.start();
        r.router.onSessionStarted();
        r.router.onSessionClosed();
      }).not.toThrow();
    });
  });

  describe("showPanel — the rail asking for the panel", () => {
    it("brings a hidden panel back, and the next toggle then hides it", () => {
      const r = make();
      r.router.onSessionStarted();
      r.router.togglePanel();
      expect(r.panel.isVisible()).toBe(false);

      r.router.showPanel();
      expect(r.panel.isVisible()).toBe(true);

      r.router.togglePanel();
      expect(r.panel.isVisible()).toBe(false);
    });

    it("never hides a panel that is already showing", () => {
      const r = make();
      r.router.onSessionStarted();

      r.router.showPanel();

      expect(r.panel.isVisible()).toBe(true);
    });

    it("is a no-op with no session — there is no panel to show", () => {
      const r = make();
      r.router.start();

      r.router.showPanel();

      expect(r.panel.isVisible()).toBe(false);
    });

    it("never shows the panel in the widget-only harness", () => {
      const r = make({ widgetOnly: true });
      r.router.onSessionStarted();
      r.router.showPanel();
      expect(r.panel.isVisible()).toBe(false);
    });
  });
});
