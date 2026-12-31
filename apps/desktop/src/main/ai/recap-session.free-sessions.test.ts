import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeRecapProviderResolver } from "../session/session-manager";
import { runRecap, type RecapSessionDeps } from "./recap-session";

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "recap-session-free-"));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(profilesRoot, { recursive: true, force: true });
});

async function drain<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

function fakeEventLog() {
  const events: SessionEvent[] = [];
  return {
    events,
    log: {
      append: vi.fn(async (event: SessionEvent) => {
        events.push(event);
      }),
      readAll: vi.fn(async () => events),
    },
  };
}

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

const SESSION = { sessionId: "s1", startedAt: 2_000 };

async function profile(): Promise<string> {
  return (await createProfile(profilesRoot, { name: "P" })).slug;
}

function speech(t: number, text: string): SessionEvent {
  return { kind: "speech", t, speaker: "them", text };
}

function deps(
  eventLog: ReturnType<typeof fakeEventLog>,
  port: ProviderPort,
  overrides: Partial<RecapSessionDeps> = {},
): RecapSessionDeps {
  return {
    profilesRoot,
    eventLog: eventLog.log,
    resolveProvider: fakeRecapProviderResolver(async () => ({
      ok: true,
      port,
      modelId: "m",
      reasoningMode: "local-llama",
    })),
    ...overrides,
  };
}

describe("runRecap — free sessions", () => {
  it("refuses at the top before reading events or calling the provider", async () => {
    const slug = await profile();
    const eventLog = fakeEventLog();
    await eventLog.log.append(speech(1000, "hello"));
    const check = vi.fn(() => ({ ok: false as const, code: "sign-in-required" as const }));
    const resolveProvider = vi.fn();
    const events = await drain(
      runRecap(
        slug,
        null,
        {
          ...deps(eventLog, fakePort([])),
          resolveProvider: fakeRecapProviderResolver(resolveProvider),
          freeSessions: { check },
          session: SESSION,
        },
        "r1",
        new AbortController().signal,
      ),
    );
    expect(events).toEqual([{ type: "refused", code: "sign-in-required" }]);
    expect(check).toHaveBeenCalledWith(SESSION);
    expect(eventLog.log.readAll).not.toHaveBeenCalled();
    expect(eventLog.log.append).toHaveBeenCalledTimes(1);
    expect(resolveProvider).not.toHaveBeenCalled();
  });

  it("charges after the recap event is saved, before done is yielded", async () => {
    const slug = await profile();
    const eventLog = fakeEventLog();
    await eventLog.log.append(speech(1000, "hello"));
    const order: string[] = [];
    const originalAppend = eventLog.log.append.getMockImplementation()!;
    eventLog.log.append.mockImplementation(async (event: SessionEvent) => {
      await originalAppend(event);
      if (event.kind === "recap") order.push("append");
    });
    const charge = vi.fn(() => order.push("charge"));
    for await (const event of runRecap(
      slug,
      null,
      deps(eventLog, fakePort([{ type: "done", text: "## Summary\nS", finishReason: "stop" }]), {
        freeSessions: { check: () => ({ ok: true, charge }) },
        session: SESSION,
      }),
      "r1",
      new AbortController().signal,
    )) {
      if (event.type === "done") order.push("done");
    }
    expect(order).toEqual(["append", "charge", "done"]);
    expect(charge).toHaveBeenCalledTimes(1);
    expect(eventLog.log.append).toHaveBeenCalledTimes(2);
  });

  it("never charges a failed, empty, cancelled or speechless recap", async () => {
    const slug = await profile();
    for (const scenario of [
      {
        speech: [] as SessionEvent[],
        port: fakePort([]),
        aborted: false,
      },
      {
        speech: [speech(1000, "hello")],
        port: fakePort([{ type: "error", message: "boom" }]),
        aborted: false,
      },
      {
        speech: [speech(1000, "hello")],
        port: fakePort([{ type: "done", text: "   ", finishReason: "stop" }]),
        aborted: false,
      },
      {
        speech: [speech(1000, "hello")],
        port: fakePort([]),
        aborted: true,
      },
    ]) {
      const eventLog = fakeEventLog();
      for (const event of scenario.speech) await eventLog.log.append(event);
      const before = eventLog.log.append.mock.calls.length;
      const charge = vi.fn();
      const controller = new AbortController();
      if (scenario.aborted) controller.abort();
      await drain(
        runRecap(
          slug,
          null,
          deps(eventLog, scenario.port, {
            freeSessions: { check: () => ({ ok: true, charge }) },
            session: SESSION,
          }),
          "r1",
          controller.signal,
        ),
      );
      expect(charge).not.toHaveBeenCalled();
      expect(
        eventLog.log.append.mock.calls
          .slice(before)
          .filter((call) => (call[0] as SessionEvent).kind === "recap"),
      ).toHaveLength(0);
    }
  });
});
