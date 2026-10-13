import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatClock } from "@invisible-assistant/overlay-core/bounded-transcript";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import { RECAP_INSTRUCTIONS } from "@invisible-assistant/overlay-core/recap";
import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type { RecapEvent, SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink, setLogLevel } from "../observability/log";
import { fakeRecapProviderResolver } from "../session/session-manager";
import { runRecap } from "./recap-session";

const TEST_DEADLINES = { firstChunkMs: 5, overallMs: 5 };

async function drain<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

function unaborted(): AbortSignal {
  return new AbortController().signal;
}

function fakeEventLog() {
  const events: SessionEvent[] = [];
  return {
    append: vi.fn(async (event: SessionEvent) => {
      events.push(event);
    }),
    readAll: vi.fn(async () => events),
  };
}

/** A conforming port: a `done` scripted without a `model` gets the requested one (ADR-0034 D1). */
function fakePort(events: Array<{ type: string; [key: string]: unknown }>): ProviderPort {
  return {
    sendToProvider: (request) =>
      (async function* () {
        for (const event of events) {
          yield (
            event.type === "done" && !("model" in event)
              ? { ...event, model: request.model }
              : event
          ) as never;
        }
      })(),
  };
}

function speech(t: number, speaker: "me" | "them", text: string): SessionEvent {
  return { kind: "speech", t, speaker, text };
}

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "recap-session-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

describe("runRecap", () => {
  it("first recap: chunks the conversation, calls the provider once per chunk carrying the running summary, and appends one recap event", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    for (let i = 0; i < 6; i++)
      await eventLog.append(speech(1000 + i * 1000, i % 2 ? "me" : "them", "w".repeat(3000)));
    const requests: ProviderRequest[] = [];
    let n = 0;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        requests.push(request);
        n += 1;
        return fakePort([
          {
            type: "done",
            text: `## Summary\nS${n}\n## Agreements\n- none\n## Open points\n- none\n## Next steps\n- none`,
            finishReason: "stop",
          },
        ]).sendToProvider(request);
      },
    };

    const events = await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "local-x",
            reasoningMode: "local-llama",
          })),
        },
        "r1",
        unaborted(),
      ),
    );

    // 6 turns x ~3006 chars each = ~18k chars -> 2 chunks at 16k.
    expect(events).toEqual([
      { type: "progress", chunk: 1, chunks: 2 },
      { type: "progress", chunk: 2, chunks: 2 },
      { type: "done" },
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[0]!.systemPrompt).toBe(RECAP_INSTRUCTIONS);
    expect(requests[0]!.messages[0]!.content).toContain("## Previous recap\n(none)");
    expect(requests[1]!.messages[0]!.content).toContain("## Previous recap\n## Summary\nS1");

    const recap = eventLog.append.mock.calls.at(-1)![0] as RecapEvent;
    expect(recap).toMatchObject({
      kind: "recap",
      recapId: "r1",
      coverageStartMs: 1000,
      coverageEndMs: 6000,
      modelId: "local-x",
      chunks: 2,
    });
    expect(recap.text).toContain("S2");
    expect(recap.predecessorRecapId).toBeUndefined();
  });

  it("second recap: reuses the predecessor and only processes newer speech", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "old"));
    await eventLog.append({
      kind: "recap",
      t: 1500,
      recapId: "r0",
      coverageStartMs: 1000,
      coverageEndMs: 1000,
      text: "## Summary\nOld.",
      modelId: "m",
      chunks: 1,
    });
    await eventLog.append(speech(2000, "me", "new"));

    const requests: ProviderRequest[] = [];
    const port: ProviderPort = {
      sendToProvider: (request) => {
        requests.push(request);
        return fakePort([
          { type: "done", text: "## Summary\nMerged.", finishReason: "stop" },
        ]).sendToProvider(request);
      },
    };

    await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "m",
            reasoningMode: "local-llama",
          })),
        },
        "r1",
        unaborted(),
      ),
    );

    expect(requests).toHaveLength(1);
    const content = requests[0]!.messages[0]!.content as string;
    expect(content).toContain("## Previous recap\n## Summary\nOld.");
    expect(content).toContain("me: new");
    expect(content).not.toContain("them: old");
    expect(eventLog.append.mock.calls.at(-1)![0]).toMatchObject({
      kind: "recap",
      predecessorRecapId: "r0",
      coverageStartMs: 1000,
      coverageEndMs: 2000,
    });
  });

  it("says 'Nothing new to recap since HH:MM.' when a predecessor exists, rather than the no-predecessor message (item 4, 2026-09-11 fix wave)", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "old"));
    await eventLog.append({
      kind: "recap",
      t: 1500,
      recapId: "r0",
      coverageStartMs: 1000,
      coverageEndMs: 1000,
      text: "## Summary\nOld.",
      modelId: "m",
      chunks: 1,
    });

    const nothing = await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port: fakePort([]),
            modelId: "m",
            reasoningMode: "local-llama",
          })),
        },
        "r1",
        unaborted(),
      ),
    );

    expect(nothing).toEqual([
      { type: "failed", message: `Nothing new to recap since ${formatClock(1000)}.` },
    ]);
  });

  it("fails without a provider call when nothing new was said, when the provider is refused, and on a mid-chunk error; appends nothing", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    const resolve = vi.fn(async () => ({
      ok: true as const,
      port: fakePort([{ type: "error", message: "boom" }]),
      modelId: "m",
      reasoningMode: "local-llama" as const,
    }));

    const nothing = await drain(
      runRecap(
        profile.slug,
        null,
        { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(resolve) },
        "r",
        unaborted(),
      ),
    );
    expect(nothing).toEqual([{ type: "failed", message: "Nothing to recap yet." }]);
    expect(resolve).not.toHaveBeenCalled();

    await eventLog.append(speech(1000, "them", "hi"));
    const refused = await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: false,
            reason: "no local model",
            reasoningMode: "local-llama",
          })),
        },
        "r",
        unaborted(),
      ),
    );
    expect(refused).toEqual([{ type: "failed", message: "no local model" }]);

    const errored = await drain(
      runRecap(
        profile.slug,
        null,
        { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(resolve) },
        "r",
        unaborted(),
      ),
    );
    expect(errored.at(-1)).toEqual({ type: "failed", message: "boom" });
    expect(
      eventLog.append.mock.calls.filter(([e]) => (e as SessionEvent).kind === "recap"),
    ).toHaveLength(0);
  });

  it("respects the cutoff and runs the preparation barrier like an ask", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "before"));
    await eventLog.append(speech(9000, "me", "after"));
    const prepare = vi.fn(async () => ({ pending: 0, reason: null }));
    const requests: ProviderRequest[] = [];
    const port: ProviderPort = {
      sendToProvider: (request) => {
        requests.push(request);
        return fakePort([
          { type: "done", text: "## Summary\nx", finishReason: "stop" },
        ]).sendToProvider(request);
      },
    };
    const cutoff = { atEpochMs: 5000, lastFrameIndexByChannel: { mic: 1, system: 1 } };

    await drain(
      runRecap(
        profile.slug,
        cutoff,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "m",
            reasoningMode: "local-llama",
          })),
          prepareContext: { prepare, awaitDecision: vi.fn() },
        },
        "r",
        unaborted(),
      ),
    );

    expect(prepare).toHaveBeenCalledWith(cutoff, expect.anything());
    expect(requests[0]!.messages[0]!.content).not.toContain("after");
  });

  it("treats a `proceed` decision as `wait`, never advancing past unsettled speech (item 2, 2026-09-11 fix wave)", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "hi"));
    const prepare = vi.fn(async () => ({ pending: 1, reason: "still transcribing" }));
    let decisionCalls = 0;
    const awaitDecision = vi.fn(async () => {
      decisionCalls += 1;
      // A stale client sending `proceed` must not be trusted: the barrier
      // loops back to `prepare` exactly as it would for `wait`. Only the
      // second decision, `cancel`, is allowed to end the run.
      return decisionCalls === 1 ? ("proceed" as const) : ("cancel" as const);
    });
    const cutoff = { atEpochMs: 5000, lastFrameIndexByChannel: { mic: 1, system: 1 } };

    const events = await drain(
      runRecap(
        profile.slug,
        cutoff,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port: fakePort([]),
            modelId: "m",
            reasoningMode: "local-llama",
          })),
          prepareContext: { prepare, awaitDecision },
        },
        "r",
        unaborted(),
      ),
    );

    // Two full prepare/decide rounds, never a provider call: `proceed` looped
    // the barrier instead of breaking out of it.
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toEqual({ type: "cancelled" });
    expect(events.every((e) => e.type !== "progress")).toBe(true);
  });

  it("a stalled chunk ends the job within the deadline rather than hanging, and persists nothing", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "hi"));

    const stalledPort: ProviderPort = {
      // Never yields anything; `runProviderStream`'s deadline must end the run.
      sendToProvider: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => new Promise(() => {}),
        }),
      }),
    };

    const events = await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port: stalledPort,
            modelId: "m",
            reasoningMode: "local-llama",
          })),
          deadlines: TEST_DEADLINES,
        },
        "r",
        unaborted(),
      ),
    );

    expect(events.at(-1)!.type).toBe("failed");
    expect(eventLog.append.mock.calls).toHaveLength(1); // the "hi" speech event only
  });

  it("aborting between chunks stops the loop and persists nothing", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    for (let i = 0; i < 6; i++)
      await eventLog.append(speech(1000 + i * 1000, i % 2 ? "me" : "them", "w".repeat(3000)));

    const controller = new AbortController();
    let calls = 0;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        calls += 1;
        if (calls === 1) controller.abort();
        return fakePort([
          { type: "done", text: "## Summary\nx", finishReason: "stop" },
        ]).sendToProvider(request);
      },
    };

    const events = await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "m",
            reasoningMode: "local-llama",
          })),
        },
        "r",
        controller.signal,
      ),
    );

    expect(events.at(-1)).toEqual({ type: "cancelled" });
    expect(calls).toBe(1); // the second chunk's call is never made
    expect(
      eventLog.append.mock.calls.filter(([e]) => (e as SessionEvent).kind === "recap"),
    ).toHaveLength(0);
  });

  it("a job whose provider is refused persists nothing and makes no further calls", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "hi"));
    const resolve = vi.fn(async () => ({
      ok: false as const,
      reason: "confidential profile",
      reasoningMode: "local-llama" as const,
    }));

    const events = await drain(
      runRecap(
        profile.slug,
        null,
        { profilesRoot, eventLog, resolveProvider: fakeRecapProviderResolver(resolve) },
        "r",
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "failed", message: "confidential profile" }]);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(eventLog.append.mock.calls).toHaveLength(1); // the "hi" speech event only
  });
});

describe("runRecap — the Recap lifecycle log (item 3, 2026-09-11 fix wave)", () => {
  let collectorCount = 0;
  function collector(): LogRecord[] {
    const records: LogRecord[] = [];
    collectorCount += 1;
    registerSink({
      name: `recap-session-collector-${collectorCount}`,
      write: (r) => records.push(r),
    });
    return records;
  }

  beforeEach(() => {
    clearSinks();
    setLogLevel("debug");
  });
  afterEach(() => {
    clearSinks();
  });

  /**
   * The one job in the app that makes several provider calls per press was
   * previously invisible in the log. A successful two-chunk recap must now
   * emit `recap.started`, one `recap.chunk_finished` per chunk, and
   * `recap.finished`, all sharing `recapId` — and never leak the
   * conversation's own text, which redaction-by-allowlist would otherwise
   * only catch by accident.
   */
  it("logs recap.started, two recap.chunk_finished, and recap.finished, with no conversation text in any field", async () => {
    const records = collector();
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    const secretSpeech = "Blorvath-secret-turn-51203";
    for (let i = 0; i < 6; i++)
      await eventLog.append(
        speech(1000 + i * 1000, i % 2 ? "me" : "them", `${secretSpeech}-${i} ${"w".repeat(3000)}`),
      );
    const secretAnswer = "Nectaris-secret-recap-88410";

    const port: ProviderPort = {
      sendToProvider: (request) =>
        fakePort([
          {
            type: "done",
            text: `## Summary\n${secretAnswer}`,
            finishReason: "stop",
            usage: { inputTokens: 20, outputTokens: 8, totalTokens: 28, cachedTokens: 0 },
          },
        ]).sendToProvider(request),
    };

    const events = await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "gemini-2.5-flash",
            reasoningMode: "gemini",
          })),
        },
        "recap-log-test",
        unaborted(),
      ),
    );
    expect(events.at(-1)).toEqual({ type: "done" });

    const eventNames = records.map((r) => r.event);
    expect(eventNames).toEqual([
      "recap.started",
      "recap.chunk_finished",
      "recap.chunk_finished",
      "recap.finished",
    ]);

    const started = records.find((r) => r.event === "recap.started");
    const finished = records.find((r) => r.event === "recap.finished");
    expect(started?.fields).toMatchObject({
      recapId: "recap-log-test",
      chunks: 2,
      model: "gemini-2.5-flash",
      reasoningMode: "gemini",
      reusedPredecessor: false,
    });
    expect(typeof started?.fields?.turns).toBe("number");
    for (const chunkRecord of records.filter((r) => r.event === "recap.chunk_finished")) {
      expect(chunkRecord.fields?.recapId).toBe("recap-log-test");
      expect(chunkRecord.fields).toMatchObject({
        inputTokens: 20,
        outputTokens: 8,
        totalTokens: 28,
        // `0`, not `null`: the provider genuinely reported zero cached
        // tokens this run, and that is a real value, not an absence.
        cachedTokens: 0,
      });
    }
    expect(finished?.fields).toMatchObject({ recapId: "recap-log-test", chunks: 2 });
    expect(typeof finished?.fields?.ms).toBe("number");

    const whole = JSON.stringify(records);
    expect(whole).not.toContain(secretSpeech);
    expect(whole).not.toContain(secretAnswer);
  });

  it("logs null (not zero) chunk token fields when the provider reports no usage", async () => {
    const records = collector();
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "hi"));
    const port = fakePort([{ type: "done", text: "## Summary\nx", finishReason: "stop" }]);

    await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "m",
            reasoningMode: "local-llama",
          })),
        },
        "r",
        unaborted(),
      ),
    );

    const chunkFinished = records.find((r) => r.event === "recap.chunk_finished");
    expect(chunkFinished?.fields).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      cachedTokens: null,
    });
  });
});

describe("runRecap — the recorded model (ADR-0034, I5)", () => {
  it("records the model that wrote the last chunk, not the requested one", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    await eventLog.append(speech(1000, "them", "hello"));
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield {
            type: "done" as const,
            text: "## Summary\nHello.",
            finishReason: "stop" as const,
            model: "gemini-3.5-flash-lite",
          };
        })(),
    };

    await drain(
      runRecap(
        profile.slug,
        null,
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeRecapProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "gemini-3.5-flash",
            reasoningMode: "gemini",
          })),
        },
        "r1",
        unaborted(),
      ),
    );

    expect(eventLog.append.mock.calls.at(-1)![0]).toMatchObject({
      kind: "recap",
      modelId: "gemini-3.5-flash-lite",
    });
  });
});
