import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import { RECAP_INSTRUCTIONS } from "@invisible-assistant/overlay-core/recap";
import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type { RecapEvent, SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function fakePort(events: Array<{ type: string; [key: string]: unknown }>): ProviderPort {
  return {
    sendToProvider: () =>
      (async function* () {
        for (const event of events) yield event as never;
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
