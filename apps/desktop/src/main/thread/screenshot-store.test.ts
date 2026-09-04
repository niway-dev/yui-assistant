import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  readScreenshotAsDataUrl,
  resolveScreenshotsRoot,
  saveScreenshotPng,
} from "./screenshot-store";

let userData: string;

beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "overlay-desktop-screenshot-store-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("resolveScreenshotsRoot", () => {
  it("resolves under the given userData path, matching every other store in this app", () => {
    expect(resolveScreenshotsRoot(userData)).toBe(join(userData, "screenshots"));
  });
});

describe("saveScreenshotPng", () => {
  it("writes the real bytes to disk and returns a relative imageRef, never an absolute one", async () => {
    const root = resolveScreenshotsRoot(userData);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); // real PNG magic bytes

    const saved = await saveScreenshotPng(root, png, 1_700_000_000_000);

    expect(saved.imageRef.startsWith("screenshots/")).toBe(true);
    expect(saved.imageRef).not.toContain(userData);
    // The ref scheme is forward-slash on every platform (`screenshot-ref.ts`:
    // never `path.join`), so a backslash is the tell-tale of an OS path
    // leaking in — on Windows too, where `sep` itself is the backslash. The
    // previous `sep === "/" ? "\\" : "/"` asserted the opposite on Windows and
    // failed there for a correct ref.
    expect(saved.imageRef).not.toContain("\\");
    expect(saved.absolutePath).toBe(join(root, saved.imageRef.slice("screenshots/".length)));

    const onDisk = await readFile(saved.absolutePath);
    expect(onDisk.equals(png)).toBe(true);
  });

  it("creates the screenshots directory when it does not exist yet", async () => {
    const root = resolveScreenshotsRoot(userData);
    const saved = await saveScreenshotPng(root, Buffer.from("fake-png"), 1);
    await expect(readFile(saved.absolutePath)).resolves.toBeInstanceOf(Buffer);
  });

  it("gives two screenshots taken at the exact same millisecond distinct filenames (random-token collision resistance)", async () => {
    const root = resolveScreenshotsRoot(userData);
    const first = await saveScreenshotPng(root, Buffer.from("a"), 42);
    const second = await saveScreenshotPng(root, Buffer.from("b"), 42);
    expect(first.imageRef).not.toBe(second.imageRef);
  });
});

describe("readScreenshotAsDataUrl", () => {
  it("round-trips a saved screenshot as a data: URL", async () => {
    const root = resolveScreenshotsRoot(userData);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const saved = await saveScreenshotPng(root, png, 7);

    const dataUrl = await readScreenshotAsDataUrl(root, saved.imageRef);

    expect(dataUrl).toBe(`data:image/png;base64,${png.toString("base64")}`);
  });

  it("returns null for a file that does not exist, without throwing", async () => {
    const root = resolveScreenshotsRoot(userData);
    await expect(
      readScreenshotAsDataUrl(root, "screenshots/does-not-exist.png"),
    ).resolves.toBeNull();
  });

  it.each([
    ["an absolute path", "/etc/passwd"],
    ["a ref outside the screenshots prefix", "profiles/interview/profile.md"],
    ["a nested path under the prefix (traversal shape)", "screenshots/../secrets.png"],
    ["a data URI", "data:image/png;base64,AAAA"],
    ["the bare prefix with nothing after it", "screenshots/"],
  ])("rejects %s before ever touching the filesystem", async (_label, imageRef) => {
    const root = resolveScreenshotsRoot(userData);
    await expect(readScreenshotAsDataUrl(root, imageRef)).resolves.toBeNull();
  });
});
