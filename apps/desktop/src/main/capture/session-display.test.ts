import { describe, expect, it } from "vitest";
import { createSessionDisplay, effectiveCaptureDisplayId } from "./session-display";

describe("session display", () => {
  it("uses the settings display until the widget picks another", () => {
    const session = createSessionDisplay();
    expect(effectiveCaptureDisplayId(session, "1")).toBe("1");
    session.set("3");
    expect(effectiveCaptureDisplayId(session, "1")).toBe("3");
  });

  it("falls back to the settings display after the pick is cleared", () => {
    const session = createSessionDisplay();
    session.set("3");
    session.clear();
    expect(effectiveCaptureDisplayId(session, "1")).toBe("1");
    expect(effectiveCaptureDisplayId(session, null)).toBeNull();
  });

  it("a pick of the primary display (null) defers to the settings default", () => {
    const session = createSessionDisplay();
    session.set(null);
    expect(effectiveCaptureDisplayId(session, "2")).toBe("2");
  });
});
