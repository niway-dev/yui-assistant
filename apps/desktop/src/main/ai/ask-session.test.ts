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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAsk } from "./ask-session";

async function drain<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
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
      ),
    );

    expect(events).toEqual([
      { type: "error", message: expect.stringContaining("no-such-profile") },
    ]);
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
