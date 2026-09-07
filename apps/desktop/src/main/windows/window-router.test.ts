import { describe, expect, it } from "vitest";
import { createWindowRouter } from "./window-router";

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

describe("window router", () => {
  it("start shows the main window only", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    createWindowRouter({ main, session }).start();
    expect([main.visible, session.visible]).toEqual([true, false]);
  });
  it("a session hides main and shows the session window; closing reverses it", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    const r = createWindowRouter({ main, session });
    r.start();
    r.onSessionStarted();
    expect([main.visible, session.visible, r.isSessionActive()]).toEqual([false, true, true]);
    r.onSessionClosed();
    expect([main.visible, session.visible, r.isSessionActive()]).toEqual([true, false, false]);
  });
  it("showBase brings main forward without touching the session window", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    const r = createWindowRouter({ main, session });
    r.start();
    r.onSessionStarted();
    r.showBase();
    expect([main.visible, session.visible]).toEqual([true, true]);
  });
  it("toggleVisibility targets the session window during a session and main otherwise", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    const r = createWindowRouter({ main, session });
    r.start();
    r.toggleVisibility();
    expect(main.visible).toBe(false);
    r.toggleVisibility();
    expect(main.visible).toBe(true);
    r.onSessionStarted();
    r.toggleVisibility();
    expect(session.visible).toBe(false);
    expect(r.sessionTarget()).toBe(session);
  });
  it("sessionOnly shows the session window at start and never main", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    createWindowRouter({ main, session, sessionOnly: true }).start();
    expect([main.visible, session.visible]).toEqual([false, true]);
  });
  it("sessionTarget is null without a session; activate shows the right window", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    const r = createWindowRouter({ main, session });
    r.start();
    expect(r.sessionTarget()).toBeNull();
    main.hide();
    r.activate();
    expect(main.visible).toBe(true);
    r.onSessionStarted();
    session.hide();
    r.activate();
    expect(session.visible).toBe(true);
  });
  it("sessionOnly keeps main hidden through showBase, activate, toggleVisibility, and onSessionClosed", () => {
    const main = fakeWindow(),
      session = fakeWindow();
    const r = createWindowRouter({ main, session, sessionOnly: true });
    r.start();

    r.showBase();
    expect(main.visible).toBe(false);

    session.hide();
    r.activate();
    expect(main.visible).toBe(false);
    expect(session.visible).toBe(true);

    r.toggleVisibility();
    expect(main.visible).toBe(false);
    expect(session.visible).toBe(false);
    r.toggleVisibility();
    expect(main.visible).toBe(false);
    expect(session.visible).toBe(true);

    r.onSessionClosed();
    expect(main.visible).toBe(false);

    expect(r.sessionTarget()).toBe(session);
  });
});
