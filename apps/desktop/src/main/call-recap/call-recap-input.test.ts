import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProfile, writeNote } from "@invisible-assistant/overlay-core/profile";
import { emptySessionSpeakers } from "@invisible-assistant/overlay-core/speakers";
import {
  createSession,
  readSessionMetadata,
  sessionDir,
} from "@invisible-assistant/overlay-core/session-store";
import { loadCallRecapInput } from "./call-recap-input";

// The code under test needs no window; loading its imports must not need Electron.
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

let root: string;
let sessionsRoot: string;
let profilesRoot: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "desktop-call-recap-input-"));
  sessionsRoot = join(root, "sessions");
  profilesRoot = join(root, "profiles");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("loadCallRecapInput", () => {
  it("reads edits, the checklist at close, the speakers sidecar and the profile's notes", async () => {
    const profile = await createProfile(profilesRoot, { name: "Acme" });
    await writeNote(profilesRoot, profile.slug, "terms.md", "Two-year term", null);
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: profile.slug });
    const dir = sessionDir(sessionsRoot, sessionId);
    await writeFile(
      join(dir, "review.json"),
      JSON.stringify({ version: 1, flagged: {}, edits: { "5:them": "fixed" } }),
    );
    await writeFile(
      join(dir, "checklist.json"),
      JSON.stringify({
        version: 1,
        items: [{ id: "p-1", text: "Confirm price", done: true, source: "profile" }],
      }),
    );
    await writeFile(
      join(dir, "speakers.json"),
      JSON.stringify({ ...emptySessionSpeakers(), labels: { "them:1": { name: "Ana" } } }),
    );
    const metadata = (await readSessionMetadata(sessionsRoot, sessionId))!;
    expect(await loadCallRecapInput({ sessionsRoot, profilesRoot }, sessionId, metadata)).toEqual({
      edits: { "5:them": "fixed" },
      checklist: [{ text: "Confirm price", done: true }],
      notes: [{ name: "terms.md", content: "Two-year term" }],
      speakers: { ...emptySessionSpeakers(), labels: { "them:1": { name: "Ana" } } },
    });
  });

  it("a call that never opened its checklist gets none, and reading it never seeds one", async () => {
    const { sessionId } = await createSession(sessionsRoot, { profileSlug: "gone" });
    const metadata = (await readSessionMetadata(sessionsRoot, sessionId))!;
    expect(await loadCallRecapInput({ sessionsRoot, profilesRoot }, sessionId, metadata)).toEqual({
      edits: {},
      checklist: [],
      notes: [],
      speakers: emptySessionSpeakers(),
    });
    expect(await readdir(sessionDir(sessionsRoot, sessionId))).toEqual(["session.json"]);
  });
});
