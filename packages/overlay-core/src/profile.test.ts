import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RevisionMismatchError } from "./atomic-file";
import { BASE_INSTRUCTIONS } from "./base-instructions";
import {
  CONTEXT_DIRNAME,
  createProfile,
  deleteNote,
  deleteProfile,
  deriveProfileSlug,
  isValidNoteFilename,
  isValidProfileSlug,
  listNotes,
  listProfiles,
  profileExists,
  readChecklist,
  readHistory,
  readNote,
  readProfileDocument,
  writeChecklist,
  writeHistory,
  writeNote,
  writeProfileDocument,
} from "./profile";

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-profiles-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

describe("deriveProfileSlug", () => {
  it.each([
    ["Interview", "interview"],
    ["Meeting", "meeting"],
    ["  Client Meeting  ", "client-meeting"],
    ["Q3 Review!!", "q3-review"],
    ["Über Café", "ber-caf"],
    ["---", ""],
  ])("derives %j -> %j", (input, expected) => {
    expect(deriveProfileSlug(input)).toBe(expected);
  });
});

describe("isValidProfileSlug / isValidNoteFilename", () => {
  it("accepts a well-formed slug", () => {
    expect(isValidProfileSlug("client-meeting")).toBe(true);
  });

  it.each(["../escape", "Interview", "has space", "", "trailing-", "-leading"])(
    "rejects %j",
    (candidate) => {
      expect(isValidProfileSlug(candidate)).toBe(false);
    },
  );

  it("accepts a well-formed note filename", () => {
    expect(isValidNoteFilename("cv.md")).toBe(true);
  });

  it.each(["CV.md", "My Notes.md", "résumé.md", "notes (v2).md", "a..b.md"])(
    "accepts a note filename listNotes can show: %j",
    (candidate) => {
      expect(isValidNoteFilename(candidate)).toBe(true);
    },
  );

  it.each([
    ".md",
    ".hidden.md",
    "..md",
    "a\\b.md",
    "a:b.md",
    "bad\u0000.md",
    "x".repeat(130) + ".md",
  ])("rejects an unsafe or unrepresentable note filename: %j", (candidate) => {
    expect(isValidNoteFilename(candidate)).toBe(false);
  });

  it.each(["../../etc/passwd.md", "/abs.md", "no-extension", "sub/dir.md", ""])(
    "rejects a note filename that could escape context/: %j",
    (candidate) => {
      expect(isValidNoteFilename(candidate)).toBe(false);
    },
  );
});

describe("notes with names a person chose by hand", () => {
  it("every note listNotes returns can be read, rewritten and deleted by its own filename", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    const dir = join(profilesRoot, created.slug, CONTEXT_DIRNAME);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "My Notes.md"), "spaces");
    await writeFile(join(dir, "CV.md"), "upper");
    await writeFile(join(dir, ".hidden.md"), "hidden");
    await writeFile(join(dir, "readme.txt"), "not a note");

    const notes = await listNotes(profilesRoot, created.slug);
    expect(notes.map((n) => n.filename)).toEqual(["CV.md", "My Notes.md"]);

    for (const note of notes) {
      const updated = await writeNote(
        profilesRoot,
        created.slug,
        note.filename,
        "edited",
        note.revision,
      );
      expect(updated.revision).not.toBe(note.revision);
      expect((await readNote(profilesRoot, created.slug, note.filename))?.content).toBe("edited");
      await deleteNote(profilesRoot, created.slug, note.filename, {
        confirmed: true,
      });
      expect(await readNote(profilesRoot, created.slug, note.filename)).toBeNull();
    }
  });
});

describe("createProfile", () => {
  it("creates the full folder shape and seeds BASE_INSTRUCTIONS by default", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    expect(created.slug).toBe("interview");
    expect(created.name).toBe("Interview");
    expect(created.confidential).toBe(false);
    expect(created.model).toBeUndefined();
    expect(created.instructions).toBe(BASE_INSTRUCTIONS);

    const entries = await readdir(join(profilesRoot, "interview"));
    expect(entries.sort()).toEqual(["checklist.md", "context", "history.md", "profile.md"]);
  });

  it("respects an explicit instructions/model/confidential/icon override", async () => {
    const created = await createProfile(profilesRoot, {
      name: "Confidential Client",
      confidential: true,
      model: "local-model",
      icon: "briefcase",
      instructions: "Custom instructions.",
    });
    expect(created.confidential).toBe(true);
    expect(created.model).toBe("local-model");
    expect(created.icon).toBe("briefcase");
    expect(created.instructions).toBe("Custom instructions.");
  });

  it("stores no icon line when none is chosen, and lists the stored one", async () => {
    const plain = await createProfile(profilesRoot, { name: "Plain" });
    expect(plain.icon).toBeUndefined();
    await createProfile(profilesRoot, { name: "Study group", icon: "graduation-cap" });
    const summaries = await listProfiles(profilesRoot);
    expect(summaries.map((s) => [s.slug, s.icon])).toEqual([
      ["plain", undefined],
      ["study-group", "graduation-cap"],
    ]);
  });

  it("reports how many context notes each profile holds, 0 when context/ is missing", async () => {
    await createProfile(profilesRoot, { name: "Two Notes" });
    await createProfile(profilesRoot, { name: "No Notes" });
    await createProfile(profilesRoot, { name: "No Dir" });
    await writeNote(profilesRoot, "two-notes", "a.md", "A", null);
    await writeNote(profilesRoot, "two-notes", "b.md", "B", null);
    await writeFile(join(profilesRoot, "two-notes", "context", "ignored.txt"), "x", "utf8");
    await rm(join(profilesRoot, "no-dir", "context"), { recursive: true, force: true });

    const summaries = await listProfiles(profilesRoot);
    expect(summaries.map((s) => [s.slug, s.noteCount])).toEqual([
      ["no-dir", 0],
      ["no-notes", 0],
      ["two-notes", 2],
    ]);
    expect((await listNotes(profilesRoot, "two-notes")).length).toBe(2);
  });

  it("rejects an empty name", async () => {
    await expect(createProfile(profilesRoot, { name: "   " })).rejects.toThrow(/non-empty name/);
  });

  it("rejects a name that derives no usable slug", async () => {
    await expect(createProfile(profilesRoot, { name: "---" })).rejects.toThrow(/usable slug/);
  });

  it("rejects a colliding slug rather than disambiguating one", async () => {
    await createProfile(profilesRoot, { name: "Interview" });
    await expect(createProfile(profilesRoot, { name: "Interview" })).rejects.toThrow(
      /already exists/,
    );
  });

  it("never leaves a partially-built directory visible under the real slug on failure", async () => {
    await createProfile(profilesRoot, { name: "Interview" });
    await expect(createProfile(profilesRoot, { name: "Interview" })).rejects.toThrow();
    // Exactly one "interview" directory, no stray .tmp-create-* leftovers.
    const entries = await readdir(profilesRoot);
    expect(entries).toEqual(["interview"]);
  });

  it("a leftover temp directory from an interrupted create is invisible to listProfiles", async () => {
    await createProfile(profilesRoot, { name: "Interview" });
    // Simulate a crash between mkdir(tmpDir) and rename(tmpDir, finalDir).
    await mkdir(join(profilesRoot, ".tmp-create-deadbeef0000", "context"), {
      recursive: true,
    });
    await writeFile(
      join(profilesRoot, ".tmp-create-deadbeef0000", "profile.md"),
      "---\n---\n",
      "utf8",
    );

    const summaries = await listProfiles(profilesRoot);
    expect(summaries.map((s) => s.slug)).toEqual(["interview"]);
  });
});

describe("readProfileDocument / writeProfileDocument", () => {
  it("round-trips name/confidential/model/icon/instructions", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await writeProfileDocument(
      profilesRoot,
      created.slug,
      {
        name: "Interview",
        confidential: true,
        model: "gpt-5",
        icon: "handshake",
        instructions: "Updated instructions.",
        unknownFrontmatterLines: created.unknownFrontmatterLines,
      },
      created.revision,
    );

    const reread = await readProfileDocument(profilesRoot, created.slug);
    expect(reread).toMatchObject({
      name: "Interview",
      confidential: true,
      model: "gpt-5",
      icon: "handshake",
      instructions: "Updated instructions.",
    });
  });

  it("audioSaving defaults to 'default' and writes no key until a profile chooses Always or Never", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    expect(created.audioSaving).toBe("default");
    const raw = await readFile(join(profilesRoot, created.slug, "profile.md"), "utf8");
    expect(raw).not.toContain("audioSaving");
  });

  it.each(["always", "never"] as const)("round-trips audioSaving: %s", async (audioSaving) => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await writeProfileDocument(
      profilesRoot,
      created.slug,
      {
        name: "Interview",
        confidential: false,
        audioSaving,
        instructions: created.instructions,
        unknownFrontmatterLines: created.unknownFrontmatterLines,
      },
      created.revision,
    );

    expect((await readProfileDocument(profilesRoot, created.slug))?.audioSaving).toBe(audioSaving);
    const summaries = await listProfiles(profilesRoot);
    expect(summaries[0]?.audioSaving).toBe(audioSaving);
  });

  it("an unrecognised audioSaving value reads as 'default' and survives as an unmanaged line", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    const path = join(profilesRoot, created.slug, "profile.md");
    await writeFile(path, "---\nname: Interview\naudioSaving: sometimes\n---\nBody", "utf8");
    const odd = await readProfileDocument(profilesRoot, created.slug);
    expect(odd?.audioSaving).toBe("default");
    expect(odd?.unknownFrontmatterLines).toContain("audioSaving: sometimes");
  });

  it("preserves an unknown hand-written frontmatter key across an app-driven write", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    // Hand-edit the file on disk to add an unmanaged key, as a person would in their own editor.
    const filePath = join(profilesRoot, created.slug, "profile.md");
    const handEdited = `---\nname: Interview\nconfidential: false\ncustom-tag: keep-me\n---\n${BASE_INSTRUCTIONS}`;
    await writeFile(filePath, handEdited, "utf8");

    const readBack = await readProfileDocument(profilesRoot, created.slug);
    expect(readBack?.unknownFrontmatterLines).toEqual(["custom-tag: keep-me"]);

    // The app now edits only the instructions, passing through what it read.
    await writeProfileDocument(
      profilesRoot,
      created.slug,
      { ...readBack!, instructions: "New instructions." },
      readBack!.revision,
    );

    const final = await readProfileDocument(profilesRoot, created.slug);
    expect(final?.unknownFrontmatterLines).toEqual(["custom-tag: keep-me"]);
    expect(final?.instructions).toBe("New instructions.");
  });

  it("rejects a write against a stale revision (manual edit outside the app wins the race)", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    // A concurrent hand-edit happens after `created` was read.
    await writeProfileDocument(
      profilesRoot,
      created.slug,
      { ...created, name: "Interview (hand-edited)" },
      created.revision,
    );

    await expect(
      writeProfileDocument(
        profilesRoot,
        created.slug,
        { ...created, name: "Interview (app draft)" },
        created.revision,
      ),
    ).rejects.toBeInstanceOf(RevisionMismatchError);

    const current = await readProfileDocument(profilesRoot, created.slug);
    expect(current?.name).toBe("Interview (hand-edited)");
  });

  it("renaming a profile (changing name) never touches the slug or folder path", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await writeProfileDocument(
      profilesRoot,
      created.slug,
      { ...created, name: "Something Completely Different" },
      created.revision,
    );

    // The folder is still "interview" — the slug never followed the name.
    const entries = await readdir(profilesRoot);
    expect(entries).toEqual(["interview"]);

    const reread = await readProfileDocument(profilesRoot, "interview");
    expect(reread?.slug).toBe("interview");
    expect(reread?.name).toBe("Something Completely Different");
  });

  it("returns null for a slug with no profile.md", async () => {
    expect(await readProfileDocument(profilesRoot, "nonexistent")).toBeNull();
  });
});

describe("hand-edit / app-edit convergence (Phase 6 exit criterion)", () => {
  it("a profile written entirely by hand on disk reads back identically to one written through the API", async () => {
    // "Hand-editing on disk": write the folder directly with fs, the way a
    // person would in their own editor, bypassing createProfile entirely.
    const dir = join(profilesRoot, "hand-made");
    await mkdir(join(dir, CONTEXT_DIRNAME), { recursive: true });
    await writeFile(
      join(dir, "profile.md"),
      "---\nname: Hand Made\nconfidential: true\nmodel: local-model\n---\nHand-written instructions.",
      "utf8",
    );
    await writeFile(join(dir, "checklist.md"), "- Ask about scope\n- Confirm budget\n", "utf8");
    await writeFile(join(dir, "history.md"), "", "utf8");

    // Read through the same API the editor would use.
    const doc = await readProfileDocument(profilesRoot, "hand-made");
    const checklist = await readChecklist(profilesRoot, "hand-made");

    expect(doc).toMatchObject({
      slug: "hand-made",
      name: "Hand Made",
      confidential: true,
      model: "local-model",
      instructions: "Hand-written instructions.",
    });
    expect(checklist.items.map((item) => item.text)).toEqual(["Ask about scope", "Confirm budget"]);

    // Now edit through the API (as the editor would) and confirm disk agrees.
    await writeProfileDocument(
      profilesRoot,
      "hand-made",
      { ...doc!, confidential: false },
      doc!.revision,
    );
    const rereadFromDisk = await readProfileDocument(profilesRoot, "hand-made");
    expect(rereadFromDisk?.confidential).toBe(false);
    expect(rereadFromDisk?.name).toBe("Hand Made"); // untouched fields survive the round trip
  });
});

describe("checklist read/write", () => {
  it("reads an empty checklist (createProfile already wrote an empty checklist.md)", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    const checklist = await readChecklist(profilesRoot, created.slug);
    expect(checklist).toEqual({ items: [], revision: expect.any(String) });
  });

  it("readChecklist reports a null revision when checklist.md genuinely does not exist", async () => {
    // Exercises the "missing file" branch directly, independent of createProfile's own bootstrap write.
    const dir = join(profilesRoot, "bare");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "profile.md"), "---\nname: Bare\n---\n", "utf8");
    expect(await readChecklist(profilesRoot, "bare")).toEqual({
      items: [],
      revision: null,
    });
  });

  it("round-trips items with stable ids", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    const before = await readChecklist(profilesRoot, created.slug);
    await writeChecklist(
      profilesRoot,
      created.slug,
      [
        { id: "placeholder-a", text: "Ask about budget" },
        { id: "placeholder-b", text: "Confirm timeline" },
      ],
      before.revision,
    );
    const after = await readChecklist(profilesRoot, created.slug);
    expect(after.items.map((item) => item.text)).toEqual(["Ask about budget", "Confirm timeline"]);
  });
});

describe("notes (context/*.md)", () => {
  it("lists no notes for a freshly created profile", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    expect(await listNotes(profilesRoot, created.slug)).toEqual([]);
  });

  it("writes, reads back, lists, and deletes a note", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, created.slug, "cv.md", "My CV content.", null);

    const note = await readNote(profilesRoot, created.slug, "cv.md");
    expect(note).toMatchObject({
      filename: "cv.md",
      content: "My CV content.",
    });

    const notes = await listNotes(profilesRoot, created.slug);
    expect(notes.map((n) => n.filename)).toEqual(["cv.md"]);

    await deleteNote(profilesRoot, created.slug, "cv.md", { confirmed: true });
    expect(await readNote(profilesRoot, created.slug, "cv.md")).toBeNull();
  });

  it("refuses to delete a note without explicit confirmation", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, created.slug, "cv.md", "content", null);
    await expect(
      deleteNote(profilesRoot, created.slug, "cv.md", { confirmed: false }),
    ).rejects.toThrow(/confirmation/);
    expect(await readNote(profilesRoot, created.slug, "cv.md")).not.toBeNull();
  });

  it("rejects a note filename shaped like a path-traversal attempt", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await expect(writeNote(profilesRoot, created.slug, "../../evil.md", "x", null)).rejects.toThrow(
      /invalid note filename/,
    );
  });
});

describe("history.md", () => {
  it("reads empty content with a real revision right after profile creation", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    const history = await readHistory(profilesRoot, created.slug);
    expect(history.content).toBe("");
    expect(history.revision).not.toBeNull();
  });

  it("writes and reads back full content, revisioned", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    const before = await readHistory(profilesRoot, created.slug);
    await writeHistory(
      profilesRoot,
      created.slug,
      "## 2026-09-01\nDigest text.\n",
      before.revision,
    );
    const after = await readHistory(profilesRoot, created.slug);
    expect(after.content).toBe("## 2026-09-01\nDigest text.\n");
  });
});

describe("listProfiles / profileExists", () => {
  it("returns an empty list for a profiles root that does not exist yet", async () => {
    const missingRoot = join(profilesRoot, "does-not-exist-yet");
    expect(await listProfiles(missingRoot)).toEqual([]);
    expect(await profileExists(missingRoot, "interview")).toBe(false);
  });

  it("lists every created profile, sorted by display name", async () => {
    await createProfile(profilesRoot, { name: "Zeta Meeting" });
    await createProfile(profilesRoot, { name: "Alpha Meeting" });
    const summaries = await listProfiles(profilesRoot);
    expect(summaries.map((s) => s.name)).toEqual(["Alpha Meeting", "Zeta Meeting"]);
  });

  it("reports existence correctly for a real vs. an invalid/missing slug", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    expect(await profileExists(profilesRoot, created.slug)).toBe(true);
    expect(await profileExists(profilesRoot, "no-such-profile")).toBe(false);
    expect(await profileExists(profilesRoot, "../escape")).toBe(false);
  });
});

describe("deleteProfile", () => {
  it("refuses to delete without explicit confirmation", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await expect(deleteProfile(profilesRoot, created.slug, { confirmed: false })).rejects.toThrow(
      /confirmation/,
    );
    expect(await profileExists(profilesRoot, created.slug)).toBe(true);
  });

  it("deletes the whole folder when explicitly confirmed", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await deleteProfile(profilesRoot, created.slug, { confirmed: true });
    expect(await profileExists(profilesRoot, created.slug)).toBe(false);
    expect(await listProfiles(profilesRoot)).toEqual([]);
  });

  it("throws for a slug that does not exist, even with confirmation", async () => {
    await expect(
      deleteProfile(profilesRoot, "no-such-profile", { confirmed: true }),
    ).rejects.toThrow(/no profile found/);
  });
});
