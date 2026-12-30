import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createProfile,
  readChecklist,
  readHistory,
  writeChecklist,
  writeHistory,
  writeNote,
} from "@invisible-assistant/overlay-core/profile";
import type {
  ProviderPort,
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import type { ReasoningSessionResult } from "@invisible-assistant/overlay-core/reasoning-session";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type { CaptureCutoff } from "@shared/types/transcription";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANSWER_MODEL_INFO,
  BYOK_MODEL_ID_BY_VENDOR,
  effortFor,
  type AnswerPreferences,
  type RequestKind,
} from "@shared/types";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink, setLogLevel } from "../observability/log";
import {
  fakeAskProviderResolver,
  type AskProviderResolver,
  type ReasoningProviderProfile,
} from "../session/session-manager";
import {
  ANALYZE_SCREEN_INSTRUCTION,
  ASSIST_ME_INSTRUCTION,
  EXPLAIN_INSTRUCTION,
  GENERAL_ASK_NOTE,
  SOLO_ASSIST_INSTRUCTION,
  SOLO_SESSION_NOTE,
  coreInstructions,
} from "@invisible-assistant/overlay-core/core-instructions";
import { ASK_SAVE_FAILED_MESSAGE, EXPLAIN_NOT_AVAILABLE_MESSAGE, runAsk } from "./ask-session";
import { EMPTY_ANSWER_MESSAGE } from "./chat-provider";
import { ASK_NO_TERMINAL_MESSAGE, ASK_TIMEOUT_MESSAGE } from "./ask-deadlines";
import { readEvidence, writeEvidence } from "./evidence-store";

/** What the real resolver attaches for BYOK/GEMINI: the registry's effort for a request kind. */
const BYOK_GEMINI_PREFERENCES: AnswerPreferences = {
  version: 1,
  tier: "BYOK",
  vendor: "GEMINI",
  modelId: BYOK_MODEL_ID_BY_VENDOR.GEMINI,
  localModelId: "local-model",
};
const byokGeminiEffort = (kind: RequestKind) =>
  effortFor(BYOK_GEMINI_PREFERENCES, kind, ANSWER_MODEL_INFO[BYOK_MODEL_ID_BY_VENDOR.GEMINI]);

/** Deadlines short enough to fire within a test's lifetime with no real sleep. */
const TEST_DEADLINES = { firstChunkMs: 5, overallMs: 5 };

async function drain<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

/** Every ask now carries an id and an abort signal; the cases below exercise neither. */
const ASK_ID = "ask-1";

/** Keeps `runAskAndCaptureProviderRequest`'s throwaway profiles from colliding. */
let capturedRequestCount = 0;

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

/**
 * A conforming port: a `done` scripted without a `model` is stamped with the
 * requested one, as a provider that did not fall back would (ADR-0034 D1).
 */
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

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "ask-session-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

/**
 * Runs a real ask against a fresh profile and hands back the text the
 * provider actually received, so a test can assert on it without repeating
 * `ask-session.test.ts`'s own request-capturing boilerplate. `messages` mirrors
 * `ProviderRequest.messages`, flattened to each turn's text content.
 */
async function runAskAndCaptureProviderRequest(
  overrides: Partial<Parameters<typeof runAsk>[0]> & {
    question: string | null;
    /** Writes notes/history/checklist before the ask runs, so a test asserting what a mode omits has something real to omit. */
    seedProfile?: (slug: string) => Promise<void>;
    /** Seeds the session log the transcript is built from. */
    events?: readonly SessionEvent[];
    /** Overrides the app locale `getLocale` reports; defaults to `"en"`. */
    locale?: string;
    /** When set, the deps report this session kind; absent leaves `getSessionKind` out. */
    sessionKind?: "call" | "solo";
    /** Successive `getSessionKind` answers (the last repeats); takes precedence over `sessionKind`. */
    sessionKindReads?: readonly ("call" | "solo")[];
    /** The session is solo until the provider is resolved, then reports `call` (it ended mid-ask). */
    soloUntilProviderResolved?: boolean;
    /** The session folder `getSessionDir` reports; defaults to `profilesRoot`. */
    sessionDir?: string;
  },
): Promise<{ messages: string[]; systemPrompt: string; notesTool: boolean | undefined }> {
  const {
    seedProfile,
    events = [],
    locale,
    sessionKind,
    sessionKindReads,
    soloUntilProviderResolved,
    sessionDir,
    ...request
  } = overrides;
  // Unique per call: a test that runs the same question through two modes
  // would otherwise collide on the slug.
  capturedRequestCount += 1;
  const profile = await createProfile(profilesRoot, { name: `Interview ${capturedRequestCount}` });
  await seedProfile?.(profile.slug);
  const eventLog = fakeEventLog();
  for (const event of events) await eventLog.append(event);
  let capturedRequest: ProviderRequest | undefined;
  const port: ProviderPort = {
    sendToProvider: (request) => {
      capturedRequest = request;
      return (async function* () {
        yield {
          type: "done" as const,
          model: "gemini-2.5-flash",
          text: "ok",
          finishReason: "stop" as const,
        };
      })();
    },
  };
  // Typed with the profile parameter so `mock.calls` keeps what the resolver
  // was asked for; a zero-argument `vi.fn` records an empty tuple.
  const resolveProvider = vi.fn(
    async (_profile: ReasoningProviderProfile): Promise<ReasoningSessionResult> => ({
      ok: true,
      port,
      modelId: "gemini-2.5-flash",
      reasoningMode: "gemini",
    }),
  );

  await drain(
    runAsk(
      { profileSlug: profile.slug, ...request },
      {
        profilesRoot,
        eventLog,
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: vi.fn(),
        getLocale: () => locale ?? "en",
        getSessionDir: () => sessionDir ?? profilesRoot,
        ...(soloUntilProviderResolved
          ? { getSessionKind: () => (resolveProvider.mock.calls.length > 0 ? "call" : "solo") }
          : sessionKindReads
            ? {
                getSessionKind: (() => {
                  let reads = 0;
                  return () => sessionKindReads[Math.min(reads++, sessionKindReads.length - 1)]!;
                })(),
              }
            : sessionKind
              ? { getSessionKind: () => sessionKind }
              : {}),
      },
      ASK_ID,
      unaborted(),
    ),
  );

  const content = capturedRequest?.messages[0]?.content;
  if (!Array.isArray(content)) throw new Error("unreachable");
  const textPart = content.find((part) => part.type === "text");
  if (!textPart || textPart.type !== "text") throw new Error("unreachable");
  // What the resolver was asked for, alongside what the provider then
  // received: the notes tool is registered (or not) at resolution time, so a
  // test about the boundary has to see this argument as well as the prompt.
  return {
    messages: [textPart.text],
    systemPrompt: capturedRequest?.systemPrompt ?? "",
    notesTool: resolveProvider.mock.calls.at(0)?.[0]?.notesTool,
  };
}

describe("runAsk — the Ask orchestration (D15's single entry point, per 09 §6's four-step flow)", () => {
  it("yields an error and appends nothing when the profile does not exist", async () => {
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn();

    const events = await drain(
      runAsk(
        { profileSlug: "no-such-profile", question: "hi" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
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
   * asks with none typed at all — `docs/specs/2026-09-07-ask-about-the-call-design.md`).
   * `null` with no action defaults to `assist-me` (`effectiveAction`), whose
   * instruction is substituted before anything ever reaches the provider —
   * never coerced into an empty string, and never treated as a reason to
   * stop the way a missing profile is. An explicit `action: "assist-me"`
   * takes the same path.
   */
  it("sends the instruction verbatim when no question was typed", async () => {
    const legacy = await runAskAndCaptureProviderRequest({ question: null });
    expect(legacy.messages.at(-1)).toContain(`## Question\n${ASSIST_ME_INSTRUCTION}`);

    const explicit = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
    });
    expect(explicit.messages.at(-1)).toContain(`## Question\n${ASSIST_ME_INSTRUCTION}`);
  });

  it("assist-me in a solo session sends the solo instruction and the solo note", async () => {
    const solo = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      sessionKind: "solo",
    });
    expect(solo.messages.at(-1)).toContain(`## Question\n${SOLO_ASSIST_INSTRUCTION}`);
    expect(solo.messages.at(-1)).not.toContain(ASSIST_ME_INSTRUCTION);
    expect(solo.systemPrompt).toContain(SOLO_SESSION_NOTE);
    expect(solo.systemPrompt.indexOf(SOLO_SESSION_NOTE)).toBeLessThan(
      solo.systemPrompt.indexOf("## Profile instructions"),
    );
  });

  it("reads the session kind once, so a session ending mid-ask cannot mix solo and call prompts", async () => {
    const solo = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      sessionKindReads: ["solo", "call"],
    });
    expect(solo.messages.at(-1)).toContain(`## Question\n${SOLO_ASSIST_INSTRUCTION}`);
    expect(solo.systemPrompt).toContain(SOLO_SESSION_NOTE);
    const ended = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      soloUntilProviderResolved: true,
    });
    expect(ended.messages.at(-1)).toContain(`## Question\n${SOLO_ASSIST_INSTRUCTION}`);
    expect(ended.systemPrompt).toContain(SOLO_SESSION_NOTE);
  });

  it("assist-me in a call session is unchanged", async () => {
    for (const sessionKind of [undefined, "call" as const]) {
      const call = await runAskAndCaptureProviderRequest({
        action: "assist-me",
        question: null,
        sessionKind,
      });
      expect(call.messages.at(-1)).toContain(ASSIST_ME_INSTRUCTION);
      expect(call.messages.at(-1)).not.toContain(SOLO_ASSIST_INSTRUCTION);
      expect(call.systemPrompt).not.toContain("## Session");
    }
  });

  it("a typed ask in a solo session keeps the typed question and gets the solo note", async () => {
    const typed = await runAskAndCaptureProviderRequest({
      action: "ask",
      question: "what next?",
      sessionKind: "solo",
    });
    expect(typed.messages.at(-1)).toContain("what next?");
    expect(typed.systemPrompt).toContain("## Session");
  });

  /**
   * The split that matters: what the provider receives and what the durable
   * log records are two different things for a no-text ask. The instruction
   * is a prompt-engineering device main invents to get an honest answer out
   * of a model with nothing real in front of it — it is never something the
   * person typed, so it must never be what the log says they asked. Both
   * halves are asserted in one test because either one passing alone would
   * hide a regression in the other (e.g. a "fix" that also strips the
   * instruction from the provider request, or one that records it anyway).
   */
  it("records question: null on the durable event while the provider still receives the instruction", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    let capturedRequest: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        capturedRequest = request;
        return (async function* () {
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "Nobody has asked you anything yet in this call.",
            finishReason: "stop" as const,
          };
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
        { profileSlug: profile.slug, question: null },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    const content = capturedRequest?.messages[0]?.content;
    if (!Array.isArray(content)) throw new Error("unreachable");
    const textPart = content.find((part) => part.type === "text");
    if (!textPart || textPart.type !== "text") throw new Error("unreachable");
    expect(textPart.text).toContain(ASSIST_ME_INSTRUCTION);

    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "ask",
        question: null,
        answer: "Nobody has asked you anything yet in this call.",
      }),
    );
  });

  it.each([
    ["the requested model answered", "gemini-3.8-flash", undefined],
    ["a fallback answered", "gemini-3.5-flash-lite", "gemini-3.8-flash"],
  ])("records which model answered when %s", async (_case, answeredBy, requested) => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield {
            type: "done" as const,
            model: answeredBy,
            text: "ok",
            finishReason: "stop" as const,
          };
        })(),
    };
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-3.8-flash",
        reasoningMode: "gemini",
      }),
    );

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "hi" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    const [saved] = await eventLog.readAll();
    expect(saved).toMatchObject({ kind: "ask", modelId: answeredBy });
    expect(saved && "requestedModelId" in saved ? saved.requestedModelId : undefined).toBe(
      requested,
    );
  });

  it("passes a typed question through untouched", async () => {
    const request = await runAskAndCaptureProviderRequest({ question: "what did we quote?" });
    expect(request.messages.at(-1)).toContain("what did we quote?");
    expect(request.messages.at(-1)).not.toContain(ASSIST_ME_INSTRUCTION);
  });

  /**
   * The roadmap's privacy boundary: "A General Ask sends no transcript, notes,
   * checklist, or history." Asserting absence against an empty profile proves
   * nothing, so this seeds every kind of material first and runs the same
   * question through both modes — the context run is what makes the general
   * run's absences mean something.
   */
  it("general mode sends no notes, history, checklist or transcript, where context mode sends all four", async () => {
    const seed = async (slug: string): Promise<void> => {
      await writeNote(profilesRoot, slug, "cv.md", "Nine years on payment systems.\n", null);
      // `createProfile` already writes an empty history.md, so this is a
      // revisioned replace of an existing document, not a create.
      const history = await readHistory(profilesRoot, slug);
      await writeHistory(
        profilesRoot,
        slug,
        "Previously discussed the migration plan.\n",
        history.revision,
      );
      const checklist = await readChecklist(profilesRoot, slug);
      await writeChecklist(
        profilesRoot,
        slug,
        [{ id: "mention-metrics", text: "Mention the latency metrics" }],
        checklist.revision,
      );
    };
    const transcript: SessionEvent[] = [
      { t: 1_000, kind: "speech", speaker: "them", text: "Tell me about your background." },
    ];
    // Notes, history and the checklist ride the stable prefix; the transcript
    // rides the volatile suffix. A leak in either direction is a leak, so the
    // assertions below search the whole request rather than one half of it.
    const secrets = [
      "Nine years on payment systems",
      "Previously discussed the migration plan",
      "Mention the latency metrics",
      "Tell me about your background",
    ];
    const whole = (request: { messages: string[]; systemPrompt: string }): string =>
      [request.systemPrompt, ...request.messages].join("\n");

    const general = await runAskAndCaptureProviderRequest({
      question: "What is 2 + 2?",
      mode: "general",
      seedProfile: seed,
      events: transcript,
    });

    expect(general.messages.at(-1)).toContain("What is 2 + 2?");
    expect(general.messages.at(-1)).toContain("(not included for this request)");
    expect(general.systemPrompt).toContain(GENERAL_ASK_NOTE);
    for (const secret of secrets) expect(whole(general)).not.toContain(secret);
    // The prompt is only half the boundary. The resolver builds the provider
    // that decides whether a notes tool exists, so it must be told too.
    expect(general.notesTool).toBe(false);

    const withContext = await runAskAndCaptureProviderRequest({
      question: "What is 2 + 2?",
      mode: "context",
      seedProfile: seed,
      events: transcript,
    });

    for (const secret of secrets) expect(whole(withContext)).toContain(secret);
    expect(withContext.notesTool).toBe(true);
  });

  /**
   * The source badges are a report, not a guess, so the boundary the request
   * was actually held to has to be written down beside the answer — including
   * for a caller that never spelled `mode` out and took the default.
   */
  it("records the source mode it enforced on the durable ask event, default included", async () => {
    const record = async (mode?: "context" | "general"): Promise<unknown> => {
      const profile = await createProfile(profilesRoot, { name: `Interview ${mode ?? "default"}` });
      const eventLog = fakeEventLog();
      const port: ProviderPort = {
        sendToProvider: () =>
          (async function* () {
            yield {
              type: "done" as const,
              model: "gemini-2.5-flash",
              text: "ok",
              finishReason: "stop" as const,
            };
          })(),
      };
      await drain(
        runAsk(
          { profileSlug: profile.slug, question: "q", ...(mode ? { mode } : {}) },
          {
            profilesRoot,
            eventLog,
            resolveProvider: fakeAskProviderResolver(
              vi.fn(
                async (): Promise<ReasoningSessionResult> => ({
                  ok: true,
                  port,
                  modelId: "gemini-2.5-flash",
                  reasoningMode: "gemini",
                }),
              ),
            ),
            readScreenshotAsDataUrl: vi.fn(),
            getLocale: () => "en",
            getSessionDir: () => profilesRoot,
          },
          ASK_ID,
          unaborted(),
        ),
      );
      return vi.mocked(eventLog.append).mock.calls.at(0)?.[0];
    };

    expect(await record("general")).toMatchObject({
      kind: "ask",
      mode: "general",
      action: "ask",
      askId: ASK_ID,
      sources: { profile: false, transcript: "none", image: false },
    });
    expect(await record("context")).toMatchObject({
      kind: "ask",
      mode: "context",
      action: "ask",
      askId: ASK_ID,
      sources: { profile: true, transcript: "bounded", image: false },
    });
    expect(await record()).toMatchObject({
      kind: "ask",
      mode: "context",
      action: "ask",
      askId: ASK_ID,
      sources: { profile: true, transcript: "bounded", image: false },
    });
  });

  /**
   * `analyze-screen` sends the profile's instructions but never its notes,
   * checklist or history (`resolveSourcePolicy`'s `profileMaterial: false`
   * for this action). The `sources.profile` badge flag must reflect that
   * material boundary, not the instructions layer, or the Profile badge
   * over-claims what actually travelled with the question.
   */
  it("records sources.profile as false for analyze-screen, since only instructions (not material) were sent", async () => {
    const profile = await createProfile(profilesRoot, { name: "Analyze screen profile" });
    const eventLog = fakeEventLog();
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
        })(),
    };
    await drain(
      runAsk(
        {
          profileSlug: profile.slug,
          action: "analyze-screen",
          question: null,
          imageRef: "screenshots/x.png",
        },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(
            vi.fn(
              async (): Promise<ReasoningSessionResult> => ({
                ok: true,
                port,
                modelId: "gemini-2.5-flash",
                reasoningMode: "gemini",
              }),
            ),
          ),
          readScreenshotAsDataUrl: vi.fn(async () => "data:image/png;base64,AA=="),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(vi.mocked(eventLog.append).mock.calls.at(0)?.[0]).toMatchObject({
      kind: "ask",
      action: "analyze-screen",
      sources: { profile: false, transcript: "none", image: true },
    });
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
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

  it("step 4: an error mid-stream is surfaced but never persisted as a completed answer — the text shown is kept as interrupted (ADR-0032)", async () => {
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events.map((e) => e.type)).toEqual(["text-delta", "error"]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    const row = eventLog.append.mock.calls[0]![0];
    expect(row).toMatchObject({
      kind: "ask",
      askId: ASK_ID,
      answer: "partial",
      outcome: { kind: "interrupted", phase: "answer", cause: "error" },
    });
    expect(row).not.toHaveProperty("evidenceRef");
    expect(row).not.toHaveProperty("sources");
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
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(capturedRequest?.model).toBe("gemini-2.5-flash");
    expect(capturedRequest?.systemPrompt?.startsWith(coreInstructions("en"))).toBe(true);
    expect(capturedRequest?.systemPrompt).toContain("## Profile instructions\n");
    expect(capturedRequest?.systemPrompt).toContain(profile.instructions);
    expect(capturedRequest?.systemPrompt).toContain("## Notes");
    expect(capturedRequest?.systemPrompt).toContain("Years of experience: 8");
    expect(capturedRequest?.systemPrompt).toContain("## Checklist");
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
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl,
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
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
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "ask", imageRef: "screenshots/foo.png", mode: "context" }),
    );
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
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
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

  it("assist-me: profile material and bounded transcript, no image, notes tool on", async () => {
    const { messages, systemPrompt, notesTool } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: "keep it short",
      events: [
        { kind: "speech", t: 1, speaker: "them", text: "what is your rate?" },
        { kind: "speech", t: 2, speaker: "me", text: "let me check" },
      ],
    });
    expect(notesTool).toBe(true);
    expect(systemPrompt).toContain("## Profile instructions");
    expect(messages[0]).toContain("them: what is your rate?");
    expect(messages[0]).toContain(`${ASSIST_ME_INSTRUCTION}\n\nThe person adds: keep it short`);
    expect(messages[0]).not.toContain("## Screenshot");
  });

  it("analyze-screen: profile instructions but no notes, no transcript, notes tool off, image attached", async () => {
    const { messages, systemPrompt, notesTool } = await runAskAndCaptureProviderRequest({
      action: "analyze-screen",
      question: null,
      imageRef: "screenshots/x.png",
      seedProfile: async (slug) => {
        await writeNote(profilesRoot, slug, "facts.md", "secret", null);
      },
      events: [{ kind: "speech", t: 1, speaker: "them", text: "spoken" }],
    });
    expect(notesTool).toBe(false);
    expect(systemPrompt).toContain("## Profile instructions");
    expect(systemPrompt).not.toContain("secret");
    expect(messages[0]).toContain("(not included for this request)");
    expect(messages[0]).not.toContain("spoken");
    expect(messages[0]).toContain(`## Question\n${ANALYZE_SCREEN_INSTRUCTION}`);
  });

  it("general ask appends the general note and no profile section", async () => {
    const { systemPrompt } = await runAskAndCaptureProviderRequest({
      question: "what is TCP?",
      mode: "general",
    });
    expect(systemPrompt).toContain(GENERAL_ASK_NOTE);
    expect(systemPrompt).not.toContain("## Profile instructions");
  });

  it("the explanation language follows the app locale", async () => {
    const { systemPrompt } = await runAskAndCaptureProviderRequest({
      question: "q",
      mode: "general",
      locale: "es",
    });
    expect(systemPrompt).toContain("Write explanations in Spanish");
  });

  it("bounds the transcript to the last turns instead of the whole session", async () => {
    const events = Array.from({ length: 60 }, (_, i) => ({
      kind: "speech" as const,
      t: 1_000 + i * 1_000,
      speaker: (i % 2 ? "me" : "them") as "me" | "them",
      text: `turn ${i}`,
    }));
    const { messages } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      events,
    });
    expect(messages[0]).toContain("turn 59");
    expect(messages[0]).not.toContain("turn 0\n");
    expect(messages[0]).toContain("(earlier conversation omitted:");
  });

  it("labels the bounded transcript with resolved speakers from speakers.json (ADR-0096)", async () => {
    await writeFile(
      join(profilesRoot, "speakers.json"),
      JSON.stringify({
        version: 1,
        refined: {},
        overrides: {},
        merges: {},
        labels: { "them:1": { name: "Ana" } },
        refinement: { status: "not-started", coversParts: [], attempts: 0 },
      }),
    );
    const { messages } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      events: [
        { t: 1_000, kind: "speech", speaker: "them", text: "hello", voiceId: "them:1" },
        { t: 2_000, kind: "speech", speaker: "them", text: "hi", voiceId: "them:2" },
      ],
    });
    expect(messages[0]).toContain("them (Ana): hello");
    expect(messages[0]).toContain("them (Speaker 2): hi");
  });

  it("with a recap in the log, sends the recap plus only the speech after its coverage", async () => {
    const { messages } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      events: [
        { kind: "speech", t: 1_000, speaker: "them", text: "before the recap" },
        {
          kind: "recap",
          t: 2_000,
          recapId: "r1",
          coverageStartMs: 0,
          coverageEndMs: 2_000,
          text: "## Summary\nWhat was covered.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
        { kind: "speech", t: 3_000, speaker: "me", text: "after" },
      ],
    });
    expect(messages[0]).toContain("## Earlier conversation (recap up to");
    expect(messages[0]).toContain("me: after");
    expect(messages[0]).not.toContain("before the recap");
  });

  it("ignores a recap whose coverage ends after this request's own cutoff", async () => {
    const { messages } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      // Frozen well before the recap's own coverage ends.
      captureCutoff: { atEpochMs: 1_500, lastFrameIndexByChannel: { mic: 1, system: -1 } },
      events: [
        { kind: "speech", t: 1_000, speaker: "them", text: "before the cutoff" },
        {
          kind: "recap",
          t: 2_000,
          recapId: "r1",
          coverageStartMs: 0,
          coverageEndMs: 2_000,
          text: "## Summary\nToo new for this cutoff.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
      ],
    });
    expect(messages[0]).not.toContain("## Earlier conversation (recap up to");
    expect(messages[0]).not.toContain("Too new for this cutoff");
    expect(messages[0]).toContain("before the cutoff");
  });

  it("uses an older qualifying recap while ignoring a newer one that ends after the cutoff", async () => {
    const { messages } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      // Frozen right after the older recap's coverage, well before the newer one's.
      captureCutoff: { atEpochMs: 2_100, lastFrameIndexByChannel: { mic: 1, system: -1 } },
      events: [
        {
          kind: "recap",
          t: 2_000,
          recapId: "older",
          coverageStartMs: 0,
          coverageEndMs: 2_000,
          text: "## Summary\nThe older, qualifying recap.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
        { kind: "speech", t: 2_050, speaker: "me", text: "between the two recaps" },
        {
          kind: "recap",
          t: 4_000,
          recapId: "newer",
          coverageStartMs: 2_000,
          coverageEndMs: 4_000,
          text: "## Summary\nThe newer, too-late recap.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
      ],
    });
    expect(messages[0]).toContain("The older, qualifying recap.");
    expect(messages[0]).not.toContain("The newer, too-late recap.");
    expect(messages[0]).toContain("between the two recaps");
  });

  it("with no cutoff at all, uses the latest recap exactly as before", async () => {
    const { messages } = await runAskAndCaptureProviderRequest({
      action: "assist-me",
      question: null,
      events: [
        {
          kind: "recap",
          t: 2_000,
          recapId: "older",
          coverageStartMs: 0,
          coverageEndMs: 2_000,
          text: "## Summary\nThe older recap.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
        {
          kind: "recap",
          t: 4_000,
          recapId: "newer",
          coverageStartMs: 2_000,
          coverageEndMs: 4_000,
          text: "## Summary\nThe latest recap, with no cutoff to exclude it.",
          modelId: "gemini-2.5-flash",
          chunks: 1,
        },
      ],
    });
    expect(messages[0]).toContain("The latest recap, with no cutoff to exclude it.");
    expect(messages[0]).not.toContain("The older recap.");
  });
});

describe("runAsk explain", () => {
  async function seededParent(
    sessionDir: string,
    eventLog: ReturnType<typeof fakeEventLog>,
    withImage: boolean,
  ) {
    await writeEvidence(sessionDir, {
      version: 1,
      askId: "parent",
      action: "analyze-screen",
      modelId: "m",
      systemPrompt: "SYS",
      volatileSuffix: "VOL",
      imageRef: withImage ? "screenshots/x.png" : null,
      toolResults: [
        { toolName: "searchProfileNotes", input: { query: "q" }, output: { matches: [] } },
      ],
      locale: "en",
    });
    await eventLog.append({
      kind: "ask",
      t: 1,
      askId: "parent",
      action: "analyze-screen",
      question: null,
      answer: "ORIGINAL",
      evidenceRef: "evidence/parent.json",
    });
  }

  it("replays the original prompt, the answer, and the explain instruction; appends an explanation event; leaves the parent untouched", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, true);
    let seen: ProviderRequest | null = null;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        seen = request;
        return fakePort([{ type: "done", text: "BECAUSE", finishReason: "stop" }]).sendToProvider(
          request,
          new AbortController().signal,
        );
      },
    };
    const readScreenshotAsDataUrl = vi.fn(async () => "data:image/png;base64,QUJD");
    const resolveProvider = vi.fn(async () => ({
      ok: true as const,
      port,
      modelId: "m2",
      reasoningMode: "gemini" as const,
      effortFor: byokGeminiEffort,
    }));

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl,
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-1",
        unaborted(),
      ),
    );

    expect(events.map((e) => e.type)).toEqual(["done"]);
    expect(resolveProvider).toHaveBeenCalledWith(expect.objectContaining({ notesTool: false }));
    expect(seen!.systemPrompt).toBe("SYS");
    expect(seen!.messages).toHaveLength(3);
    expect(seen!.messages[0]).toMatchObject({ role: "user" });
    expect(JSON.stringify(seen!.messages[0]!.content)).toContain("VOL");
    expect(JSON.stringify(seen!.messages[0]!.content)).toContain("QUJD");
    expect(seen!.messages[1]).toEqual({ role: "assistant", content: "ORIGINAL" });
    expect(seen!.messages[2]!.content).toContain(EXPLAIN_INSTRUCTION);
    expect(seen!.messages[2]!.content).toContain('searchProfileNotes({"query":"q"})');
    // Depth over speed: an explanation is asked for after the answer.
    expect(seen!.reasoningEffort).toBe("high");
    const appended = eventLog.append.mock.calls.at(-1)![0];
    expect(appended).toMatchObject({
      kind: "explanation",
      explanationId: "exp-1",
      parentAskId: "parent",
      text: "BECAUSE",
      modelId: "m2",
    });
    expect(eventLog.append.mock.calls[0]![0]).toMatchObject({ answer: "ORIGINAL" });
  });

  it("resolves with the snapshot's model even when the profile now names a different one", async () => {
    const profile = await createProfile(profilesRoot, { name: "P", model: "current-model" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await writeEvidence(sessionDir, {
      version: 1,
      askId: "parent",
      action: "analyze-screen",
      modelId: "original-model",
      systemPrompt: "SYS",
      volatileSuffix: "VOL",
      imageRef: null,
      toolResults: [],
      locale: "en",
    });
    await eventLog.append({
      kind: "ask",
      t: 1,
      askId: "parent",
      action: "analyze-screen",
      question: null,
      answer: "ORIGINAL",
      evidenceRef: "evidence/parent.json",
    });
    const resolveProvider = vi.fn(async () => ({
      ok: true as const,
      port: fakePort([{ type: "done", text: "BECAUSE", finishReason: "stop" }]),
      modelId: "original-model",
      reasoningMode: "gemini" as const,
    }));

    await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-model",
        unaborted(),
      ),
    );

    expect(resolveProvider).toHaveBeenCalledWith(
      expect.objectContaining({ model: "original-model" }),
    );
  });

  it("falls back to the profile's current model when the snapshot has none", async () => {
    const profile = await createProfile(profilesRoot, { name: "P", model: "current-model" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await writeEvidence(sessionDir, {
      version: 1,
      askId: "parent",
      action: "analyze-screen",
      // Simulates an older snapshot written before `modelId` existed.
      modelId: "",
      systemPrompt: "SYS",
      volatileSuffix: "VOL",
      imageRef: null,
      toolResults: [],
      locale: "en",
    });
    await eventLog.append({
      kind: "ask",
      t: 1,
      askId: "parent",
      action: "analyze-screen",
      question: null,
      answer: "ORIGINAL",
      evidenceRef: "evidence/parent.json",
    });
    const resolveProvider = vi.fn(async () => ({
      ok: true as const,
      port: fakePort([{ type: "done", text: "BECAUSE", finishReason: "stop" }]),
      modelId: "current-model",
      reasoningMode: "gemini" as const,
    }));

    await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-fallback",
        unaborted(),
      ),
    );

    expect(resolveProvider).toHaveBeenCalledWith(
      expect.objectContaining({ model: "current-model" }),
    );
  });

  it("logs both the model actually used and the snapshot's own model on explain.started, so a substitution is visible", async () => {
    const profile = await createProfile(profilesRoot, { name: "P", model: "current-model" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await writeEvidence(sessionDir, {
      version: 1,
      askId: "parent",
      action: "analyze-screen",
      modelId: "original-model",
      systemPrompt: "SYS",
      volatileSuffix: "VOL",
      imageRef: null,
      toolResults: [],
      locale: "en",
    });
    await eventLog.append({
      kind: "ask",
      t: 1,
      askId: "parent",
      action: "analyze-screen",
      question: null,
      answer: "ORIGINAL",
      evidenceRef: "evidence/parent.json",
    });
    const records: LogRecord[] = [];
    clearSinks();
    setLogLevel("debug");
    registerSink({ name: "explain-model-log-collector", write: (r) => records.push(r) });

    try {
      await drain(
        runAsk(
          { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
          {
            profilesRoot,
            eventLog,
            resolveProvider: fakeAskProviderResolver(
              async () =>
                ({
                  ok: true,
                  port: fakePort([
                    {
                      type: "done",

                      text: "BECAUSE",
                      finishReason: "stop",
                    },
                  ]),
                  modelId: "original-model",
                  reasoningMode: "gemini",
                }) as const,
            ),
            readScreenshotAsDataUrl: vi.fn(),
            getLocale: () => "en",
            getSessionDir: () => sessionDir,
          },
          "exp-log",
          unaborted(),
        ),
      );
    } finally {
      clearSinks();
    }

    const started = records.find((r) => r.event === "explain.started");
    expect(started?.fields).toMatchObject({
      model: "original-model",
      snapshotModel: "original-model",
    });
  });

  it("refuses a second explain for a parent that already has one, and appends nothing", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);
    await eventLog.append({
      kind: "explanation",
      t: 2,
      explanationId: "exp-first",
      parentAskId: "parent",
      text: "already explained",
      modelId: "m",
    });
    const resolveProvider = vi.fn();

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-second",
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "error", message: "This answer already has an explanation." }]);
    expect(resolveProvider).not.toHaveBeenCalled();
    // Only the seeded parent `ask` and the pre-existing `explanation` — nothing new.
    expect(eventLog.append).toHaveBeenCalledTimes(2);
  });

  it("aborting the incoming signal mid-stream yields cancelled and appends nothing — a cancel must never read as a row failure", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);

    const controller = new AbortController();
    const releaseBox: { current: (() => void) | null } = { current: null };
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          await new Promise<void>((resolve) => {
            releaseBox.current = resolve;
          });
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "should not arrive",
            finishReason: "stop" as const,
          };
        })(),
    };

    const events: unknown[] = [];
    const iterator = runAsk(
      { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
      {
        profilesRoot,
        eventLog,
        resolveProvider: fakeAskProviderResolver(
          async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" }) as const,
        ),
        readScreenshotAsDataUrl: vi.fn(),
        getLocale: () => "en",
        getSessionDir: () => sessionDir,
        deadlines: TEST_DEADLINES,
      },
      "exp-abort",
      controller.signal,
    );

    for await (const event of (async function* () {
      let count = 0;
      for await (const event of iterator) {
        yield event;
        count += 1;
        if (count === 1) {
          controller.abort();
          releaseBox.current?.();
        }
      }
    })()) {
      events.push(event);
    }

    expect(events).toEqual([{ type: "text-delta", text: "partial" }, { type: "cancelled" }]);
    // Only the seeded parent `ask` event — the cancelled explain appends nothing.
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });

  it("errors, and appends nothing, when the parent or its evidence is missing", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    const deps = {
      profilesRoot,
      eventLog,
      resolveProvider: fakeAskProviderResolver(vi.fn()),
      readScreenshotAsDataUrl: vi.fn(),
      getLocale: () => "en",
      getSessionDir: () => sessionDir,
    };
    const noParent = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "ghost" },
        deps,
        "e",
        unaborted(),
      ),
    );
    expect(noParent).toEqual([
      { type: "error", message: "The original answer's evidence is no longer available." },
    ]);
    await eventLog.append({ kind: "ask", t: 1, askId: "p2", question: "q", answer: "a" }); // legacy, no evidenceRef
    const noEvidence = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "p2" },
        deps,
        "e2",
        unaborted(),
      ),
    );
    expect(noEvidence).toEqual([
      { type: "error", message: "The original answer's evidence is no longer available." },
    ]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });

  it("never waits on the cutoff and passes a typed refinement through", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);
    const prepare = vi.fn();
    let seen: ProviderRequest | null = null;
    const port: ProviderPort = {
      sendToProvider: (request, signal) => {
        seen = request;
        return fakePort([{ type: "done", text: "x", finishReason: "stop" }]).sendToProvider(
          request,
          signal,
        );
      },
    };
    await drain(
      runAsk(
        {
          profileSlug: profile.slug,
          action: "explain",
          question: "in Spanish",
          parentAskId: "parent",
          captureCutoff: { atEpochMs: 5, lastFrameIndexByChannel: { mic: 1, system: 1 } },
        },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(
            async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" }) as const,
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
          prepareContext: { prepare, awaitDecision: vi.fn() },
        },
        "e3",
        unaborted(),
      ),
    );
    expect(prepare).not.toHaveBeenCalled();
    expect(seen!.messages[2]!.content).toContain("The person adds: in Spanish");
  });

  it("errors, and calls no provider, when the original screenshot is no longer available", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, true);
    const resolveProvider = vi.fn();
    const readScreenshotAsDataUrl = vi.fn(async () => null);

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl,
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-missing-image",
        unaborted(),
      ),
    );

    expect(events).toEqual([
      {
        type: "error",
        message:
          "The original screenshot is no longer available, so this explanation cannot see what the original answer saw.",
      },
    ]);
    expect(resolveProvider).not.toHaveBeenCalled();
    expect(eventLog.append).toHaveBeenCalledTimes(1); // only the seeded parent `ask` event
  });

  it("a provider that never yields ends the explanation within the first-chunk deadline rather than hanging", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          await new Promise(() => {});
          // eslint-disable-next-line no-unreachable
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "unreachable",
            finishReason: "stop" as const,
          };
        })(),
    };

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(
            async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" }) as const,
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
          deadlines: TEST_DEADLINES,
        },
        "exp-timeout",
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "error", message: ASK_TIMEOUT_MESSAGE }]);
    expect(eventLog.append).toHaveBeenCalledTimes(1); // only the seeded parent `ask` event
  });

  it("a stream that ends with no terminal event still terminates", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          // Ends here — no `done`, no `error`.
        })(),
    };

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(
            async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" }) as const,
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
          deadlines: TEST_DEADLINES,
        },
        "exp-no-terminal",
        unaborted(),
      ),
    );

    expect(events).toEqual([
      { type: "text-delta", text: "partial" },
      { type: "error", message: ASK_NO_TERMINAL_MESSAGE },
    ]);
    expect(eventLog.append).toHaveBeenCalledTimes(1); // only the seeded parent `ask` event
  });

  it("leaves the parent ask event byte-identical after an explanation runs", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await seededParent(sessionDir, eventLog, false);
    const parentBefore = JSON.stringify(eventLog.append.mock.calls[0]![0]);
    const port: ProviderPort = {
      sendToProvider: () =>
        fakePort([{ type: "done", text: "BECAUSE", finishReason: "stop" }]).sendToProvider(
          {} as ProviderRequest,
          new AbortController().signal,
        ),
    };

    await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(
            async () => ({ ok: true, port, modelId: "m", reasoningMode: "gemini" }) as const,
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-identical",
        unaborted(),
      ),
    );

    expect(JSON.stringify(eventLog.append.mock.calls[0]![0])).toBe(parentBefore);
  });
});

describe("runAsk with a capture cutoff (spec §7: a fixed barrier, a bounded wait, then the person decides)", () => {
  const cutoff: CaptureCutoff = {
    atEpochMs: 10_000,
    lastFrameIndexByChannel: { mic: 40, system: 40 },
  };

  /** A provider that answers immediately and keeps the request it was handed. */
  function recordingProvider(
    effort: (kind: RequestKind) => "low" | "medium" | "high" | undefined = byokGeminiEffort,
  ): {
    resolveProvider: AskProviderResolver;
    transcript: () => string;
    request: () => ProviderRequest | undefined;
  } {
    let captured: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        captured = request;
        return (async function* () {
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
        })();
      },
    };
    return {
      request: () => captured,
      resolveProvider: fakeAskProviderResolver(async () => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
        effortFor: effort,
      })),
      transcript: () => {
        const content = captured?.messages[0]?.content;
        if (!Array.isArray(content)) throw new Error("unreachable");
        const textPart = content[0];
        if (textPart?.type !== "text") throw new Error("unreachable");
        return textPart.text;
      },
    };
  }

  it("asks a live answer to think at low effort, so its first word lands within seconds", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const provider = recordingProvider();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "How do you fetch in React?" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: provider.resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        "ask-low",
        unaborted(),
      ),
    );

    expect(provider.request()?.reasoningEffort).toBe("low");
  });

  it("sends no reasoningEffort when the resolver has no effort for the model (a local model)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const provider = recordingProvider(() => undefined);

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "How do you fetch in React?" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: provider.resolveProvider,
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        "ask-local",
        unaborted(),
      ),
    );

    expect(provider.request()?.reasoningEffort).toBeUndefined();
  });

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
          resolveProvider: fakeAskProviderResolver(provider.resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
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
          resolveProvider: fakeAskProviderResolver(provider.resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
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
          resolveProvider: fakeAskProviderResolver(provider.resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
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
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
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
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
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
          resolveProvider: fakeAskProviderResolver(provider.resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
          prepareContext: { prepare, awaitDecision: async () => "proceed" },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(prepare).not.toHaveBeenCalled();
  });

  // The defect this guards: a no-text ask is entirely about speech that may
  // still be in the queue, so skipping the barrier there answers a question
  // the app has not finished hearing. This already passes with no new code —
  // the barrier runs on `cutoff && prepareContext`, a condition a `null`
  // question satisfies exactly as a typed one does — and it exists to fail
  // the day somebody special-cases this path.
  it("waits on the same barrier for a no-text ask as for a typed one", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const prepare = vi.fn().mockResolvedValue({ pending: 0, reason: null });
    const provider = recordingProvider();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: null, captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: fakeAskProviderResolver(provider.resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
          prepareContext: { prepare, awaitDecision: async () => "proceed" },
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(prepare).toHaveBeenCalledWith(cutoff, expect.anything());
  });

  it("surfaces the pending-speech decision for a no-text ask too", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const provider = recordingProvider();

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: null, captureCutoff: cutoff },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: fakeAskProviderResolver(provider.resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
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
});

describe("runAsk — the signal reaches the provider, and exactly one terminal event always leaves", () => {
  async function runWithPort(
    port: ProviderPort,
    options: { signal?: AbortSignal } = {},
  ): Promise<{ events: unknown[]; eventLog: ReturnType<typeof fakeEventLog> }> {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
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
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
          deadlines: TEST_DEADLINES,
        },
        ASK_ID,
        options.signal ?? unaborted(),
      ),
    );

    return { events, eventLog };
  }

  it("passes a defined signal through to the provider — the Phase 8 regression this task fixes", async () => {
    let capturedSignal: AbortSignal | undefined;
    const port: ProviderPort = {
      sendToProvider: (_request, signal) => {
        capturedSignal = signal;
        return (async function* () {
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
        })();
      },
    };

    await runWithPort(port);

    expect(capturedSignal).toBeDefined();
  });

  it("a port that never yields produces exactly one error carrying ASK_TIMEOUT_MESSAGE, and appends nothing", async () => {
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          // Never yields, never ends.
          await new Promise(() => {});
          // eslint-disable-next-line no-unreachable
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "unreachable",
            finishReason: "stop" as const,
          };
        })(),
    };

    const { events, eventLog } = await runWithPort(port);

    expect(events).toEqual([{ type: "error", message: ASK_TIMEOUT_MESSAGE }]);
    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("a port that ends without a terminal event produces exactly one error carrying ASK_NO_TERMINAL_MESSAGE, and keeps the shown text as interrupted", async () => {
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          // Ends here — no `done`, no `error`.
        })(),
    };

    const { events, eventLog } = await runWithPort(port);

    expect(events).toEqual([
      { type: "text-delta", text: "partial" },
      { type: "error", message: ASK_NO_TERMINAL_MESSAGE },
    ]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: "partial",
        outcome: { kind: "interrupted", phase: "answer", cause: "error" },
      }),
    );
  });

  it("aborting the incoming signal mid-stream yields cancelled and keeps the shown text as an interrupted row", async () => {
    const controller = new AbortController();
    const releaseBox: { current: (() => void) | null } = { current: null };
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          await new Promise<void>((resolve) => {
            releaseBox.current = resolve;
          });
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "should not arrive",
            finishReason: "stop" as const,
          };
        })(),
    };

    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );

    const events: unknown[] = [];
    const iterator = runAsk(
      { profileSlug: profile.slug, question: "?" },
      {
        profilesRoot,
        eventLog,
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: vi.fn(),
        getLocale: () => "en",
        getSessionDir: () => profilesRoot,
        deadlines: TEST_DEADLINES,
      },
      ASK_ID,
      controller.signal,
    );

    for await (const event of (async function* () {
      let count = 0;
      for await (const event of iterator) {
        yield event;
        count += 1;
        if (count === 1) {
          controller.abort();
          releaseBox.current?.();
        }
      }
    })()) {
      events.push(event);
    }

    expect(events).toEqual([{ type: "text-delta", text: "partial" }, { type: "cancelled" }]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: "partial",
        outcome: { kind: "interrupted", phase: "answer", cause: "session-closed" },
      }),
    );
  });

  it("the happy path still yields exactly one done", async () => {
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "ok",
            finishReason: "stop" as const,
          };
        })(),
    };

    const { events, eventLog } = await runWithPort(port);

    expect(events).toEqual([
      { type: "done", model: "gemini-2.5-flash", text: "ok", finishReason: "stop" },
    ]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
  });
});

describe("runAsk — the Ask lifecycle log (spec §4.1, ADR-0013)", () => {
  let collectorCount = 0;
  function collector(): LogRecord[] {
    const records: LogRecord[] = [];
    collectorCount += 1;
    registerSink({
      name: `ask-session-collector-${collectorCount}`,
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
   * The standing guarantee this whole subsystem exists to give: a complete
   * happy-path ask logs `ask.started` -> `ask.first_chunk` -> `ask.finished`,
   * every one carrying the same `askId` and the token fields present, and
   * none of the collected records — serialized together — contains either
   * the question or the answer text. Both strings are distinctive on
   * purpose, so this cannot pass by the log merely containing ordinary
   * words that happen to overlap.
   */
  it("logs ask.started -> ask.first_chunk -> ask.finished with a shared askId, token fields present, and never the question or answer text", async () => {
    const records = collector();
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const question = "Zorbnaxx-secret-question-77219";
    const answer = "Quibberflax-secret-answer-40851";
    const port = fakePort([
      { type: "text-delta", text: "partial " },
      {
        type: "done",

        text: answer,
        finishReason: "stop",
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          cachedTokens: 2,
          cacheWriteTokens: 3,
          reasoningTokens: 4,
          turns: 2,
        },
      },
    ]);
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
        { profileSlug: profile.slug, question },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    // Order-sensitive, not `arrayContaining`: the claim is that these three
    // happen in this sequence — started, then the first token, then
    // finished — not merely that all three appear somewhere.
    const events = records.map((r) => r.event);
    expect(events).toEqual(["provider.resolved", "ask.started", "ask.first_chunk", "ask.finished"]);
    const started = records.find((r) => r.event === "ask.started");
    const firstChunk = records.find((r) => r.event === "ask.first_chunk");
    const finished = records.find((r) => r.event === "ask.finished");
    expect(started?.fields?.askId).toBe(ASK_ID);
    expect(firstChunk?.fields?.askId).toBe(ASK_ID);
    expect(finished?.fields?.askId).toBe(ASK_ID);
    expect(finished?.fields).toMatchObject({
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      cachedTokens: 2,
      cacheWriteTokens: 3,
      reasoningTokens: 4,
      turns: 2,
      finishReason: "stop",
    });

    const whole = JSON.stringify(records);
    expect(whole).not.toContain(question);
    expect(whole).not.toContain(answer);
  });

  it("logs null (not zero) token fields when the provider reports no usage", async () => {
    const records = collector();
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const port = fakePort([{ type: "done", text: "ok", finishReason: "stop" }]);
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
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    const finished = records.find((r) => r.event === "ask.finished");
    expect(finished?.fields).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      cachedTokens: null,
      cacheWriteTokens: null,
      reasoningTokens: null,
      turns: null,
    });
  });

  it("a refused ask logs ask.refused and never ask.finished", async () => {
    const records = collector();
    const profile = await createProfile(profilesRoot, { name: "Confidential", confidential: true });
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: false,
        reason: "This profile is marked confidential...",
        reasoningMode: "local-llama",
      }),
    );

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "What did we agree?" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(records.map((r) => r.event)).toEqual(["ask.refused"]);
    expect(records[0]?.fields?.askId).toBe(ASK_ID);
  });

  it("a timeout logs ask.timeout with its kind", async () => {
    const records = collector();
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          await new Promise(() => {});
          // eslint-disable-next-line no-unreachable
          yield {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "unreachable",
            finishReason: "stop" as const,
          };
        })(),
    };
    const profile = await createProfile(profilesRoot, { name: "Interview" });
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
        { profileSlug: profile.slug, question: "?" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
          deadlines: TEST_DEADLINES,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    const timeout = records.find((r) => r.event === "ask.timeout");
    expect(timeout).toBeDefined();
    expect(timeout?.fields).toMatchObject({ askId: ASK_ID, kind: "first-chunk" });
  });

  it("a cancelled ask logs ask.cancelled with its cause", async () => {
    const records = collector();
    const controller = new AbortController();
    const releaseBox: { current: (() => void) | null } = { current: null };
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          await new Promise<void>((resolve) => {
            releaseBox.current = resolve;
          });
        })(),
    };
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const resolveProvider = vi.fn(
      async (): Promise<ReasoningSessionResult> => ({
        ok: true,
        port,
        modelId: "gemini-2.5-flash",
        reasoningMode: "gemini",
      }),
    );

    const iterator = runAsk(
      { profileSlug: profile.slug, question: "?" },
      {
        profilesRoot,
        eventLog: fakeEventLog(),
        resolveProvider: fakeAskProviderResolver(resolveProvider),
        readScreenshotAsDataUrl: vi.fn(),
        getLocale: () => "en",
        getSessionDir: () => profilesRoot,
        deadlines: TEST_DEADLINES,
      },
      ASK_ID,
      controller.signal,
    );

    const collected: unknown[] = [];
    let count = 0;
    for await (const event of iterator) {
      collected.push(event);
      count += 1;
      if (count === 1) {
        controller.abort("user");
        releaseBox.current?.();
      }
    }

    expect(collected).toEqual([{ type: "text-delta", text: "partial" }, { type: "cancelled" }]);
    const cancelled = records.find((r) => r.event === "ask.cancelled");
    expect(cancelled?.fields).toMatchObject({ askId: ASK_ID, cause: "user" });
  });

  /**
   * `message` is deliberately not on `SAFE_STRING_KEYS`, so a provider error
   * routed there would land in the log as a useless `messageChars` count —
   * exactly the defect the 2026-09-11 incident review found. `err.message`
   * is the sanctioned free-text channel: this asserts the real text lands
   * there, since that is the whole point of logging a failure at all.
   */
  it("a failing ask records the provider's own error message under err.message, not as a redacted field", async () => {
    const records = collector();
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "error" as const, message: "provider exploded: quota exceeded" };
        })(),
    };
    const profile = await createProfile(profilesRoot, { name: "Interview" });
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
        { profileSlug: profile.slug, question: "?" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => profilesRoot,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    const failed = records.find((r) => r.level === "error");
    expect(failed).toBeDefined();
    expect(failed?.fields?.askId).toBe(ASK_ID);
    expect(failed?.fields?.phase).toBe("provider");
    expect(failed?.fields?.message).toBeUndefined();
    expect(failed?.err?.message).toBe("provider exploded: quota exceeded");
  });
});

describe("evidence snapshot", () => {
  it("writes the evidence snapshot before appending the ask event, and records evidenceRef", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const port = fakePort([
      {
        type: "tool-result",
        toolCallId: "c1",
        toolName: "searchProfileNotes",
        output: { matches: [] },
      },
      { type: "done", text: "answer", finishReason: "stop" },
    ]);
    await drain(
      runAsk(
        { profileSlug: profile.slug, action: "assist-me", question: null },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(async () => ({
            ok: true,
            port,
            modelId: "m",
            reasoningMode: "gemini",
          })),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        ASK_ID,
        unaborted(),
      ),
    );
    const snapshot = await readEvidence(sessionDir, ASK_ID);
    expect(snapshot).toMatchObject({
      askId: ASK_ID,
      action: "assist-me",
      modelId: "m",
      imageRef: null,
      locale: "en",
    });
    expect(snapshot!.systemPrompt).toContain("## Profile instructions");
    expect(snapshot!.toolResults).toEqual([
      { toolName: "searchProfileNotes", input: undefined, output: { matches: [] } },
    ]);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({ evidenceRef: "evidence/ask-1.json" }),
    );
  });

  it("completes without evidenceRef when the snapshot cannot be written", async () => {
    // getSessionDir returns a path inside a regular file, so mkdir fails.
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    const blocker = join(profilesRoot, "blocker");
    await writeFile(blocker, "x");
    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q", mode: "general" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(async () => ({
            ok: true,
            port: fakePort([{ type: "done", text: "a", finishReason: "stop" }]),
            modelId: "m",
            reasoningMode: "gemini",
          })),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => join(blocker, "inner"),
        },
        ASK_ID,
        unaborted(),
      ),
    );
    const appended = eventLog.append.mock.calls[0]![0] as { evidenceRef?: string };
    expect(appended.evidenceRef).toBeUndefined();
  });
});

describe("runAsk — consumer leaves the stream early (full nesting to withDeadlines)", () => {
  it("closes the provider's stream when the caller breaks out of runAsk's own loop", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const eventLog = fakeEventLog();
    const sourceReturn = vi.fn(async () => ({ done: true as const, value: undefined }));
    // A manual async iterable, not a generator function, so `return` can be a
    // spy: proves the abrupt-completion propagation reaches all the way down
    // to `withDeadlines`'s own source (`ask-deadlines.ts`'s `iterator?.return?.()`
    // in its `finally`), through `runProviderStream`, through `runAsk`'s own
    // loop, to the consumer below that never reads past the first event.
    let pulls = 0;
    const port: ProviderPort = {
      sendToProvider: () => ({
        [Symbol.asyncIterator]() {
          return {
            next: async (): Promise<IteratorResult<ProviderStreamEvent>> => {
              pulls += 1;
              if (pulls === 1) {
                return { done: false, value: { type: "text-delta", text: "partial" } };
              }
              // Never resolves on its own past the first pull — only a
              // `return()` call (triggered by the consumer leaving early)
              // ends this stream.
              return new Promise<IteratorResult<ProviderStreamEvent>>(() => {});
            },
            return: sourceReturn,
          };
        },
      }),
    };

    const iterator = runAsk(
      { profileSlug: profile.slug, question: "q", mode: "general" },
      {
        profilesRoot,
        eventLog,
        resolveProvider: fakeAskProviderResolver(async () => ({
          ok: true,
          port,
          modelId: "m",
          reasoningMode: "gemini",
        })),
        readScreenshotAsDataUrl: vi.fn(),
        getLocale: () => "en",
        getSessionDir: () => profilesRoot,
      },
      ASK_ID,
      unaborted(),
    );

    const received: unknown[] = [];
    for await (const event of iterator) {
      received.push(event);
      break;
    }

    expect(received).toEqual([{ type: "text-delta", text: "partial" }]);
    expect(sourceReturn).toHaveBeenCalledOnce();
  });
});

/**
 * ADR-0033: the terminal leaves `runAsk` only after the record is written,
 * and once the provider has finished, a cancel no longer discards the answer.
 */
describe("runAsk — persist before the terminal (spec D6)", () => {
  async function setup(eventLog: ReturnType<typeof fakeEventLog>, signal: AbortSignal) {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    return { profile, eventLog, signal };
  }

  function okResolver(port: ProviderPort) {
    return fakeAskProviderResolver(async () => ({
      ok: true,
      port,
      modelId: "gemini-2.5-flash",
      reasoningMode: "gemini",
    }));
  }

  it("appends the completed row before it yields done (I9)", async () => {
    const { profile, eventLog } = await setup(fakeEventLog(), unaborted());
    const appendsWhenDoneArrived: number[] = [];

    for await (const event of runAsk(
      { profileSlug: profile.slug, question: "q" },
      {
        profilesRoot,
        eventLog,
        resolveProvider: okResolver(
          fakePort([
            { type: "text-delta", text: "Answer." },
            { type: "done", text: "Answer.", finishReason: "stop" },
          ]),
        ),
        readScreenshotAsDataUrl: vi.fn(),
        getLocale: () => "en",
        getSessionDir: () => null,
      },
      ASK_ID,
      unaborted(),
    )) {
      if (event.type === "done") appendsWhenDoneArrived.push(eventLog.append.mock.calls.length);
    }

    expect(appendsWhenDoneArrived).toEqual([1]);
  });

  it("still persists and yields done when the person cancels while the evidence is being written", async () => {
    const controller = new AbortController();
    const { profile, eventLog } = await setup(fakeEventLog(), controller.signal);
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    let dirReads = 0;

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: okResolver(
            fakePort([
              { type: "text-delta", text: "Answer." },
              { type: "done", text: "Answer.", finishReason: "stop" },
            ]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          // The first read builds the bounded transcript's speaker labels; the
          // next is the evidence write, where the cancel must land mid-persist.
          getSessionDir: () => {
            dirReads += 1;
            if (dirReads > 1) controller.abort("user");
            return sessionDir;
          },
        },
        ASK_ID,
        controller.signal,
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["text-delta", "done"]);
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "ask", askId: ASK_ID, answer: "Answer." }),
    );
    await rm(sessionDir, { recursive: true, force: true });
  });

  it("yields a save error and never done when the append fails", async () => {
    const eventLog = fakeEventLog();
    eventLog.append.mockRejectedValueOnce(new Error("disk full"));
    const { profile } = await setup(eventLog, unaborted());

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: okResolver(
            fakePort([
              { type: "text-delta", text: "Answer." },
              { type: "done", text: "Answer.", finishReason: "stop" },
            ]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events).toEqual([
      { type: "text-delta", text: "Answer." },
      { type: "error", message: ASK_SAVE_FAILED_MESSAGE },
    ]);
  });

  it("yields only the provider's first terminal", async () => {
    const eventLog = fakeEventLog();
    const { profile } = await setup(eventLog, unaborted());

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: okResolver(
            fakePort([
              { type: "error", message: "first" },
              { type: "done", text: "late", finishReason: "stop" },
            ]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "error", message: "first" }]);
    expect(eventLog.append).not.toHaveBeenCalled();
  });
});

describe("runAsk — the recorded model and an empty answer (ADR-0034)", () => {
  function resolverFor(port: ProviderPort, modelId = "gemini-3.5-flash") {
    return fakeAskProviderResolver(async () => ({
      ok: true,
      port,
      modelId,
      reasoningMode: "gemini",
    }));
  }

  it("records the model that answered on the evidence and the ask event, not the requested one (I5)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: resolverFor(
            fakePort([
              { type: "text-delta", text: "Answer." },
              {
                type: "done",
                text: "Answer.",
                finishReason: "stop",
                model: "gemini-3.5-flash-lite",
              },
            ]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect((await readEvidence(sessionDir, ASK_ID))?.modelId).toBe("gemini-3.5-flash-lite");
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "ask", modelId: "gemini-3.5-flash-lite" }),
    );
    await rm(sessionDir, { recursive: true, force: true });
  });

  it("records a length-limited answer's finishReason on the ask event", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: resolverFor(
            fakePort([
              { type: "text-delta", text: "Cut" },
              { type: "done", text: "Cut", finishReason: "length" },
            ]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "ask", answer: "Cut", finishReason: "length" }),
    );
  });

  it("never persists an empty done as an answer, and ends with a friendly error instead (I8)", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: resolverFor(
            fakePort([{ type: "done", text: "", finishReason: "stop" }]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "error", message: EMPTY_ANSWER_MESSAGE }]);
    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("puts the askId on the provider request as its traceId", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    let seen: ProviderRequest | undefined;
    const port: ProviderPort = {
      sendToProvider: (request) => {
        seen = request;
        return fakePort([{ type: "done", text: "ok", finishReason: "stop" }]).sendToProvider(
          request,
        );
      },
    };

    await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog: fakeEventLog(),
          resolveProvider: resolverFor(port),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
        },
        ASK_ID,
        unaborted(),
      ),
    );

    expect(seen?.traceId).toBe(ASK_ID);
  });

  it("records the model that wrote an explanation (I5)", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await writeEvidence(sessionDir, {
      version: 1,
      askId: "parent",
      action: "ask",
      modelId: "gemini-3.5-flash",
      systemPrompt: "SYS",
      volatileSuffix: "VOL",
      imageRef: null,
      toolResults: [],
      locale: "en",
    });
    await eventLog.append({
      kind: "ask",
      t: 1,
      askId: "parent",
      action: "ask",
      question: "q",
      answer: "ORIGINAL",
      evidenceRef: "evidence/parent.json",
    });

    await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: resolverFor(
            fakePort([
              {
                type: "done",
                text: "BECAUSE",
                finishReason: "stop",
                model: "gemini-3.5-flash-lite",
              },
            ]),
          ),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-1",
        unaborted(),
      ),
    );

    expect(eventLog.append.mock.calls.at(-1)![0]).toMatchObject({
      kind: "explanation",
      modelId: "gemini-3.5-flash-lite",
    });
    await rm(sessionDir, { recursive: true, force: true });
  });
});

/**
 * ADR-0032: when a run ends without the provider's `done` after text reached
 * the person, that text is kept, persisted and labelled — never discarded,
 * never passed off as a completed answer.
 */
describe("runAsk — interrupted answers (ADR-0032, spec D7)", () => {
  function resolverFor(port: ProviderPort) {
    return fakeAskProviderResolver(async () => ({
      ok: true,
      port,
      modelId: "gemini-3.5-flash",
      reasoningMode: "gemini",
    }));
  }

  async function run(port: ProviderPort, signal = unaborted(), deadlines?: typeof TEST_DEADLINES) {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const eventLog = fakeEventLog();
    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, question: "q" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: resolverFor(port),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => null,
          ...(deadlines ? { deadlines } : {}),
        },
        ASK_ID,
        signal,
      ),
    );
    return { events, eventLog };
  }

  it("writes an interrupted row whose answer equals the deltas it yielded, before the terminal (I3, I9, I11)", async () => {
    const { events, eventLog } = await run(
      fakePort([
        { type: "text-delta", text: "Use " },
        { type: "text-delta", text: "useEffect" },
        {
          type: "error",
          message: "Gemini is unavailable right now.",
          model: "gemini-3.5-flash-lite",
        },
      ]),
    );

    const shown = events.flatMap((event) => (event.type === "text-delta" ? [event.text] : []));
    expect(events.at(-1)).toMatchObject({ type: "error" });
    expect(eventLog.append).toHaveBeenCalledTimes(1);
    expect(eventLog.append.mock.calls[0]![0]).toEqual({
      t: expect.any(Number),
      kind: "ask",
      askId: ASK_ID,
      action: "ask",
      question: "q",
      answer: shown.join(""),
      modelId: "gemini-3.5-flash-lite",
      outcome: { kind: "interrupted", phase: "answer", cause: "error" },
    });
  });

  it("labels a Stop as cause user", async () => {
    const controller = new AbortController();
    const port: ProviderPort = {
      sendToProvider: () =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          controller.abort("user");
          await new Promise(() => {});
        })(),
    };

    const { events, eventLog } = await run(port, controller.signal);

    expect(events.at(-1)).toEqual({ type: "cancelled" });
    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: "partial",
        outcome: { kind: "interrupted", phase: "answer", cause: "user" },
      }),
    );
  });

  it("labels the overall deadline as cause timeout", async () => {
    const port: ProviderPort = {
      sendToProvider: (_request, signal) =>
        (async function* () {
          yield { type: "text-delta" as const, text: "partial" };
          await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve()));
        })(),
    };

    const { eventLog } = await run(port, unaborted(), { firstChunkMs: 50, overallMs: 20 });

    expect(eventLog.append).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: { kind: "interrupted", phase: "answer", cause: "timeout" },
      }),
    );
  });

  it("writes nothing itself for a failure before any text — the outcome row stays ask.ipc's", async () => {
    const { eventLog } = await run(fakePort([{ type: "error", message: "boom" }]));

    expect(eventLog.append).not.toHaveBeenCalled();
  });

  it("refuses to explain a parent that has an outcome, interrupted included (I11)", async () => {
    const profile = await createProfile(profilesRoot, { name: "P" });
    const sessionDir = await mkdtemp(join(tmpdir(), "session-"));
    const eventLog = fakeEventLog();
    await eventLog.append({
      kind: "ask",
      t: 1,
      askId: "parent",
      action: "ask",
      question: "q",
      answer: "partial",
      outcome: { kind: "interrupted", phase: "answer", cause: "user" },
    });
    const resolveProvider = vi.fn();

    const events = await drain(
      runAsk(
        { profileSlug: profile.slug, action: "explain", question: null, parentAskId: "parent" },
        {
          profilesRoot,
          eventLog,
          resolveProvider: fakeAskProviderResolver(resolveProvider),
          readScreenshotAsDataUrl: vi.fn(),
          getLocale: () => "en",
          getSessionDir: () => sessionDir,
        },
        "exp-1",
        unaborted(),
      ),
    );

    expect(events).toEqual([{ type: "error", message: EXPLAIN_NOT_AVAILABLE_MESSAGE }]);
    expect(resolveProvider).not.toHaveBeenCalled();
    await rm(sessionDir, { recursive: true, force: true });
  });
});
