/**
 * The headline finding of Phase 9 (`docs/execution-plan.md`'s own exit
 * criterion): "the second session with a profile visibly knows about the
 * first." A real, executable integration test across the real modules —
 * event log -> digest -> history.md -> payload — with only the model call
 * itself faked (a scripted `ProviderPort` response), exactly as this
 * phase's own task instructions specify. No network call, ever.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runSessionDigest } from "./digest";
import {
  createProfile,
  listNotes,
  readChecklist,
  readHistory,
  readProfileDocument,
} from "./profile";
import { assembleStablePrefix } from "./payload";
import type { ReasoningSessionResult } from "./reasoning-session";
import { appendSessionEvent, closeSession, createSession } from "./session-store";
import type { ProviderPort } from "./provider-port";

let profilesRoot: string;
let sessionsRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-post-session-profiles-"));
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-core-post-session-sessions-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
  await rm(sessionsRoot, { recursive: true, force: true });
});

const SCRIPTED_DIGEST =
  "## Agreements\nAlice agreed to send the revised deck by Friday.\n\n## Open items\nConfirm the Q4 budget figure with finance.";

function scriptedPort(text: string): ProviderPort {
  return {
    sendToProvider: () =>
      (async function* () {
        yield { type: "done" as const, model: "test-model", text, finishReason: "stop" as const };
      })(),
  };
}

/** Assembles the exact stable-prefix input `apps/desktop`'s `ask-session.ts` builds for a real Ask — reused here, at the pure-package level, so this test proves the real payload contract, not a re-derived approximation of it. */
async function buildStablePrefixForProfile(slug: string): Promise<string> {
  const [doc, notes, history, checklist] = await Promise.all([
    readProfileDocument(profilesRoot, slug),
    listNotes(profilesRoot, slug),
    readHistory(profilesRoot, slug),
    readChecklist(profilesRoot, slug),
  ]);
  if (!doc) throw new Error("test setup: profile not found");

  return assembleStablePrefix({
    instructions: doc.instructions,
    notes: [
      ...notes.map((note) => ({ title: note.filename, content: note.content })),
      ...(history.content.trim().length > 0
        ? [{ title: "History", content: history.content }]
        : []),
    ],
    checklist: checklist.items.map((item) => ({ id: item.id, text: item.text })),
  });
}

describe("the post-session loop, end to end: the second session with a profile visibly knows about the first", () => {
  it("session 1 closes -> a mocked digest call returns scripted summary text -> that text lands in history.md -> session 2's assembled stable prefix contains it", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });

    // ---- Session 1: a real event log, closed for real. ----
    const session1 = await createSession(sessionsRoot, {
      profileSlug: profile.slug,
      startedAt: 1_000,
    });
    await appendSessionEvent(sessionsRoot, session1.sessionId, {
      t: 1_500,
      kind: "speech",
      speaker: "them",
      text: "Alice: I can send the revised deck by Friday.",
    });
    await appendSessionEvent(sessionsRoot, session1.sessionId, {
      t: 1_600,
      kind: "speech",
      speaker: "me",
      text: "Great, and what about the Q4 budget figure?",
    });
    await closeSession(sessionsRoot, session1.sessionId, 2_000);

    // Before any digest runs, session 2's own prefix (this phase's own
    // pre-condition, not the assertion) does NOT yet know about session 1.
    const prefixBeforeDigest = await buildStablePrefixForProfile(profile.slug);
    expect(prefixBeforeDigest).not.toContain("revised deck");

    // ---- The digest call itself: mocked/faked, never a real network call. ----
    const resolveProvider = async (): Promise<ReasoningSessionResult> => ({
      ok: true,
      port: scriptedPort(SCRIPTED_DIGEST),
      modelId: "fake-model-never-called-for-real",
      reasoningMode: "gemini",
    });

    const outcome = await runSessionDigest(session1.sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider,
    });
    expect(outcome).toEqual({ kind: "complete", summary: SCRIPTED_DIGEST });

    // The digest genuinely landed in the profile's real history.md on disk.
    const history = await readHistory(profilesRoot, profile.slug);
    expect(history.content).toContain("revised deck by Friday");
    expect(history.content).toContain("Q4 budget figure");

    // ---- Session 2: a fresh session for the SAME profile. ----
    const session2 = await createSession(sessionsRoot, {
      profileSlug: profile.slug,
      startedAt: 10_000,
    });
    expect(session2.sessionId).not.toBe(session1.sessionId);

    // Phase 6's own payload contract (assembleStablePrefix), asked for
    // session 2's prefix — it must contain what session 1's mocked digest
    // wrote to history.md. This is the literal exit criterion.
    const session2Prefix = await buildStablePrefixForProfile(profile.slug);
    expect(session2Prefix).toContain("revised deck by Friday");
    expect(session2Prefix).toContain("Q4 budget figure");
    expect(session2Prefix).toContain("## Notes");
    expect(session2Prefix).toContain("### History");
  });

  it("a THIRD session's prefix accumulates both prior digests, in order, until D17's trim caps it", async () => {
    const profile = await createProfile(profilesRoot, { name: "Meeting" });
    const resolveProvider = async (text: string): Promise<ReasoningSessionResult> => ({
      ok: true,
      port: scriptedPort(text),
      modelId: "fake-model",
      reasoningMode: "gemini",
    });

    const first = await createSession(sessionsRoot, {
      profileSlug: profile.slug,
      startedAt: 1_000,
    });
    await closeSession(sessionsRoot, first.sessionId, 2_000);
    await runSessionDigest(first.sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: () => resolveProvider("First meeting: agreed on scope."),
    });

    const second = await createSession(sessionsRoot, {
      profileSlug: profile.slug,
      startedAt: 3_000,
    });
    await closeSession(sessionsRoot, second.sessionId, 4_000);
    await runSessionDigest(second.sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: () => resolveProvider("Second meeting: agreed on timeline."),
    });

    const thirdSessionPrefix = await buildStablePrefixForProfile(profile.slug);
    expect(thirdSessionPrefix).toContain("agreed on scope");
    expect(thirdSessionPrefix).toContain("agreed on timeline");
    // Chronological order is preserved — the first digest still reads before the second.
    expect(thirdSessionPrefix.indexOf("agreed on scope")).toBeLessThan(
      thirdSessionPrefix.indexOf("agreed on timeline"),
    );
  });
});
