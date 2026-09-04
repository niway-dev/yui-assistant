import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProfile, writeNote } from "./profile";
import { searchProfileNotes } from "./profile-notes-tool";

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-notes-tool-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

describe("searchProfileNotes (09 §6's one safe, read-only tool)", () => {
  it("finds matching lines across multiple notes, case-insensitively", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(
      profilesRoot,
      profile.slug,
      "cv.md",
      "# CV\nCurrent salary: $120k\nYears of experience: 8\n",
      null,
    );
    await writeNote(
      profilesRoot,
      profile.slug,
      "figures.md",
      "# Figures\nTarget SALARY range: $130k-$150k\n",
      null,
    );

    const result = await searchProfileNotes(profilesRoot, profile.slug, "salary");

    expect(result.query).toBe("salary");
    expect(result.matches).toEqual([
      { filename: "cv.md", snippet: "Current salary: $120k" },
      { filename: "figures.md", snippet: "Target SALARY range: $130k-$150k" },
    ]);
  });

  it("returns no matches when nothing matches", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, profile.slug, "cv.md", "Nothing relevant here.\n", null);

    const result = await searchProfileNotes(profilesRoot, profile.slug, "budget");

    expect(result.matches).toEqual([]);
  });

  it("caps a single note's snippet at three matching lines", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(
      profilesRoot,
      profile.slug,
      "notes.md",
      "budget line one\nbudget line two\nbudget line three\nbudget line four\n",
      null,
    );

    const result = await searchProfileNotes(profilesRoot, profile.slug, "budget");

    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]?.snippet.split("\n")).toEqual([
      "budget line one",
      "budget line two",
      "budget line three",
    ]);
  });

  it("returns no matches (and touches no note) for a blank query", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, profile.slug, "cv.md", "salary: $120k\n", null);

    const result = await searchProfileNotes(profilesRoot, profile.slug, "   ");

    expect(result.matches).toEqual([]);
  });

  it("returns no matches for a profile with no notes at all", async () => {
    const profile = await createProfile(profilesRoot, { name: "Empty" });

    const result = await searchProfileNotes(profilesRoot, profile.slug, "anything");

    expect(result.matches).toEqual([]);
  });
});
