import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildRecapSegments,
  CALL_RECAP_MAX_ATTEMPTS,
  type CallRecapState,
  type RecapBody,
} from "./call-recap";
import {
  CALL_RECAP_CANCELLED_MESSAGE,
  CALL_RECAP_TIMEOUT_MESSAGE,
  generateCallRecapBody,
  markCallRecapPending,
  runCallRecap,
  type CallRecapInput,
  type RecapModelCall,
  type RunCallRecapDeps,
} from "./call-recap-run";
import {
  CALL_RECAP_DIR_NAME,
  coveredParts,
  listCallRecapVersions,
  readCallRecapVersion,
} from "./call-recap-store";
import { createProfile } from "./profile";
import type { ProviderPort, ProviderRequest } from "./provider-port";
import type { ReasoningSessionResult } from "./reasoning-session";
import type { SessionEvent } from "./session-context";
import {
  appendSessionEvent,
  closeSession,
  continueSession,
  createSession,
  readSessionMetadata,
  sessionDir,
  updateSessionMetadata,
} from "./session-store";

const T0 = 1_760_000_000_000;
const MIN = 60_000;

let profilesRoot: string;
let sessionsRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "overlay-core-recap-profiles-"));
  sessionsRoot = await mkdtemp(join(tmpdir(), "overlay-core-recap-sessions-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
  await rm(sessionsRoot, { recursive: true, force: true });
});

const BODY: RecapBody = {
  summary: "They agreed on a two-year term.",
  decisions: [{ text: "Two-year term", evidence: [2] }],
  open_items: [],
  action_items: [{ text: "Send the contract", owner: "me", evidence: [1] }],
  questions_asked_to_yui: [],
  checklist: [],
};

/** A port that answers each call with the next scripted reply and records every request. */
function scriptedPort(replies: string[], requests: ProviderRequest[] = []): ProviderPort {
  let index = 0;
  return {
    sendToProvider: (request) => {
      requests.push(request);
      const text = replies[Math.min(index, replies.length - 1)] ?? "";
      index += 1;
      return (async function* () {
        yield {
          type: "done" as const,
          model: "answered-model",
          text,
          finishReason: "stop" as const,
        };
      })();
    },
  };
}

function ok(port: ProviderPort): {
  provider: ReasoningSessionResult;
  engine: { tier: string; vendor: string; modelId: string };
} {
  return {
    provider: { ok: true, port, modelId: "asked-model", reasoningMode: "gemini" },
    engine: { tier: "BYOK", vendor: "GEMINI", modelId: "asked-model" },
  };
}

const emptyInput: CallRecapInput = { edits: {}, checklist: [], notes: [] };

function deps(port: ProviderPort, overrides: Partial<RunCallRecapDeps> = {}): RunCallRecapDeps {
  return {
    sessionsRoot,
    profilesRoot,
    resolveProvider: async () => ok(port),
    loadInput: async () => emptyInput,
    now: () => T0 + 99,
    ...overrides,
  };
}

async function makeClosedCall(
  events: SessionEvent[] = [
    { t: T0 + 1_000, kind: "speech", speaker: "me", text: "I will send the contract" },
    { t: T0 + 2_000, kind: "speech", speaker: "them", text: "Two years works for us" },
  ],
): Promise<string> {
  const profile = await createProfile(profilesRoot, { name: "Acme" });
  const { sessionId } = await createSession(sessionsRoot, {
    profileSlug: profile.slug,
    startedAt: T0,
  });
  for (const event of events) await appendSessionEvent(sessionsRoot, sessionId, event);
  await closeSession(sessionsRoot, sessionId, T0 + 10 * MIN);
  await markCallRecapPending(sessionsRoot, sessionId, { resetAttempts: true });
  return sessionId;
}

async function recapState(sessionId: string): Promise<CallRecapState | undefined> {
  return (await readSessionMetadata(sessionsRoot, sessionId))?.recap;
}

describe("runCallRecap: pending, attempts and refunds", () => {
  it("writes recaps/v1.json with segment keys and marks the recap complete", async () => {
    const sessionId = await makeClosedCall();
    const outcome = await runCallRecap(sessionId, deps(scriptedPort([JSON.stringify(BODY)])));

    expect(outcome).toEqual({ kind: "complete", version: 1, structured: true, droppedEvidence: 0 });
    const file = await readCallRecapVersion(sessionsRoot, sessionId, 1);
    expect(file).toMatchObject({
      version: 1,
      createdAt: T0 + 99,
      // The model that answered, not the one asked for (a fallback can differ).
      engine: { tier: "BYOK", vendor: "GEMINI", modelId: "answered-model" },
      coversParts: [0],
      segmentKeys: [`${T0 + 1_000}:me`, `${T0 + 2_000}:them`],
      markerKeys: [],
    });
    expect(file?.body).toEqual(BODY);
    expect(await recapState(sessionId)).toEqual({
      latestVersion: 1,
      status: "complete",
      attempts: 1,
      completedAt: T0 + 99,
    });
  });

  it("a regenerate writes v2 beside v1, never over it", async () => {
    const sessionId = await makeClosedCall();
    await runCallRecap(sessionId, deps(scriptedPort([JSON.stringify(BODY)])));
    await markCallRecapPending(sessionsRoot, sessionId, { resetAttempts: true });
    const outcome = await runCallRecap(
      sessionId,
      deps(scriptedPort([JSON.stringify({ ...BODY, summary: "second" })])),
    );
    expect(outcome).toMatchObject({ kind: "complete", version: 2 });
    expect(await listCallRecapVersions(sessionsRoot, sessionId)).toEqual([1, 2]);
    expect((await readCallRecapVersion(sessionsRoot, sessionId, 1))?.body).toEqual(BODY);
  });

  it("never calls the model for a recap nobody asked for", async () => {
    const sessionId = await makeClosedCall();
    await updateSessionMetadata(sessionsRoot, sessionId, (m) => ({
      ...m,
      recap: { latestVersion: 1, status: "complete", attempts: 1 },
    }));
    const requests: ProviderRequest[] = [];
    const outcome = await runCallRecap(sessionId, deps(scriptedPort(["{}"], requests)));
    expect(outcome).toEqual({ kind: "skipped", reason: "not-pending" });
    expect(requests).toHaveLength(0);
  });

  it("a call with no speech spends no attempt and goes back to not-started", async () => {
    const sessionId = await makeClosedCall([]);
    const requests: ProviderRequest[] = [];
    const outcome = await runCallRecap(sessionId, deps(scriptedPort(["{}"], requests)));
    expect(outcome).toEqual({ kind: "skipped", reason: "no-speech" });
    expect(requests).toHaveLength(0);
    expect(await recapState(sessionId)).toEqual({
      latestVersion: 0,
      status: "not-started",
      attempts: 0,
    });
  });

  it("a failure below the cap stays pending with its error; at the cap it is failed", async () => {
    const sessionId = await makeClosedCall();
    const failing: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "error" as const, message: "vendor down" };
        })(),
    };
    for (let attempt = 1; attempt <= CALL_RECAP_MAX_ATTEMPTS; attempt += 1) {
      await runCallRecap(sessionId, deps(failing));
      expect(await recapState(sessionId)).toMatchObject({
        status: attempt < CALL_RECAP_MAX_ATTEMPTS ? "pending" : "failed",
        attempts: attempt,
        lastError: "vendor down",
      });
    }
    const after = await runCallRecap(sessionId, deps(failing));
    expect(after).toEqual({ kind: "skipped", reason: "not-pending" });
  });

  it("a confidential refusal is terminal and recorded with its reason", async () => {
    const sessionId = await makeClosedCall();
    const outcome = await runCallRecap(
      sessionId,
      deps(scriptedPort([]), {
        resolveProvider: async () => ({
          provider: { ok: false, reason: "needs a local model", reasoningMode: "gemini" },
          engine: { tier: "BYOK", vendor: "GEMINI", modelId: "x" },
        }),
      }),
    );
    expect(outcome).toEqual({ kind: "refused", reason: "needs a local model" });
    expect(await recapState(sessionId)).toMatchObject({
      status: "refused",
      lastError: "needs a local model",
    });
  });

  it("passes the session's confidential mark to the resolver even if the profile was un-marked", async () => {
    const sessionId = await makeClosedCall();
    await updateSessionMetadata(sessionsRoot, sessionId, (m) => ({ ...m, confidential: true }));
    let seen: boolean | undefined;
    await runCallRecap(
      sessionId,
      deps(scriptedPort([JSON.stringify(BODY)]), {
        resolveProvider: async (_id, profile) => {
          seen = profile.confidential;
          return ok(scriptedPort([JSON.stringify(BODY)]));
        },
      }),
    );
    expect(seen).toBe(true);
  });

  it("an app quit mid-call gives the attempt back and leaves the recap pending", async () => {
    const sessionId = await makeClosedCall();
    await updateSessionMetadata(sessionsRoot, sessionId, (m) => ({
      ...m,
      recap: { latestVersion: 0, status: "pending", attempts: 2, lastError: "earlier" },
    }));
    const controller = new AbortController();
    const hanging: ProviderPort = {
      sendToProvider: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => {
            controller.abort();
            return new Promise<IteratorResult<never>>(() => {});
          },
        }),
      }),
    };
    const outcome = await runCallRecap(sessionId, deps(hanging, { signal: controller.signal }));
    expect(outcome).toEqual({ kind: "error", message: CALL_RECAP_CANCELLED_MESSAGE });
    expect(await recapState(sessionId)).toEqual({
      latestVersion: 0,
      status: "pending",
      attempts: 2,
      lastError: "earlier",
    });
  });

  it("a deadline is a failed attempt, not a refund", async () => {
    const sessionId = await makeClosedCall();
    const silent: ProviderPort = {
      sendToProvider: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => new Promise<IteratorResult<never>>(() => {}),
        }),
      }),
    };
    const outcome = await runCallRecap(
      sessionId,
      deps(silent, { deadlines: { firstChunkMs: 10, overallMs: 30 } }),
    );
    expect(outcome).toEqual({ kind: "error", message: CALL_RECAP_TIMEOUT_MESSAGE });
    expect(await recapState(sessionId)).toMatchObject({
      status: "pending",
      attempts: 1,
      lastError: CALL_RECAP_TIMEOUT_MESSAGE,
    });
  });

  it("a recap a crash left generating is picked up as pending", async () => {
    const sessionId = await makeClosedCall();
    await updateSessionMetadata(sessionsRoot, sessionId, (m) => ({
      ...m,
      recap: { latestVersion: 0, status: "generating", attempts: 1 },
    }));
    const outcome = await runCallRecap(sessionId, deps(scriptedPort([JSON.stringify(BODY)])));
    expect(outcome).toMatchObject({ kind: "complete", version: 1 });
    expect(await recapState(sessionId)).toMatchObject({ attempts: 2, status: "complete" });
  });

  it("applies review.json edits through loadInput and logs dropped evidence", async () => {
    const sessionId = await makeClosedCall();
    const requests: ProviderRequest[] = [];
    let dropped = 0;
    await runCallRecap(
      sessionId,
      deps(
        scriptedPort(
          [JSON.stringify({ ...BODY, decisions: [{ text: "x", evidence: [2, 77] }] })],
          requests,
        ),
        {
          loadInput: async () => ({
            ...emptyInput,
            edits: { [`${T0 + 2_000}:them`]: "Three years works for us" },
          }),
          onEvidenceDropped: (count) => {
            dropped = count;
          },
        },
      ),
    );
    expect(String(requests[0]!.messages[0]!.content)).toContain(
      "[2] THEM: Three years works for us",
    );
    expect(dropped).toBe(1);
    const file = await readCallRecapVersion(sessionsRoot, sessionId, 1);
    expect(file?.body).toMatchObject({ decisions: [{ text: "x", evidence: [2] }] });
  });

  it("covers the one implicit part of a call never resumed, and every part of a resumed one", () => {
    expect(coveredParts({ startedAt: T0, endedAt: T0 + 10 })).toEqual([0]);
    expect(
      coveredParts({
        startedAt: T0,
        endedAt: T0 + 30,
        parts: [
          { index: 0, startedAt: T0, endedAt: T0 + 10, endReason: "ended" },
          { index: 1, startedAt: T0 + 20, endedAt: T0 + 30 },
        ],
      }),
    ).toEqual([0, 1]);
  });

  it("a recap written after a resume covers every part", async () => {
    const sessionId = await makeClosedCall();
    await continueSession(sessionsRoot, sessionId, T0 + 20 * MIN);
    await appendSessionEvent(sessionsRoot, sessionId, {
      t: T0 + 21 * MIN,
      kind: "speech",
      speaker: "them",
      text: "Back again",
    });
    await closeSession(sessionsRoot, sessionId, T0 + 30 * MIN, "ended");
    await markCallRecapPending(sessionsRoot, sessionId, { resetAttempts: true });
    await runCallRecap(sessionId, deps(scriptedPort([JSON.stringify(BODY)])));
    const file = await readCallRecapVersion(sessionsRoot, sessionId, 1);
    expect(file?.coversParts).toEqual([0, 1]);
  });

  it("a torn recap file reads as missing", async () => {
    const sessionId = await makeClosedCall();
    const dir = join(sessionDir(sessionsRoot, sessionId), CALL_RECAP_DIR_NAME);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "v1.json"), "{ not json", "utf8");
    expect(await readCallRecapVersion(sessionsRoot, sessionId, 1)).toBeNull();
    expect(await listCallRecapVersions(sessionsRoot, sessionId)).toEqual([1]);
    // The next version skips past the torn one instead of overwriting it.
    await runCallRecap(sessionId, deps(scriptedPort([JSON.stringify(BODY)])));
    expect(await listCallRecapVersions(sessionsRoot, sessionId)).toEqual([1, 2]);
    expect(await readFile(join(dir, "v1.json"), "utf8")).toBe("{ not json");
  });
});

describe("generateCallRecapBody: validation, retry and fallback", () => {
  const segments = buildRecapSegments([
    { t: T0, kind: "speech", speaker: "me", text: "hello" },
    { t: T0 + 1, kind: "speech", speaker: "them", text: "hi" },
  ]);
  const context = { checklist: [], notes: [], markers: [] };

  function scripted(replies: string[]): { call: RecapModelCall; seen: string[][] } {
    const seen: string[][] = [];
    let index = 0;
    return {
      seen,
      call: async (_system, messages) => {
        seen.push(messages.map((m) => String(m.content)));
        return replies[index++] ?? "";
      },
    };
  }

  it("retries once with the validation error appended, then accepts valid JSON", async () => {
    const { call, seen } = scripted(['{"summary": 3}', JSON.stringify(BODY)]);
    const result = await generateCallRecapBody(call, segments, context, { local: false });
    expect(result.body).toEqual(BODY);
    expect(result.calls).toBe(2);
    expect(seen[1]).toHaveLength(3);
    expect(seen[1]![1]).toBe('{"summary": 3}');
    expect(seen[1]![2]).toContain("summary");
  });

  it("stores the text as unstructured when the retry is invalid too", async () => {
    const { call } = scripted(["not json", "Still not JSON, but a recap."]);
    const result = await generateCallRecapBody(call, segments, context, { local: false });
    expect(result.body).toEqual({ unstructured: "Still not JSON, but a recap." });
    expect(result.calls).toBe(2);
  });

  it("throws on an empty reply rather than storing an empty recap", async () => {
    const { call } = scripted(["", ""]);
    await expect(generateCallRecapBody(call, segments, context, { local: false })).rejects.toThrow(
      /empty recap/,
    );
  });

  it("map-reduces a long call: one map per window, then a reduce that keeps the ids", async () => {
    const long = buildRecapSegments(
      Array.from({ length: 360 }, (_, i) => ({
        t: T0 + i * 10_000,
        kind: "speech" as const,
        speaker: i % 2 === 0 ? ("me" as const) : ("them" as const),
        text: "a sentence of about twelve words that keeps the call going on",
      })),
    );
    const systems: string[] = [];
    const prompts: string[] = [];
    const call: RecapModelCall = async (system, messages) => {
      systems.push(system);
      prompts.push(String(messages[0]!.content));
      return JSON.stringify({ ...BODY, decisions: [{ text: "d", evidence: [300] }] });
    };
    const result = await generateCallRecapBody(call, long, context, { local: false });
    // 60 min in 15 min windows stepping 13 min: windows at 0, 13, 26, 39, 52.
    expect(systems.filter((s) => s.includes("partial recap of one stretch"))).toHaveLength(5);
    expect(systems[systems.length - 1]).toContain("merge partial recaps");
    expect(prompts[prompts.length - 1]).toContain('"evidence":[300]');
    expect(result.body).toMatchObject({ decisions: [{ evidence: [300] }] });
  });

  it("map-reduces a long call without dropping owner_label from partial recaps", async () => {
    const long = buildRecapSegments(
      Array.from({ length: 360 }, (_, i) => ({
        t: T0 + i * 10_000,
        kind: "speech" as const,
        speaker: i % 2 === 0 ? ("me" as const) : ("them" as const),
        text: "a sentence of about twelve words that keeps the call going on",
      })),
    );
    const prompts: string[] = [];
    const call: RecapModelCall = async (_system, messages) => {
      prompts.push(String(messages[0]!.content));
      return JSON.stringify({
        summary: "s",
        open_items: [{ text: "Send deck", owner: "them", owner_label: "Ana", evidence: [1] }],
        action_items: [{ text: "Follow up", owner_label: "Bob", evidence: [1] }],
      });
    };
    const result = await generateCallRecapBody(call, long, context, { local: false });
    expect(prompts[prompts.length - 1]).toContain('"owner_label":"Ana"');
    expect(prompts[prompts.length - 1]).toContain('"owner_label":"Bob"');
    expect(result.body).toMatchObject({
      open_items: [{ text: "Send deck", owner: "them", ownerLabel: "Ana", evidence: [1] }],
      action_items: [{ text: "Follow up", ownerLabel: "Bob", evidence: [1] }],
    });
  });
});
