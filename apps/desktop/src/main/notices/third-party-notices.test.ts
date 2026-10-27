import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { noticesRoot, readThirdPartyNotices } from "./third-party-notices";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "notices-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function seed(root: string): Promise<void> {
  await mkdir(join(root, "licenses"), { recursive: true });
  await writeFile(join(root, "THIRD_PARTY_NOTICES.md"), "# Notices\nParakeet CC-BY-4.0\n");
  await writeFile(join(root, "licenses", "Apache-2.0.txt"), "Apache License text");
  await writeFile(join(root, "licenses", "OFL-1.1-Geist.txt"), "OFL text");
}

describe("noticesRoot", () => {
  it("prefers the packaged Resources folder when it holds the notices", async () => {
    const resources = join(dir, "Resources");
    await seed(resources);
    expect(
      noticesRoot({
        resourcesPath: resources,
        appPath: join(dir, "apps", "desktop"),
      }),
    ).toBe(resources);
  });

  it("falls back to the repository root in development", async () => {
    const appPath = join(dir, "repo", "apps", "desktop");
    await mkdir(appPath, { recursive: true });
    await seed(join(dir, "repo"));
    expect(noticesRoot({ resourcesPath: join(dir, "electron-resources"), appPath })).toBe(
      join(dir, "repo"),
    );
  });

  it("is null when neither place has the file", () => {
    expect(noticesRoot({ resourcesPath: undefined, appPath: join(dir, "nowhere") })).toBeNull();
  });
});

describe("readThirdPartyNotices", () => {
  it("returns the notices followed by every license text, in name order", async () => {
    await seed(dir);
    const text = await readThirdPartyNotices({
      resourcesPath: dir,
      appPath: "/nope",
    });
    expect(text).toContain("Parakeet CC-BY-4.0");
    expect(text).toContain("Apache-2.0.txt");
    expect(text!.indexOf("Apache License text")).toBeLessThan(text!.indexOf("OFL text"));
  });

  it("returns null when the notices cannot be found", async () => {
    expect(await readThirdPartyNotices({ resourcesPath: undefined, appPath: dir })).toBeNull();
  });

  it("throws a non-ENOENT read error instead of reporting not found", async () => {
    await mkdir(join(dir, "THIRD_PARTY_NOTICES.md"), { recursive: true }); // a directory: EISDIR
    await expect(readThirdPartyNotices({ resourcesPath: dir, appPath: "/nope" })).rejects.toThrow(
      /EISDIR/,
    );
  });
});
