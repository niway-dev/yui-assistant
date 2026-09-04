import { describe, expect, it } from "vitest";
import {
  buildScreenshotFilename,
  buildScreenshotImageRef,
  isPlausibleRelativeImageRef,
  SCREENSHOTS_DIR_NAME,
} from "./screenshot-ref";

describe("buildScreenshotFilename", () => {
  it("embeds the timestamp and the random token", () => {
    expect(buildScreenshotFilename(1_700_000_000_000, "a1b2c3d4")).toBe(
      "screenshot-1700000000000-a1b2c3d4.png",
    );
  });

  it("is deterministic for the same inputs", () => {
    expect(buildScreenshotFilename(1, "x")).toBe(buildScreenshotFilename(1, "x"));
  });

  it("differs for a different token, same timestamp (collision resistance)", () => {
    expect(buildScreenshotFilename(1, "aaaa")).not.toBe(buildScreenshotFilename(1, "bbbb"));
  });
});

describe("buildScreenshotImageRef", () => {
  it("prefixes the filename with the screenshots directory, forward-slash", () => {
    expect(buildScreenshotImageRef("screenshot-1-abcd.png")).toBe(
      `${SCREENSHOTS_DIR_NAME}/screenshot-1-abcd.png`,
    );
  });

  it("never contains a backslash", () => {
    expect(buildScreenshotImageRef("screenshot-1-abcd.png")).not.toContain("\\");
  });
});

describe("isPlausibleRelativeImageRef", () => {
  it.each([
    ["a normal relative screenshot ref", "screenshots/screenshot-1-abcd.png"],
    ["a nested relative ref", "session-42/screenshots/shot.png"],
  ])("accepts %s", (_label, ref) => {
    expect(isPlausibleRelativeImageRef(ref)).toBe(true);
  });

  it.each([
    ["empty string", ""],
    ["a POSIX absolute path", "/etc/passwd"],
    ["a Windows drive-letter path", "C:\\Users\\me\\shot.png"],
    ["a path containing a backslash", "screenshots\\shot.png"],
    ["a data URI (the case this exists to catch)", "data:image/png;base64,iVBORw0KGgo="],
    ["something implausibly long", `screenshots/${"a".repeat(400)}.png`],
  ])("rejects %s", (_label, ref) => {
    expect(isPlausibleRelativeImageRef(ref)).toBe(false);
  });
});
