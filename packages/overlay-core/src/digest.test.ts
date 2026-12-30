import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendDigestToHistory,
  buildDigestTranscript,
  DIGEST_CANCELLED_MESSAGE,
  DIGEST_MAX_ATTEMPTS,
  DIGEST_TIMEOUT_MESSAGE,
  parseHistoryEntries,
  runSessionDigest,
  serializeHistoryEntries,
  type DigestProfileForProvider,
  type HistoryEntry,
} from "./digest";
import { createProfile, readHistory } from "./profile";
import { createReasoningProvider } from "./reasoning-session";
import type { ReasoningSessionResult } from "./reasoning-session";
import {
  appendSessionEvent,
  closeSession,
  createSession,
  readSessionDigest,
  readSessionMetadata,
  updateSessionMetadata,
  type SessionDigestState,
} from "./session-store";
import type { ProviderPort } from "./provider-port";
import type { SessionEvent } from "./session-context";
import { emptySessionSpeakers } from "./speakers";

let profilesRoot: string;
let sessionsRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-digest-profiles-"));
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-core-digest-sessions-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
  await rm(sessionsRoot, { recursive: true, force: true });
});

function fakePort(text: string): ProviderPort {
  return {
    sendToProvider: () =>
      (async function* () {
        yield { type: "done" as const, model: "test-model", text, finishReason: "stop" as const };
      })(),
  };
}

function erroringPort(message: string): ProviderPort {
  return {
    sendToProvider: () =>
      (async function* () {
        yield { type: "error" as const, message };
      })(),
  };
}

describe("buildDigestTranscript", () => {
  it("includes only non-echoed speech, speaker-labelled", () => {
    const events: SessionEvent[] = [
      { t: 1, kind: "speech", speaker: "them", text: "hello" },
      { t: 2, kind: "speech", speaker: "me", text: "and how was your day", echo: true },
      { t: 3, kind: "screen", imageRef: "screenshots/a.png" },
    ];
    const transcript = buildDigestTranscript(events);
    expect(transcript).toBe("them: hello");
    expect(transcript).not.toContain("how was your day");
  });

  it("names the empty case explicitly rather than sending a blank prompt", () => {
    expect(buildDigestTranscript([])).toMatch(/no speech was captured/);
  });
});

describe("history.md entry parsing/serializing (D17)", () => {
  it("round-trips entries byte-for-byte through parse -> serialize -> parse", () => {
    const entries: HistoryEntry[] = [
      { at: 1_000, text: "## Agreements\nAlice will send the deck." },
      { at: 2_000, text: "## Open items\nConfirm the budget figure." },
    ];
    const serialized = serializeHistoryEntries(entries);
    expect(parseHistoryEntries(serialized)).toEqual(entries);
  });

  it("drops any preamble before the first heading (history.md's only managed shape is entries)", () => {
    const content =
      "Some hand-written note at the top.\n\n## 2026-01-01T00:00:00.000Z\n\nreal entry\n";
    expect(parseHistoryEntries(content)).toEqual([
      { at: Date.parse("2026-01-01T00:00:00.000Z"), text: "real entry" },
    ]);
  });

  it("parses empty content as zero entries", () => {
    expect(parseHistoryEntries("")).toEqual([]);
  });
});

describe("appendDigestToHistory (D17)", () => {
  it("appends a real digest entry to a real profile's history.md", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    await appendDigestToHistory(profilesRoot, created.slug, "First digest text.", 20, 1000);

    const history = await readHistory(profilesRoot, created.slug);
    expect(history.content).toContain("First digest text.");
    expect(parseHistoryEntries(history.content)).toHaveLength(1);
  });

  it("trims to the last N entries so the cached prefix cannot grow without bound (D17: N=20 by default)", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    for (let i = 0; i < 25; i += 1) {
      await appendDigestToHistory(profilesRoot, created.slug, `digest #${i}`, 20, i);
    }

    const history = await readHistory(profilesRoot, created.slug);
    const entries = parseHistoryEntries(history.content);
    expect(entries).toHaveLength(20);
    // The oldest 5 are gone; the most recent 20 (#5..#24) survive, in order.
    expect(entries[0]!.text).toBe("digest #5");
    expect(entries.at(-1)!.text).toBe("digest #24");
  });

  it("the trim count is configurable, not hardcoded", async () => {
    const created = await createProfile(profilesRoot, { name: "Interview" });
    for (let i = 0; i < 5; i += 1) {
      await appendDigestToHistory(profilesRoot, created.slug, `digest #${i}`, 3, i);
    }
    const history = await readHistory(profilesRoot, created.slug);
    expect(parseHistoryEntries(history.content)).toHaveLength(3);
  });
});

describe("runSessionDigest", () => {
  async function makeClosedSession(
    profileSlug: string,
    speech = "them: let's begin",
  ): Promise<string> {
    const handle = await createSession(sessionsRoot, { profileSlug, startedAt: 1000 });
    await appendSessionEvent(sessionsRoot, handle.sessionId, {
      t: 1500,
      kind: "speech",
      speaker: "them",
      text: speech,
    });
    await closeSession(sessionsRoot, handle.sessionId, 2000);
    return handle.sessionId;
  }

  it("a session recorded as confidential is refused even after its profile was un-marked: the transcript never reaches a vendor", async () => {
    const profile = await createProfile(profilesRoot, { name: "Was secret", confidential: false });
    const handle = await createSession(sessionsRoot, {
      profileSlug: profile.slug,
      startedAt: 1000,
      confidential: true,
    });
    await appendSessionEvent(sessionsRoot, handle.sessionId, {
      t: 1500,
      kind: "speech",
      speaker: "them",
      text: "them: something sensitive",
    });
    await closeSession(sessionsRoot, handle.sessionId, 2000);

    const buildGeminiPort = vi.fn(() => fakePort("should never be produced"));
    const resolveProvider = (_sessionId: string, profileForProvider: DigestProfileForProvider) =>
      Promise.resolve(
        createReasoningProvider(
          { confidential: profileForProvider.confidential, model: profileForProvider.model },
          {
            localReasoningAvailable: false,
            globalReasoningMode: "gemini",
            buildGeminiPort,
            buildOpenaiPort: vi.fn(),
            buildAnthropicPort: vi.fn(),
            buildLocalPort: vi.fn(() => ({ ok: false, reason: "unused" }) as const),
          },
        ),
      );

    const outcome = await runSessionDigest(handle.sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider,
    });

    expect(outcome.kind).toBe("refused");
    expect(buildGeminiPort).not.toHaveBeenCalled();
  });

  it("skips a session id that does not exist", async () => {
    const outcome = await runSessionDigest("nope", {
      sessionsRoot,
      profilesRoot,
      resolveProvider: vi.fn(),
    });
    expect(outcome).toEqual({ kind: "skipped", reason: "not-found" });
  });

  // apps/desktop's `buildDigestProviderResolver` (session-manager.ts) needs
  // to know *which* session it is resolving a reasoning mode for, so it can
  // read that session's own recorded settings instead of the live session's
  // or the global default's — this only works if `runSessionDigest` always
  // passes the exact sessionId it was called with, never something else.
  it("calls resolveProvider with the exact sessionId being digested, not just the profile", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port: fakePort("done"),
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
    );

    await runSessionDigest(sessionId, { sessionsRoot, profilesRoot, resolveProvider });

    expect(resolveProvider).toHaveBeenCalledWith(
      sessionId,
      expect.objectContaining({ slug: profile.slug }),
    );
  });

  it("on success: marks the digest complete, appends the real summary to history.md, and increments attempts exactly once", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);

    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port: fakePort("Scripted digest: Alice will send the deck by Friday."),
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
    );

    const outcome = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider,
    });

    expect(outcome).toEqual({
      kind: "complete",
      summary: "Scripted digest: Alice will send the deck by Friday.",
    });

    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest.status).toBe("complete");
    expect(metadata?.digest.attempts).toBe(1);
    expect(metadata?.digest.completedAt).toBeTypeOf("number");

    const history = await readHistory(profilesRoot, profile.slug);
    expect(history.content).toContain("Alice will send the deck by Friday.");

    // The call keeps its own whole copy: history.md is trimmed for the
    // prompt, so History reads one call's summary from here instead.
    expect(await readSessionDigest(sessionsRoot, sessionId)).toBe(
      "Scripted digest: Alice will send the deck by Friday.",
    );
  });

  it("skips (without a new call) a session whose digest is already complete — never double-charges", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port: fakePort("done"),
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
    );

    await runSessionDigest(sessionId, { sessionsRoot, profilesRoot, resolveProvider });
    expect(resolveProvider).toHaveBeenCalledTimes(1);

    const second = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider,
    });
    expect(second).toEqual({ kind: "skipped", reason: "already-complete" });
    expect(resolveProvider).toHaveBeenCalledTimes(1); // still 1 — no second model call
  });

  it("on a provider error: stays pending and keeps attempting up to the cap, then goes terminal (failed) — D24", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port: erroringPort("network exploded"),
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
    );

    for (let i = 1; i <= DIGEST_MAX_ATTEMPTS; i += 1) {
      const outcome = await runSessionDigest(sessionId, {
        sessionsRoot,
        profilesRoot,
        resolveProvider,
      });
      expect(outcome).toEqual({ kind: "error", message: "network exploded" });
      const metadata = await readSessionMetadata(sessionsRoot, sessionId);
      expect(metadata?.digest.attempts).toBe(i);
      expect(metadata?.digest.status).toBe(i < DIGEST_MAX_ATTEMPTS ? "pending" : "failed");
      expect(await readSessionDigest(sessionsRoot, sessionId)).toBeNull();
    }

    // A 4th call is skipped outright — the cap genuinely stops retrying.
    const capped = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider,
    });
    expect(capped).toEqual({ kind: "skipped", reason: "cap-reached" });
    expect(resolveProvider).toHaveBeenCalledTimes(DIGEST_MAX_ATTEMPTS);
  });

  it("scrubs a key fragment out of a vendor's error before recording it on the session", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    const outcome = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: async () => ({
        ok: true,
        port: erroringPort("401 Incorrect API key provided: sk-proj-AbC_dEf-123456789xyzXYZ."),
        modelId: "fake-model",
        reasoningMode: "openai",
      }),
    });
    expect(outcome).toEqual({
      kind: "error",
      message: "401 Incorrect API key provided: [redacted].",
    });
    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest.lastError).toBe("401 Incorrect API key provided: [redacted].");
  });

  // History's "Retry summary" (ADR-0019's follow-up) relies on one rule:
  // `pending` with a recorded `lastError` means "a previous attempt failed
  // and nothing is running", `pending` with none means "in flight". A retry
  // that kept the stale error on the mark while it ran would badge a
  // running digest as still waiting.
  it("a new attempt drops the previous attempt's lastError from the pending mark while it runs, and records its own if it fails", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    let seenDuringRun: SessionDigestState | undefined;
    const resolveProvider = vi.fn(async (): Promise<ReasoningSessionResult> => {
      seenDuringRun = (await readSessionMetadata(sessionsRoot, sessionId))?.digest;
      return {
        ok: true,
        port: erroringPort("second failure"),
        modelId: "fake-model",
        reasoningMode: "gemini",
      };
    });

    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status: "pending", attempts: 1, lastError: "first failure" },
    }));

    await runSessionDigest(sessionId, { sessionsRoot, profilesRoot, resolveProvider });

    expect(seenDuringRun).toEqual({ status: "pending", attempts: 2 });
    const after = await readSessionMetadata(sessionsRoot, sessionId);
    expect(after?.digest).toEqual({ status: "pending", attempts: 2, lastError: "second failure" });
  });

  /** Spec D10: the one provider call that had neither a signal nor a deadline. */
  it("a provider that never answers ends the attempt at the deadline, as a recorded failure", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    let providerSignal: AbortSignal | undefined;
    const silent: ProviderPort = {
      sendToProvider: (_request, signal) => {
        providerSignal = signal;
        return {
          [Symbol.asyncIterator]: () => ({
            next: () => new Promise<IteratorResult<never>>(() => {}),
          }),
        };
      },
    };

    const outcome = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: async () => ({
        ok: true,
        port: silent,
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
      deadlines: { firstChunkMs: 10, overallMs: 50 },
    });

    expect(outcome).toEqual({ kind: "error", message: DIGEST_TIMEOUT_MESSAGE });
    expect(providerSignal?.aborted).toBe(true);
    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest).toMatchObject({
      status: "pending",
      lastError: DIGEST_TIMEOUT_MESSAGE,
    });
  });

  it("an abort (app quit) ends the attempt at once and gives the attempt back", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    const controller = new AbortController();
    const silent: ProviderPort = {
      sendToProvider: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => {
            controller.abort();
            return new Promise<IteratorResult<never>>(() => {});
          },
        }),
      }),
    };

    const outcome = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: async () => ({
        ok: true,
        port: silent,
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
      signal: controller.signal,
    });

    expect(outcome).toEqual({ kind: "error", message: DIGEST_CANCELLED_MESSAGE });
    // Owner decision (ADR-0019, 2026-10-13): a cancelled attempt is refunded.
    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest).toEqual({ status: "pending", attempts: 0 });
  });

  function abortingProvider(controller: AbortController): ProviderPort {
    return {
      sendToProvider: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => {
            controller.abort();
            return new Promise<IteratorResult<never>>(() => {});
          },
        }),
      }),
    };
  }

  it("a cancelled attempt on the last allowed attempt neither spends it nor flips the digest to failed", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: {
        status: "pending",
        attempts: DIGEST_MAX_ATTEMPTS - 1,
        lastError: "earlier failure",
      },
    }));
    const controller = new AbortController();

    const outcome = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: async () => ({
        ok: true,
        port: abortingProvider(controller),
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
      signal: controller.signal,
    });

    expect(outcome).toEqual({ kind: "error", message: DIGEST_CANCELLED_MESSAGE });
    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest).toEqual({
      status: "pending",
      attempts: DIGEST_MAX_ATTEMPTS - 1,
      lastError: "earlier failure",
    });
  });

  it("a resolveProvider that throws is recorded as a failed attempt, not left pending with no error", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);

    const outcome = await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: async () => {
        throw new Error("resolver exploded");
      },
    });

    expect(outcome).toEqual({ kind: "error", message: "resolver exploded" });
    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest).toEqual({
      status: "pending",
      attempts: 1,
      lastError: "resolver exploded",
    });
  });

  it("a genuine failure on the last allowed attempt is still counted and ends in failed", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionId = await makeClosedSession(profile.slug);
    await updateSessionMetadata(sessionsRoot, sessionId, (current) => ({
      ...current,
      digest: { status: "pending", attempts: DIGEST_MAX_ATTEMPTS - 1 },
    }));

    await runSessionDigest(sessionId, {
      sessionsRoot,
      profilesRoot,
      resolveProvider: async () => ({
        ok: true,
        port: erroringPort("real failure"),
        modelId: "fake-model",
        reasoningMode: "gemini",
      }),
    });

    const metadata = await readSessionMetadata(sessionsRoot, sessionId);
    expect(metadata?.digest).toEqual({
      status: "failed",
      attempts: DIGEST_MAX_ATTEMPTS,
      lastError: "real failure",
    });
  });

  it(
    "a confidential profile's digest is refused by the EXACT SAME gate an Ask uses (confidential-policy.ts, via reasoning-session.ts) " +
      "— never constructs a real provider adapter, the same structural guarantee Phase 8 already proved for Ask",
    async () => {
      const profile = await createProfile(profilesRoot, { name: "Secret", confidential: true });
      const sessionId = await makeClosedSession(profile.slug, "them: something sensitive");

      // Not a bespoke fake gate — the REAL createReasoningProvider
      // (reasoning-session.ts), exactly as apps/desktop's
      // resolveReasoningProvider wires it for both Ask and the digest.
      const buildGeminiPort = vi.fn(() => fakePort("should never be produced"));
      const buildLocalPort = vi.fn(() => ({ ok: false, reason: "unused" }) as const);
      const resolveProvider = (_sessionId: string, profileForProvider: DigestProfileForProvider) =>
        Promise.resolve(
          createReasoningProvider(
            { confidential: profileForProvider.confidential, model: profileForProvider.model },
            {
              localReasoningAvailable: false,
              globalReasoningMode: "gemini",
              buildGeminiPort,
              buildOpenaiPort: vi.fn(),
              buildAnthropicPort: vi.fn(),
              buildLocalPort,
            },
          ),
        );

      const outcome = await runSessionDigest(sessionId, {
        sessionsRoot,
        profilesRoot,
        resolveProvider,
      });

      expect(outcome.kind).toBe("refused");
      if (outcome.kind === "refused") expect(outcome.reason).toMatch(/confidential/i);
      expect(buildGeminiPort).not.toHaveBeenCalled();
      expect(buildLocalPort).not.toHaveBeenCalled();

      const metadata = await readSessionMetadata(sessionsRoot, sessionId);
      expect(metadata?.digest.status).toBe("refused");

      // Refused is terminal — a second call does not retry it, and does not
      // touch the profile's history.md at all (N6: nothing was sent anywhere).
      const second = await runSessionDigest(sessionId, {
        sessionsRoot,
        profilesRoot,
        resolveProvider,
      });
      expect(second).toEqual({ kind: "skipped", reason: "already-refused" });
      const history = await readHistory(profilesRoot, profile.slug);
      expect(history.content).toBe("");
    },
  );

  it("passes loadSpeakers metadata into the digest transcript and falls back when it rejects", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const makeVoicedSession = async (): Promise<string> => {
      const handle = await createSession(sessionsRoot, {
        profileSlug: profile.slug,
        startedAt: 1000,
      });
      await appendSessionEvent(sessionsRoot, handle.sessionId, {
        t: 1500,
        kind: "speech",
        speaker: "them",
        text: "first",
        voiceId: "them:1",
      });
      await appendSessionEvent(sessionsRoot, handle.sessionId, {
        t: 2500,
        kind: "speech",
        speaker: "them",
        text: "second",
        voiceId: "them:2",
      });
      await closeSession(sessionsRoot, handle.sessionId, 3000);
      return handle.sessionId;
    };
    const capturePort = () => {
      let content = "";
      const port: ProviderPort = {
        sendToProvider: (request) => ({
          [Symbol.asyncIterator]: async function* () {
            content = String(request.messages[0]?.content ?? "");
            yield {
              type: "done" as const,
              model: "fake-model",
              text: "Summary",
              finishReason: "stop" as const,
            };
          },
        }),
      };
      return { port, captured: () => content };
    };
    const resolveProvider = (port: ProviderPort) => async (): Promise<ReasoningSessionResult> => ({
      ok: true,
      port,
      modelId: "fake-model",
      reasoningMode: "gemini",
    });

    const speakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Ana" } },
    };
    const named = capturePort();
    const namedOutcome = await runSessionDigest(await makeVoicedSession(), {
      sessionsRoot,
      profilesRoot,
      resolveProvider: resolveProvider(named.port),
      loadSpeakers: async () => speakers,
    });
    expect(namedOutcome.kind).toBe("complete");
    expect(named.captured()).toContain("them (Ana): first");
    expect(named.captured()).toContain("them (Speaker 2): second");

    const rejected = capturePort();
    const rejectedOutcome = await runSessionDigest(await makeVoicedSession(), {
      sessionsRoot,
      profilesRoot,
      resolveProvider: resolveProvider(rejected.port),
      loadSpeakers: async () => {
        throw new Error("speakers.json unreadable");
      },
    });
    expect(rejectedOutcome.kind).toBe("complete");
    expect(rejected.captured()).not.toContain("Ana");
    expect(rejected.captured()).toContain("them (Speaker 1): first");
  });
});

describe("buildDigestTranscript ordering (spec §6)", () => {
  it("sorts by t so a late-appended earlier turn reads in spoken order", () => {
    const text = buildDigestTranscript([
      { t: 2_000, kind: "speech", speaker: "me", text: "second" },
      { t: 1_000, kind: "speech", speaker: "them", text: "first" },
    ]);
    expect(text).toBe("them: first\nme: second");
  });
});

describe("buildDigestTranscript — gaps (ADR-0037)", () => {
  it("tells the digest about a hole instead of reading across it", () => {
    expect(
      buildDigestTranscript([
        { t: 1, kind: "speech", speaker: "me", text: "Hi." },
        { t: 2, kind: "gap", channel: "mic", durationMs: 2_400, reason: "decode-failed" },
      ]),
    ).toBe("me: Hi.\n[gap: 2 s of me not transcribed]");
  });
});

describe("buildDigestTranscript — speaker labels", () => {
  it("uses resolved speaker names and numbers, and plain channels for unattributed voices", () => {
    const speakers = {
      ...emptySessionSpeakers(),
      labels: { "them:1": { name: "Ana" } },
    };
    const text = buildDigestTranscript(
      [
        { t: 1, kind: "speech", speaker: "them", text: "hello", voiceId: "them:1" },
        { t: 2, kind: "speech", speaker: "them", text: "hi", voiceId: "them:2" },
        { t: 3, kind: "speech", speaker: "them", text: "unknown" },
      ],
      speakers,
    );
    expect(text).toBe("them (Ana): hello\nthem (Speaker 2): hi\nthem: unknown");
  });
});
