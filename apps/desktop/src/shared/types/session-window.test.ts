import { describe, expect, it } from "vitest";
import { PANEL_TABS, isPanelTab } from "./session-window";

describe("PANEL_TABS", () => {
  it("lists the tabs left to right, Script after Checklist", () => {
    expect(PANEL_TABS).toEqual(["answers", "thread", "checklist", "script", "recaps"]);
  });
  it("accepts script and rejects unknown names", () => {
    expect(isPanelTab("script")).toBe(true);
    expect(isPanelTab("notes")).toBe(false);
  });
});
