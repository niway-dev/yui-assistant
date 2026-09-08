import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createProfile,
  readChecklist,
  writeChecklist,
  writeNote,
} from "@invisible-assistant/overlay-core/profile";
import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type { CaptureCutoff } from "@shared/types/transcription";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAsk } from "./ask-session";

async function drain<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

/** Every ask now carries an id and an abort signal; the cases below exercise neither. */
const ASK_ID = "ask-1";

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

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "ask-session-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

describe("runAsk — the Ask orchestration (D15's single entry point, per 09 §6's four-step flow)", () => {
  it("yields an error and appends nothing when the profile does not exist", async () => {
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn();

    const events = await drain(
      runAsk(
        { profileSlug: "no-such-profile", question: "hi" },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events).toEqual([
      { type: "error", message: expect.stringContaining("no-such-profile") },
    ]);
    expect(eventLog.append).not.toHaveBeenCalled();
    expect(resolveProvider).not.toHaveBeenCalled();
  });

  /**
   * `AskRequest.question` is `string | null` (the `askAboutTheCall` shortcut
   * asks with none typed at all — `docs/superpowers/specs/2026-09-07-ask-about-the-call-design.md`).
   * Substituting an instruction for `null` is a later task's job; this
   * generator must not silently coerce it into an empty string or crash — it
   * stops before ever resolving a provider, the same honest way a missing
   * profile does. Uses a real, existing profile so the guard — not a
   * "profile not found" error — is what this test actually proves.
   */
  it("yields an error and appends nothing when the question is null, for an otherwise-valid profile", async () => {
    const profile = await createProfile(profilesRoot, { name: "Some meeting" });
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn();

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: null },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "error", message: expect.any(String) }]);
    expect(eventLog.append).not.toHaveBeenCalled();
    expect(resolveProvider).not.toHaveBeenCalled();
  });

  it("step 4: a confidential-gate refusal yields 'refused' and appends nothing to the durable log", async () => {
    const profile = await createProfile(profilesRoot, {
      name: "Confidential meeting",
      confidential: true,
    });
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: false,
        reason: "This profile is marked confidential...",
        reasoningMode: "local-llama",
      }),
    );

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "What did we agree?" },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "refused", reason: expect.stringContaining("confidential") }]);
    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("steps 1-3: streams text and, only on a real done event, persists exactly one completed ask event with the final text", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const port = fakePort([
      { type: "text-delta", text: "The " },
      { type: "text-delta", text: "answer is 42." },
      { type: "done", text: "The answer is 42.", finishReason: "stop" },
    ]);
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "What is the answer?" },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events.map((e) => e.type)).toEqual(["text-delta", "text-delta", "done"]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        question: "What is the answer?",
        answer: "The answer is 42.",
      }),
    );
  });

  it("step 4: an error mid-stream is surfaced but never persisted as a completed answer", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const port = fakePort([
      { type: "text-delta", text: "partial" },
      { type: "error", message: "provider unavailable" },
    ]);
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "?" },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events.map((e) => e.type)).toEqual(["text-delta", "error"]);
    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("assembles the stable prefix from the real profile instructions/notes/checklist, and the volatile suffix from the real question", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, profile.slug, "cv.md", "Years of experience: 8\n", null);
    const existingChecklist = await readChecklist(profilesRoot, profile.slug);
    await writeChecklist(
      profilesRoot,
      profile.slug,
      [{ id: "abc", text: "Ask about salary" }],
      existingChecklist.revision,
    );

    const eventLog = fakeEventLog();
    let capturedRequest: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        capturedRequest = request;
        return (async function* () {
          yield { type: "done" as const, text: "ok", finishReason: "stop" as const };
        })();
      },
    };
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "Did I ask about salary?" },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(capturedRequest?.model).toBe("gemini-2.5-flash");
    expect(capturedRequest?.systemPrompt).toContain("Years of experience: 8");
    expect(capturedRequest?.systemPrompt).toContain("Ask about salary");
    const userContent = capturedRequest?.messages[0]?.content;
    expect(JSON.stringify(userContent)).toContain("Did I ask about salary?");
  });

  it("attaches a real screenshot's bytes as an image content part when imageRef is given", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    let capturedRequest: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        capturedRequest = request;
        return (async function* () {
          yield { type: "done" as const, text: "ok", finishReason: "stop" as const };
        })();
      },
    };
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );
    const readScreenshotAsDataUrl = vi.fn(async () => "data:image/png;base64,ZmFrZS1wbmctYnl0ZXM=");

    await drain(
      runAsk(
        {
          profileSlug: profile.slug,
          question: "What is on screen?",
          imageRef: "screenshots/foo.png",
        },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(readScreenshotAsDataUrl).toHaveBeenCalledWith("screenshots/foo.png");
    const content = capturedRequest?.messages[0]?.content;
    expect(Array.isArray(content)).toBe(true);
    if (!Array.isArray(content)) throw new Error("unreachable");
    const imagePart = content.find((part) => part.type === "image");
    expect(imagePart).toMatchObject({
      type: "image",
      mimeType: "image/png",
      base64Data: "ZmFrZS1wbmctYnl0ZXM=",
    });
  });

  it("sorts the transcript by t so a late-appended earlier turn reads in spoken order (spec §6)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    await eventLog.append({ t: 2000, kind: "speech", speaker: "me", text: "second" });
    await eventLog.append({ t: 1000, kind: "speech", speaker: "them", text: "first" });

    let capturedRequest: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        capturedRequest = request;
        return (async function* () {
          yield { type: "done" as const, text: "ok", finishReason: "stop" as const };
        })();
      },
    };
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "What happened?" },
        { profilesRoot, eventLog, resolveProvider, readScreenshotAsDataUrl: vi.fn() },
        ASK_ID,
        unaborted(),
      ),
    );

    const content = capturedRequest?.messages[0]?.content;
    expect(Array.isArray(content)).toBe(true);
    if (!Array.isArray(content)) throw new Error("unreachable");
    const textPart = content[0];
    if (textPart?.type !== "text") throw new Error("unreachable");
    expect(textPart.text).toContain("them: first\nme: second");
  });
});

describe("runAsk with a capture cutoff (spec §7: a fixed barrier, a bounded wait, then the person decides)", () => {
  const cutoff: CaptureCutoff = {
    atEpochMs: 10_000,
    lastFrameIndexByChannel: { mic: 40, system: 40 },
  };

  /** A provider that answers immediately and keeps the request it was handed. */
  function recordingProvider(): {
    resolveProvider: () => Promise<ReasoningSessionResult>;
    transcript: () => string;
  } {
    let captured: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        captured = request;
        return (async function* () {
          yield { type: "done" as const, text: "ok", finishReason: "stop" as const };
        })();
      },
    };
    return {
      resolveProvider: async () => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
      transcript: () => {
        const content = captured?.messages[0]?.content;
        if (!Array.isArray(content)) throw new Error("unreachable");
        const textPart = content[0];
        if (textPart?.type !== "text") throw new Error("unreachable");
        return textPart.text;
      },
    };
  }

  it("prepares the context before reading events, and excludes what was spoken after the cutoff", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const order: string[] = [];
    const stored: SessionEvent[] = [
      { t: 9_000, kind: "speech", speaker: "them", text: "before", durationMs: 500 },
      { t: 10_500, kind: "speech", speaker: "them", text: "after", durationMs: 500 },
      { t: 9_900, kind: "screen", imageRef: "screenshots/a.png" },
    ];
    const eventLog = {
      append: vi.fn(async () => {}),
      readAll: vi.fn(async () => {
        order.push("read");
        return stored;
      }),
    };
    const provider = recordingProvider();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q", captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog,
          resolveProvider: provider.resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          prepareContext: {
            prepare: async () => {
              order.push("prepare");
              return { pending: 0, reason: null };
            },
            awaitDecision: async () => "proceed",
          },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(order).toEqual(["prepare", "read"]);
    expect(provider.transcript()).toContain("them: before");
    expect(provider.transcript()).not.toContain("after");
  });

  it("yields context-incomplete with a visible reason and honours 'proceed'", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const provider = recordingProvider();

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q", captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: provider.resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          prepareContext: {
            prepare: async () => ({ pending: 2, reason: "2 segments still transcribing" }),
            awaitDecision: async () => "proceed",
          },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events[0]).toEqual({
      type: "context-incomplete",
      pendingSegments: 2,
      reason: "2 segments still transcribing",
    });
    expect(events.at(-1)?.type).toBe("done");
  });

  it("'wait' re-runs preparation with the same cutoff; 'cancel' yields cancelled and writes nothing", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const prepare = vi
      .fn()
      .mockResolvedValueOnce({ pending: 1, reason: "1 pending" })
      .mockResolvedValueOnce({ pending: 0, reason: null });
    const provider = recordingProvider();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q", captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: provider.resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          prepareContext: { prepare, awaitDecision: async () => "wait" },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare.mock.calls[1]?.[0]).toBe(cutoff);

    const cancelEventLog = fakeEventLog();
    const resolveProvider = vi.fn();
    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q", captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog: cancelEventLog,
          resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          prepareContext: {
            prepare: async () => ({ pending: 1, reason: "1 pending" }),
            awaitDecision: async () => "cancel",
          },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["context-incomplete", "cancelled"]);
    expect(cancelEventLog.append).not.toHaveBeenCalled();
    expect(resolveProvider).not.toHaveBeenCalled();
  });

  it("cancels an ask whose session closed during preparation, instead of asking the model anyway", async () => {
    const controller = new AbortController();
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn();

    const events = await drain(
      runAsk(
        // A slug with no profile behind it: reading the profile — which spec
        // §7's "session close cancels preparation" forbids reaching at all —
        // would surface here as an `error` event rather than `cancelled`.
        { profileSlug: "no-such-profile", question: "q", captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog,
          resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          prepareContext: {
            // What a close during preparation actually looks like:
            // `waitForSettled` reports a cancelled wait as `pending: 0`,
            // because the barrier was abandoned, not because it was met.
            prepare: async () => {
              controller.abort();
              return { pending: 0, reason: "The session closed while preparing" };
            },
            awaitDecision: async () => "cancel",
          },
        },
        ASK_ID,
        controller.signal,
      ),
    );

    expect(events).toEqual([{ type: "cancelled" }]);
    expect(resolveProvider).not.toHaveBeenCalled();
    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("without a cutoff there is no capture owner to wait for, so preparation never runs", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const prepare = vi.fn();
    const provider = recordingProvider();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: provider.resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          prepareContext: { prepare, awaitDecision: async () => "proceed" },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(prepare).not.toHaveBeenCalled();
  });
});
