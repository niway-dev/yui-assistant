import { describe, expect, it } from "vitest";
import { createSessionDisplay, effectiveCaptureDisplayId } from "./session-display";

describe("session display", () => {
  it("uses the settings display until the widget picks another", () => {
    const session = createSessionDisplay();
    expect(effectiveCaptureDisplayId(session, null, "1")).toBe("1");
    session.set("3");
    expect(effectiveCaptureDisplayId(session, null, "1")).toBe("3");
  });

  it("falls back to the settings display after the pick is cleared", () => {
    const session = createSessionDisplay();
    session.set("3");
    session.clear();
    expect(effectiveCaptureDisplayId(session, null, "1")).toBe("1");
    expect(effectiveCaptureDisplayId(session, null, null)).toBeNull();
  });

  it("a pick of the primary display (null) defers to the settings default", () => {
    const session = createSessionDisplay();
    session.set(null);
    expect(effectiveCaptureDisplayId(session, null, "2")).toBe("2");
  });

  // The bug seen live on 2026-10-19 with three displays: Home froze the
  // primary display into the session when settings had no preference, the
  // widget showed it as chosen, but main kept reading the global `null` and
  // shot whichever source desktopCapturer listed first.
  it("reads the display the running session froze before the global settings default", () => {
    const session = createSessionDisplay();
    expect(effectiveCaptureDisplayId(session, "2", null)).toBe("2");
    expect(effectiveCaptureDisplayId(session, "2", "1")).toBe("2");
  });

  it("the widget's pick still wins over the session's frozen display", () => {
    const session = createSessionDisplay();
    session.set("3");
    expect(effectiveCaptureDisplayId(session, "2", "1")).toBe("3");
  });
});
