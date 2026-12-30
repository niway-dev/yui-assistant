import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile } from "@invisible-assistant/overlay-core/profile";
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskStreamEvent } from "@shared/types/ask";
import type { FreeSessionsCheckResult } from "../free-sessions/free-sessions-service";
import { fakeAskProviderResolver } from "../session/session-manager";
import { writeEvidence } from "./evidence-store";
import { runAsk, type AskSessionDeps } from "./ask-session";

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "ask-session-free-"));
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

function depsFor(
  _profileSlug: string,
  overrides: Partial<AskSessionDeps> & { port?: ProviderPort } = {},
): AskSessionDeps {
  const { port, ...rest } = overrides;
  return {
    profilesRoot,
    eventLog: fakeEventLog().log,
    resolveProvider: fakeAskProviderResolver(async () => ({
      ok: true,
      port: port ?? fakePort([{ type: "done", text: "ok", finishReason: "stop" }]),
      modelId: "gemini-2.5-flash",
      reasoningMode: "gemini",
    })),
    readScreenshotAsDataUrl: vi.fn(async () => null),
    getLocale: () => "en",
    getSessionDir: () => profilesRoot,
    ...rest,
  };
}

const SESSION = { sessionId: "s1", startedAt: 2_000 };

async function profile(name = "P"): Promise<string> {
  return (await createProfile(profilesRoot, { name })).slug;
}

describe("runAsk — free sessions", () => {
  it("refuses at the top of Ask and Explain before any provider or pending-speech wait, carrying the code", async () => {
    const slug = await profile();
    const check = vi.fn(
      (): FreeSessionsCheckResult => ({
        ok: false,
        code: "sign-in-required",
      }),
    );
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn();
    const prepare = vi.fn();
    const deps = {
      ...depsFor(slug, { eventLog: eventLog.log, freeSessions: { check }, session: SESSION }),
      resolveProvider: fakeAskProviderResolver(resolveProvider),
      prepareContext: {
        prepare,
        awaitDecision: vi.fn(),
      },
    } as AskSessionDeps;

    const ask = await drain(
      runAsk(
        {
          profileSlug: slug,
          action: "ask",
          question: "hi",
          captureCutoff: {
            atEpochMs: 1,
            segments: [],
          } as never,
        },
        deps,
        "ask-1",
        new AbortController().signal,
      ),
    );
    expect(ask).toEqual([
      {
        type: "refused",
        reason: expect.stringContaining("Sign in"),
        code: "sign-in-required",
      },
    ]);
    expect(check).toHaveBeenCalledWith(SESSION);
    expect(resolveProvider).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(eventLog.log.append).not.toHaveBeenCalled();

    const explain = await drain(
      runAsk(
        { profileSlug: slug, action: "explain", question: null, parentAskId: "parent" },
        deps,
        "exp-1",
        new AbortController().signal,
      ),
    );
    expect(explain).toEqual([
      {
        type: "refused",
        reason: expect.stringContaining("Sign in"),
        code: "sign-in-required",
      },
    ]);
    expect(eventLog.log.append).not.toHaveBeenCalled();
  });

  it("charges after the answer is saved and before done is yielded", async () => {
    const slug = await profile();
    const order: string[] = [];
    const eventLog = fakeEventLog();
    eventLog.log.append.mockImplementation(async (event: SessionEvent) => {
      order.push("append");
      eventLog.events.push(event);
    });
    const charge = vi.fn(() => order.push("charge"));
    const deps = depsFor(slug, {
      eventLog: eventLog.log,
      session: SESSION,
      freeSessions: {
        check: () => ({ ok: true, charge }),
      },
    });

    for await (const event of runAsk(
      { profileSlug: slug, question: "hi" },
      deps,
      "ask-1",
      new AbortController().signal,
    )) {
      if (event.type === "done") order.push("done");
    }
    expect(order).toEqual(["append", "charge", "done"]);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it("still yields done when the charge fails, so a saved answer is never turned into an error", async () => {
    const slug = await profile();
    const charge = vi.fn(() => {
      throw new Error("disk full");
    });
    const events = await drain(
      runAsk(
        { profileSlug: slug, question: "hi" },
        depsFor(slug, {
          eventLog: fakeEventLog().log,
          session: SESSION,
          freeSessions: { check: () => ({ ok: true, charge }) },
        }),
        "ask-1",
        new AbortController().signal,
      ),
    );
    expect(charge).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toMatchObject({ type: "done", text: "ok" });
  });

  it.each([
    [
      "provider error",
      {
        port: fakePort([{ type: "error", message: "boom" }]),
        deadlines: { firstChunkMs: 50, overallMs: 50 },
      },
    ],
    [
      "timeout",
      {
        port: { sendToProvider: () => (async function* () {})() },
        deadlines: { firstChunkMs: 5, overallMs: 5 },
      },
    ],
    [
      "empty answer",
      {
        port: fakePort([{ type: "done", text: "   ", finishReason: "stop" }]),
      },
    ],
    [
      "provider cancelled",
      {
        port: fakePort([]),
        signal: (() => {
          const controller = new AbortController();
          controller.abort();
          return controller.signal;
        })(),
      },
    ],
    [
      "interrupted after text",
      {
        port: fakePort([
          { type: "text-delta", text: "partial" },
          { type: "error", message: "boom" },
        ]),
      },
    ],
  ])("never charges on %s", async (_name, scenario) => {
    const slug = await profile();
    const charge = vi.fn();
    const { signal, ...rest } = scenario as {
      port: ProviderPort;
      deadlines?: { firstChunkMs: number; overallMs: number };
      signal?: AbortSignal;
    };
    const deps = depsFor(slug, {
      ...rest,
      eventLog: fakeEventLog().log,
      session: SESSION,
      freeSessions: {
        check: () => ({ ok: true, charge }),
      },
    });
    await drain(
      runAsk(
        { profileSlug: slug, question: "hi" },
        deps,
        "ask-1",
        signal ?? new AbortController().signal,
      ),
    );
    expect(charge).not.toHaveBeenCalled();
  });

  it("Explain charges when done arrives with text, before yielding it; not on an error", async () => {
    const slug = await profile();
    const sessionDir = await mkdtemp(join(tmpdir(), "free-explain-"));
    try {
      await writeEvidence(sessionDir, {
        version: 1,
        askId: "parent",
        action: "analyze-screen",
        modelId: "m",
        systemPrompt: "SYS",
        volatileSuffix: "VOL",
        imageRef: null,
        toolResults: [],
        locale: "en",
      });
      const eventLog = fakeEventLog();
      await eventLog.log.append({
        kind: "ask",
        t: 1,
        askId: "parent",
        action: "analyze-screen",
        question: null,
        answer: "ORIGINAL",
        evidenceRef: "evidence/parent.json",
      });
      const order: string[] = [];
      const charge = vi.fn(() => order.push("charge"));
      const deps = depsFor(slug, {
        eventLog: eventLog.log,
        getSessionDir: () => sessionDir,
        session: SESSION,
        freeSessions: { check: () => ({ ok: true, charge }) },
        port: fakePort([{ type: "done", text: "BECAUSE", finishReason: "stop" }]),
      });
      for await (const event of runAsk(
        { profileSlug: slug, action: "explain", question: null, parentAskId: "parent" },
        deps,
        "exp-1",
        new AbortController().signal,
      )) {
        if (event.type === "done") order.push("done");
      }
      expect(order).toEqual(["charge", "done"]);
      expect(charge).toHaveBeenCalledTimes(1);
    } finally {
      await rm(sessionDir, { recursive: true, force: true });
    }
  });

  it("does not charge Explain when the provider errors or returns empty text", async () => {
    const slug = await profile();
    const sessionDir = await mkdtemp(join(tmpdir(), "free-explain-"));
    try {
      for (const events of [
        [{ type: "error", message: "boom" }],
        [{ type: "done", text: "  ", finishReason: "stop" }],
      ]) {
        await writeEvidence(sessionDir, {
          version: 1,
          askId: `parent-${events[0]!.type}`,
          action: "analyze-screen",
          modelId: "m",
          systemPrompt: "SYS",
          volatileSuffix: "VOL",
          imageRef: null,
          toolResults: [],
          locale: "en",
        });
        const eventLog = fakeEventLog();
        await eventLog.log.append({
          kind: "ask",
          t: 1,
          askId: `parent-${events[0]!.type}`,
          action: "analyze-screen",
          question: null,
          answer: "ORIGINAL",
          evidenceRef: `evidence/parent-${events[0]!.type}.json`,
        });
        const charge = vi.fn();
        const eventsOut: AskStreamEvent[] = await drain(
          runAsk(
            {
              profileSlug: slug,
              action: "explain",
              question: null,
              parentAskId: `parent-${events[0]!.type}`,
            },
            depsFor(slug, {
              eventLog: eventLog.log,
              getSessionDir: () => sessionDir,
              session: SESSION,
              freeSessions: { check: () => ({ ok: true, charge }) },
              port: fakePort(events),
            }),
            "exp",
            new AbortController().signal,
          ),
        );
        expect(eventsOut.length).toBeGreaterThan(0);
        expect(charge).not.toHaveBeenCalled();
      }
    } finally {
      await rm(sessionDir, { recursive: true, force: true });
    }
  });
});
