import { describe, expect, it } from "vitest";
import { PINNED_USER_DATA_DIR_NAME, resolvePinnedUserDataPath } from "./pinned-user-data";

describe("resolvePinnedUserDataPath", () => {
  it("pins userData under the fixed 'desktop' name, independent of the display name", () => {
    expect(resolvePinnedUserDataPath(false, "/Users/x/Library/Application Support")).toBe(
      "/Users/x/Library/Application Support/desktop",
    );
  });

  it("resolves against whatever appData path it is given, not a hardcoded platform layout", () => {
    expect(resolvePinnedUserDataPath(false, "/home/x/.config")).toBe("/home/x/.config/desktop");
  });

  it("does not override an explicit --user-data-dir (every Playwright e2e suite sets one)", () => {
    expect(resolvePinnedUserDataPath(true, "/Users/x/Library/Application Support")).toBeNull();
  });

  it("the fixed directory name is 'desktop' — where sessions, profiles, credentials and models already live", () => {
    expect(PINNED_USER_DATA_DIR_NAME).toBe("desktop");
  });
});
