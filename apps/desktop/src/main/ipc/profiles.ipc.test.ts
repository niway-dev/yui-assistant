import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProfileDocument } from "@invisible-assistant/overlay-core/profile";
import { ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ProfileChecklistDto,
  ProfileDocumentDto,
  ProfileEditorSnapshotDto,
  ProfileNoteDto,
  ProfileOperationResult,
  ProfileSummaryDto,
} from "@shared/types";
import { registerProfilesIpc } from "./profiles.ipc";

/**
 * Mirrors `permissions.test.ts`/`global-shortcuts.test.ts`'s established
 * pattern for unit-testing a file that has to call live Electron APIs
 * (`ipcMain.handle`) without a live Electron process — the mock captures
 * every registered handler by channel name so the test can invoke them
 * directly, exactly as the real preload bridge would.
 */
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function getHandlers(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    handlers.set(call[0] as string, call[1] as Handler);
  }
  return handlers;
}

let profilesRoot: string;
let handlers: Map<string, Handler>;
let isSessionActive: () => boolean;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-desktop-profiles-ipc-"));
  vi.mocked(ipcMain.handle).mockClear();
  isSessionActive = () => false;
  registerProfilesIpc({
    profilesRoot,
    isSessionActive: () => isSessionActive(),
  });
  handlers = getHandlers();
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return handler({}, ...args) as Promise<T>;
}

describe("registerProfilesIpc — input validation (path traversal / malformed input rejected before touching disk)", () => {
  it("profiles:get rejects a non-slug string outright", async () => {
    await expect(invoke("profiles:get", "../../etc/passwd")).rejects.toThrow(/valid profile slug/);
  });

  it("profiles:get rejects a slug containing a path separator", async () => {
    await expect(invoke("profiles:get", "a/b")).rejects.toThrow(/valid profile slug/);
  });

  it("profiles:update-note rejects a note filename shaped like a path-traversal attempt", async () => {
    await expect(
      invoke("profiles:update-note", {
        slug: "interview",
        filename: "../../evil.md",
        content: "x",
        expectedRevision: null,
      }),
    ).rejects.toThrow(/valid note filename/);
  });

  it("profiles:create rejects a non-string name", async () => {
    await expect(invoke("profiles:create", { name: 42 })).rejects.toThrow(
      /expected "name" to be a string/,
    );
  });

  it("profiles:update-document rejects a missing unknownFrontmatterLines field", async () => {
    await expect(
      invoke("profiles:update-document", {
        slug: "interview",
        name: "Interview",
        confidential: false,
        instructions: "x",
        expectedRevision: null,
      }),
    ).rejects.toThrow(/unknownFrontmatterLines/);
  });
});

describe("registerProfilesIpc — notes the person named by hand", () => {
  it("a note listed by profiles:get can be edited and deleted with the filename it was listed under", async () => {
    await invoke("profiles:create", { name: "Interview" });
    const dir = join(profilesRoot, "interview", "context");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "Resume Notes.md"), "original");

    const snapshot = await invoke<ProfileEditorSnapshotDto | null>("profiles:get", "interview");
    const note = snapshot?.notes[0];
    expect(note?.filename).toBe("Resume Notes.md");

    const updated = await invoke<ProfileOperationResult<{ revision: string }>>(
      "profiles:update-note",
      {
        slug: "interview",
        filename: note?.filename,
        content: "edited",
        expectedRevision: note?.revision,
      },
    );
    expect(updated.ok).toBe(true);

    const created = await invoke<ProfileOperationResult<unknown>>("profiles:update-note", {
      slug: "interview",
      filename: "Call Prep.md",
      content: "",
      expectedRevision: null,
    });
    expect(created.ok).toBe(true);

    for (const filename of ["Resume Notes.md", "Call Prep.md"]) {
      const deleted = await invoke<ProfileOperationResult<undefined>>("profiles:delete-note", {
        slug: "interview",
        filename,
        confirmed: true,
      });
      expect(deleted.ok).toBe(true);
    }
  });
});

describe("registerProfilesIpc — profiles:list noteCount", () => {
  it("reports the number of context notes a profile holds", async () => {
    await invoke("profiles:create", { name: "Interview" });
    await invoke("profiles:create", { name: "Empty" });
    const dir = join(profilesRoot, "interview", "context");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "cv.md"), "one");
    await writeFile(join(dir, "goals.md"), "two");

    const summaries = await invoke<ProfileSummaryDto[]>("profiles:list");
    expect(summaries.map((s) => [s.slug, s.noteCount])).toEqual([
      ["empty", 0],
      ["interview", 2],
    ]);
  });
});

describe("registerProfilesIpc — full round trip through the registered handlers", () => {
  it("create -> list -> get -> update-document -> update-checklist -> update-note -> delete-note -> delete", async () => {
    const created = await invoke<ProfileOperationResult<ProfileDocumentDto>>("profiles:create", {
      name: "Interview",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("unreachable");
    expect(created.value.slug).toBe("interview");

    const summaries = await invoke<ProfileSummaryDto[]>("profiles:list");
    expect(summaries.map((s) => s.slug)).toEqual(["interview"]);

    const snapshot = await invoke<ProfileEditorSnapshotDto | null>("profiles:get", "interview");
    expect(snapshot?.document.name).toBe("Interview");
    expect(snapshot?.notes).toEqual([]);
    expect(snapshot?.checklist).toEqual({
      text: "",
      revision: expect.any(String),
    });

    const updatedDoc = await invoke<ProfileOperationResult<ProfileDocumentDto>>(
      "profiles:update-document",
      {
        slug: "interview",
        name: "Interview (renamed)",
        confidential: true,
        audioSaving: "never",
        instructions: "New instructions.",
        unknownFrontmatterLines: [],
        expectedRevision: created.value.revision,
      },
    );
    expect(updatedDoc.ok).toBe(true);
    if (!updatedDoc.ok) throw new Error("unreachable");
    expect(updatedDoc.value.name).toBe("Interview (renamed)");
    expect(updatedDoc.value.confidential).toBe(true);
    expect(updatedDoc.value.audioSaving).toBe("never");
    const afterSave = await invoke<ProfileSummaryDto[]>("profiles:list");
    expect(afterSave[0]?.audioSaving).toBe("never");

    const updatedChecklist = await invoke<ProfileOperationResult<ProfileChecklistDto>>(
      "profiles:update-checklist",
      {
        slug: "interview",
        text: "- Ask about budget\n- Confirm timeline\n",
        // createProfile already wrote an (empty) checklist.md, so the
        // expected revision is the snapshot's, not null (null means "must
        // not exist yet").
        expectedRevision: snapshot?.checklist.revision ?? null,
      },
    );
    expect(updatedChecklist.ok).toBe(true);
    if (!updatedChecklist.ok) throw new Error("unreachable");
    expect(updatedChecklist.value.text).toBe("- Ask about budget\n- Confirm timeline\n");

    const createdNote = await invoke<ProfileOperationResult<ProfileNoteDto>>(
      "profiles:update-note",
      {
        slug: "interview",
        filename: "cv.md",
        content: "My CV.",
        expectedRevision: null,
      },
    );
    expect(createdNote.ok).toBe(true);
    if (!createdNote.ok) throw new Error("unreachable");
    expect(createdNote.value).toMatchObject({
      filename: "cv.md",
      content: "My CV.",
    });

    const deletedNote = await invoke<ProfileOperationResult<undefined>>("profiles:delete-note", {
      slug: "interview",
      filename: "cv.md",
      confirmed: true,
    });
    expect(deletedNote.ok).toBe(true);

    const deleted = await invoke<ProfileOperationResult<undefined>>("profiles:delete", {
      slug: "interview",
      confirmed: true,
    });
    expect(deleted.ok).toBe(true);

    expect(await invoke<ProfileSummaryDto[]>("profiles:list")).toEqual([]);
  });

  it("profiles:get returns null for a slug with no profile", async () => {
    expect(await invoke("profiles:get", "no-such-profile")).toBeNull();
  });
});

describe("registerProfilesIpc — revision conflict surfaces `current`, never throws across the boundary", () => {
  it("profiles:update-document returns a revision-conflict result carrying the on-disk document", async () => {
    const created = await invoke<ProfileOperationResult<ProfileDocumentDto>>("profiles:create", {
      name: "Interview",
    });
    if (!created.ok) throw new Error("unreachable");

    // Someone else changes the document after `created` was read.
    await invoke<ProfileOperationResult<ProfileDocumentDto>>("profiles:update-document", {
      slug: "interview",
      name: "Interview (changed elsewhere)",
      confidential: false,
      instructions: created.value.instructions,
      unknownFrontmatterLines: [],
      expectedRevision: created.value.revision,
    });

    const conflicted = await invoke<ProfileOperationResult<ProfileDocumentDto>>(
      "profiles:update-document",
      {
        slug: "interview",
        name: "My stale draft",
        confidential: false,
        instructions: "stale",
        unknownFrontmatterLines: [],
        expectedRevision: created.value.revision, // stale on purpose
      },
    );

    expect(conflicted.ok).toBe(false);
    if (conflicted.ok) throw new Error("unreachable");
    expect(conflicted.error.kind).toBe("revision-conflict");
    expect(conflicted.current?.name).toBe("Interview (changed elsewhere)");

    // The stale write must never have applied.
    const onDisk = await readProfileDocument(profilesRoot, "interview");
    expect(onDisk?.name).toBe("Interview (changed elsewhere)");
  });
});

describe("registerProfilesIpc — collision and confirmation guards", () => {
  it("profiles:create returns a collision error for an already-taken slug, not a thrown error", async () => {
    await invoke("profiles:create", { name: "Interview" });
    const second = await invoke<ProfileOperationResult<ProfileDocumentDto>>("profiles:create", {
      name: "Interview",
    });
    expect(second.ok).toBe(false);
    if (second.ok) throw new Error("unreachable");
    expect(second.error.kind).toBe("collision");
  });

  it("profiles:delete refuses without confirmed: true, and the profile survives", async () => {
    await invoke("profiles:create", { name: "Interview" });
    const result = await invoke<ProfileOperationResult<undefined>>("profiles:delete", {
      slug: "interview",
      confirmed: false,
    });
    expect(result.ok).toBe(false);
    const summaries = await invoke<ProfileSummaryDto[]>("profiles:list");
    expect(summaries.map((s) => s.slug)).toEqual(["interview"]);
  });
});

describe("registerProfilesIpc — the Phase 8/9 lock seam", () => {
  it("every mutating call is rejected with a `locked` error while isSessionActive() is true, and no write happens", async () => {
    await invoke("profiles:create", { name: "Interview" });
    isSessionActive = () => true;

    const createAttempt = await invoke<ProfileOperationResult<ProfileDocumentDto>>(
      "profiles:create",
      {
        name: "Meeting",
      },
    );
    expect(createAttempt).toEqual({
      ok: false,
      error: { kind: "locked", message: expect.any(String) },
    });

    const summaries = await invoke<ProfileSummaryDto[]>("profiles:list");
    expect(summaries.map((s) => s.slug)).toEqual(["interview"]); // list still works; only mutation is gated

    expect(await invoke("profiles:is-locked")).toBe(true);
  });

  it("reads (list/get) are never gated by the lock", async () => {
    await invoke("profiles:create", { name: "Interview" });
    isSessionActive = () => true;
    expect(await invoke("profiles:get", "interview")).not.toBeNull();
  });
});
