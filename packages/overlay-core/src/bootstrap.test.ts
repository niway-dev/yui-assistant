import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bootstrapDefaultProfiles, DEFAULT_PROFILE_SEEDS } from "./bootstrap";
import { deriveProfileSlug, listProfiles, writeProfileDocument } from "./profile";

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-bootstrap-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

describe("DEFAULT_PROFILE_SEEDS", () => {
  it("is exactly interview and meeting (D7 / 09 §5)", () => {
    expect(DEFAULT_PROFILE_SEEDS.map((seed) => seed.slug)).toEqual(["interview", "meeting"]);
  });

  it.each(DEFAULT_PROFILE_SEEDS)("$displayName derives the slug $slug", (seed) => {
    expect(deriveProfileSlug(seed.displayName)).toBe(seed.slug);
  });
});

describe("bootstrapDefaultProfiles", () => {
  it("creates both default profiles on an empty profiles root", async () => {
    const result = await bootstrapDefaultProfiles(profilesRoot);
    expect(result.created.sort()).toEqual(["interview", "meeting"]);
    const summaries = await listProfiles(profilesRoot);
    expect(summaries.map((s) => s.slug).sort()).toEqual(["interview", "meeting"]);
  });

  it("is idempotent: a second call creates nothing more", async () => {
    await bootstrapDefaultProfiles(profilesRoot);
    const second = await bootstrapDefaultProfiles(profilesRoot);
    expect(second.created).toEqual([]);
    const summaries = await listProfiles(profilesRoot);
    expect(summaries).toHaveLength(2);
  });

  it("does not resurrect a deleted seed passed in excludedSlugs", async () => {
    const result = await bootstrapDefaultProfiles(profilesRoot, {
      excludedSlugs: ["meeting"],
    });
    expect(result.created).toEqual(["interview"]);
    expect((await listProfiles(profilesRoot)).map((profile) => profile.slug)).toEqual([
      "interview",
    ]);

    const fromArray = await bootstrapDefaultProfiles(profilesRoot, ["meeting"]);
    expect(fromArray.created).toEqual([]);
  });

  it("leaves an already-customised default profile untouched", async () => {
    const first = await bootstrapDefaultProfiles(profilesRoot);
    const interview = first.profiles.find((p) => p.slug === "interview")!;
    await writeProfileDocument(
      profilesRoot,
      "interview",
      { ...interview, name: "My Custom Interview Notes" },
      interview.revision,
    );

    await bootstrapDefaultProfiles(profilesRoot);

    const summaries = await listProfiles(profilesRoot);
    const interviewSummary = summaries.find((s) => s.slug === "interview");
    expect(interviewSummary?.name).toBe("My Custom Interview Notes");
  });
});
