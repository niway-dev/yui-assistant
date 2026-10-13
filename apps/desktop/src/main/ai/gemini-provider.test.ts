/**
 * `gemini-provider.ts` implements the pure `ProviderPort` for real — this
 * exercises it end to end (real `chat()`, real `GeminiTextAdapter`, real
 * `searchProfileNotes` tool wiring) with only the `@google/genai` SDK client
 * faked, and asserts the *port's own*, provider-agnostic event shape is what
 * a caller actually receives — never an AG-UI shape leaking through.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfile, writeNote } from "@invisible-assistant/overlay-core/profile";
import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import type { ProviderStreamEvent } from "@invisible-assistant/overlay-core/provider-port";
import type { LogRecord } from "@shared/types/log";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearSinks, registerSink } from "../observability/log";
import { createGeminiProvider, toProviderUsage } from "./gemini-provider";
import { isFriendlyGeminiMessage } from "./gemini-text-adapter";
import type {
  GeminiGenerateContentParams,
  GeminiSdkClient,
  GeminiStreamChunk,
} from "./gemini-sdk-types";

async function* streamOf(chunks: GeminiStreamChunk[]): AsyncGenerator<GeminiStreamChunk> {
  for (const chunk of chunks) yield chunk;
}

let profilesRoot: string;

beforeEach(async () => {
  profilesRoot = await mkdtemp(join(tmpdir(), "gemini-provider-"));
});

afterEach(async () => {
  await rm(profilesRoot, { recursive: true, force: true });
});

describe("createGeminiProvider (implements the pure ProviderPort for real)", () => {
  it("yields only the port's own event shape for a plain text answer, never an AG-UI type", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });

    const generateContentStream = async () =>
      streamOf([
        {
          candidates: [
            { content: { parts: [{ text: "42 is the answer." }] }, finishReason: "STOP" },
          ],
        },
      ]);
    const client: GeminiSdkClient = { models: { generateContentStream } };

    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    const events = port.sendToProvider({
      model: "gemini-2.5-flash",
      systemPrompt: "You are a test assistant.",
      messages: [{ role: "user", content: "What is the answer?" }],
    });

    const result = await collectProviderResponse(events);
    expect(result.text).toBe("42 is the answer.");
    expect(result.finishReason).toBe("stop");
    expect(result.toolCalls).toEqual([]);
  });

  it("attaches token usage to done when Gemini reports it, and omits it — not zero-fills it — when it does not", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });

    const withUsage: GeminiSdkClient = {
      models: {
        generateContentStream: async () =>
          streamOf([
            {
              candidates: [
                { content: { parts: [{ text: "42 is the answer." }] }, finishReason: "STOP" },
              ],
              usageMetadata: {
                promptTokenCount: 10,
                candidatesTokenCount: 6,
                totalTokenCount: 16,
                cachedContentTokenCount: 3,
              },
            },
          ]),
      },
    };
    const portWithUsage = createGeminiProvider({
      client: withUsage,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    const resultWithUsage = await collectProviderResponse(
      portWithUsage.sendToProvider({
        model: "gemini-2.5-flash",
        systemPrompt: "You are a test assistant.",
        messages: [{ role: "user", content: "What is the answer?" }],
      }),
    );
    expect(resultWithUsage.usage).toEqual({
      inputTokens: 10,
      outputTokens: 6,
      totalTokens: 16,
      cachedTokens: 3,
      turns: 1,
    });

    const withoutUsage: GeminiSdkClient = {
      models: {
        generateContentStream: async () =>
          streamOf([
            {
              candidates: [
                { content: { parts: [{ text: "42 is the answer." }] }, finishReason: "STOP" },
              ],
            },
          ]),
      },
    };
    const portWithoutUsage = createGeminiProvider({
      client: withoutUsage,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    const resultWithoutUsage = await collectProviderResponse(
      portWithoutUsage.sendToProvider({
        model: "gemini-2.5-flash",
        systemPrompt: "You are a test assistant.",
        messages: [{ role: "user", content: "What is the answer?" }],
      }),
    );
    expect(resultWithoutUsage.usage).toBeUndefined();
    expect("usage" in resultWithoutUsage).toBe(false);
  });

  it("surfaces an SDK failure as an error event carrying an actionable message, never the raw provider text", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async () => {
          throw new Error("simulated failure");
        },
      },
    };

    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    const events = port.sendToProvider({
      model: "gemini-2.5-flash",
      systemPrompt: "instructions",
      messages: [{ role: "user", content: "hi" }],
    });

    // A live call is the worst possible place to read a provider stack trace.
    // `friendlyGeminiError` is the seam that decides what a person sees, so
    // this asserts the boundary holds all the way out through the port.
    await expect(collectProviderResponse(events)).rejects.toThrow(
      "Gemini is unavailable right now. Try again in a moment.",
    );
  });

  /**
   * The roadmap's P0 acceptance criterion
   * (`docs/specs/2026-09-10-contextual-vision-ask-roadmap.md`): a Vision Ask
   * must reach the provider as real image bytes. Every earlier layer already
   * had coverage, but nothing asserted the last hop, which is precisely where
   * the product's old false claim lived — a screenshot named in prose to a
   * model that never received it. This pins the wire shape the SDK sees.
   */
  it("sends a Vision Ask's image to the SDK as inline bytes, not as prose naming a file", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });

    let capturedParams: GeminiGenerateContentParams | undefined;
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          capturedParams = params;
          return streamOf([
            {
              candidates: [
                { content: { parts: [{ text: "A failing test." }] }, finishReason: "STOP" },
              ],
            },
          ]);
        },
      },
    };

    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    await collectProviderResponse(
      port.sendToProvider({
        model: "gemini-2.5-flash",
        systemPrompt: "instructions",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "What is wrong on this screen?" },
              { type: "image", mimeType: "image/png", base64Data: "ZmFrZS1wbmctYnl0ZXM=" },
            ],
          },
        ],
      }),
    );

    const parts = capturedParams?.contents.at(0)?.parts ?? [];
    expect(parts).toContainEqual({
      inlineData: { mimeType: "image/png", data: "ZmFrZS1wbmctYnl0ZXM=" },
    });
    // The bytes travel as bytes. A base64 blob leaking into a text part would
    // both blow the token budget and defeat the point of sending an image.
    for (const part of parts) expect(part.text ?? "").not.toContain("ZmFrZS1wbmctYnl0ZXM=");
  });

  /**
   * A general Ask promises that no profile material leaves the machine.
   * `ask-session.ts` keeps that for everything it assembles, but a tool the
   * model may call is a second door: with `searchProfileNotes` registered,
   * the model could read by tool call what the prompt withheld. This pins
   * the door shut at the wire — the SDK request carries no tools at all.
   */
  it("offers the SDK no tools when the notes tool is withheld, and exactly one when it is not", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const captured: GeminiGenerateContentParams[] = [];
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          captured.push(params);
          return streamOf([
            { candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] },
          ]);
        },
      },
    };
    const request = {
      model: "gemini-2.5-flash",
      systemPrompt: "instructions",
      messages: [{ role: "user" as const, content: "hi" }],
    };

    const withheld = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: false,
    });
    await collectProviderResponse(withheld.sendToProvider(request));
    expect(captured.at(0)?.config?.tools).toBeUndefined();

    const offered = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    await collectProviderResponse(offered.sendToProvider(request));
    expect(captured.at(1)?.config?.tools?.at(0)?.functionDeclarations).toEqual([
      expect.objectContaining({ name: "searchProfileNotes" }),
    ]);
  });

  it("proves the tool-call round trip end to end: a scripted response that requests searchProfileNotes is actually invoked, and the real note content comes back", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, profile.slug, "cv.md", "Current salary: $120k\n", null);

    let callCount = 0;
    const generateContentStream = async () => {
      callCount += 1;
      if (callCount === 1) {
        return streamOf([
          {
            candidates: [
              {
                content: {
                  parts: [
                    { functionCall: { name: "searchProfileNotes", args: { query: "salary" } } },
                  ],
                },
                finishReason: "STOP",
              },
            ],
          },
        ]);
      }
      return streamOf([
        {
          candidates: [
            { content: { parts: [{ text: "Your notes say $120k." }] }, finishReason: "STOP" },
          ],
        },
      ]);
    };
    const client: GeminiSdkClient = { models: { generateContentStream } };

    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    const events = port.sendToProvider({
      model: "gemini-2.5-flash",
      systemPrompt: "instructions",
      messages: [{ role: "user", content: "What is my salary figure?" }],
    });

    const result = await collectProviderResponse(events);

    expect(result.text).toBe("Your notes say $120k.");
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]).toMatchObject({
      toolName: "searchProfileNotes",
      input: { query: "salary" },
    });
    expect(result.toolResults).toHaveLength(1);
    // The tool's own, real output — read from the note actually written to disk above,
    // not a stub — reaching the collected response is the round trip this test exists to prove.
    expect(JSON.stringify(result.toolResults[0]?.output)).toContain("Current salary: $120k");
    expect(callCount).toBe(2);
  });

  /**
   * A tool-calling run emits one RUN_FINISHED per turn, each billed on its
   * own. Until ADR-0041 only the last turn's usage reached `done`; now every
   * reporting turn is summed, so an earlier turn that reported still counts
   * when the final one did not (the sum covers only what was reported, and
   * `turns` says how many that was).
   */
  it("sums an earlier turn's usage into done even when the final turn reported none", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    await writeNote(profilesRoot, profile.slug, "cv.md", "Current salary: $120k\n", null);

    let callCount = 0;
    const generateContentStream = async () => {
      callCount += 1;
      if (callCount === 1) {
        return streamOf([
          {
            candidates: [
              {
                content: {
                  parts: [
                    { functionCall: { name: "searchProfileNotes", args: { query: "salary" } } },
                  ],
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 },
          },
        ]);
      }
      // The final turn — the one `done` should reflect — reports no usage.
      return streamOf([
        {
          candidates: [
            { content: { parts: [{ text: "Your notes say $120k." }] }, finishReason: "STOP" },
          ],
        },
      ]);
    };
    const client: GeminiSdkClient = { models: { generateContentStream } };

    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    const result = await collectProviderResponse(
      port.sendToProvider({
        model: "gemini-2.5-flash",
        systemPrompt: "instructions",
        messages: [{ role: "user", content: "What is my salary figure?" }],
      }),
    );

    expect(result.usage).toEqual({
      inputTokens: 10,
      outputTokens: 2,
      totalTokens: 12,
      turns: 1,
    });
  });
});

describe("toProviderUsage", () => {
  /**
   * `chat()`'s direct-consumption path was empirically found (see
   * `gemini-text-adapter.test.ts`) to never actually produce the AG-UI
   * spec's `SpecTokenUsage[]` array form here — Gemini always arrives as the
   * plain `TokenUsage` object. The public `@ag-ui/core` type still declares
   * the array form valid on `RunFinishedEvent.usage`, so this exercises that
   * branch directly rather than leaving it untested-by-type-only.
   */
  it("maps the SpecTokenUsage[] array form too, not only the TokenUsage object form", () => {
    const mapped = toProviderUsage([
      { inputTokens: 7, outputTokens: 3, totalTokens: 10, cachedInputTokens: 1 },
    ]);
    expect(mapped).toEqual({ inputTokens: 7, outputTokens: 3, totalTokens: 10, cachedTokens: 1 });
  });

  it("keeps cache writes, reasoning tokens and the turn count when the provider reports them", () => {
    const mapped = toProviderUsage({
      promptTokens: 120,
      completionTokens: 40,
      totalTokens: 160,
      promptTokensDetails: { cachedTokens: 100, cacheWriteTokens: 20 },
      completionTokensDetails: { reasoningTokens: 30 },
    });
    expect(mapped).toEqual({
      inputTokens: 120,
      outputTokens: 40,
      totalTokens: 160,
      cachedTokens: 100,
      cacheWriteTokens: 20,
      reasoningTokens: 30,
    });
  });

  it("returns undefined for usage that is neither shape", () => {
    expect(toProviderUsage(undefined)).toBeUndefined();
    expect(toProviderUsage(null)).toBeUndefined();
    expect(toProviderUsage("nonsense")).toBeUndefined();
  });
});

describe("createGeminiProvider — model chain (ADR-0026, 2026-09-30 amendment)", () => {
  const OVERLOADED = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}',
  );
  const RETIRED = new Error(
    '{"error":{"code":404,"message":"This model models/gemini-2.5-flash is no longer available to new users.","status":"NOT_FOUND"}}',
  );

  function answer(text: string): AsyncGenerator<GeminiStreamChunk> {
    return streamOf([{ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }]);
  }

  async function portWith(
    respond: (model: string) => Promise<AsyncIterable<GeminiStreamChunk>>,
    firstChunkBudgetMs?: number,
  ): Promise<{ port: ReturnType<typeof createGeminiProvider>; models: string[] }> {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const models: string[] = [];
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          models.push(params.model);
          return respond(params.model);
        },
      },
    };
    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: false,
      ...(firstChunkBudgetMs !== undefined ? { firstChunkBudgetMs } : {}),
    });
    return { port, models };
  }

  const request = {
    model: "gemini-3.8-flash",
    systemPrompt: "instructions",
    messages: [{ role: "user" as const, content: "How do you fetch in React?" }],
  };

  it("answers from the next model when the requested one is overloaded", async () => {
    const { port, models } = await portWith(async (model) => {
      if (model === "gemini-3.8-flash") throw OVERLOADED;
      return answer(`answered by ${model}`);
    });

    const response = await collectProviderResponse(port.sendToProvider(request));

    expect(response.text).toBe("answered by gemini-3.5-flash-lite");
    expect(models).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  });

  it("walks the whole chain for a retired model, then says the model is gone rather than to retry", async () => {
    const { port, models } = await portWith(async () => {
      throw RETIRED;
    });

    await expect(collectProviderResponse(port.sendToProvider(request))).rejects.toThrow(
      "This Gemini model is no longer available. Update the app to use a current model.",
    );
    expect(models).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  });

  it("does not try another model when the project's spending cap is exhausted", async () => {
    const { port, models } = await portWith(async () => {
      throw new Error(
        '{"error":{"code":429,"message":"Your project has exceeded its monthly spending cap.","status":"RESOURCE_EXHAUSTED"}}',
      );
    });

    await expect(collectProviderResponse(port.sendToProvider(request))).rejects.toThrow(
      "Gemini has reached the spending limit set for this project. Raise it in Google AI Studio, then try again.",
    );
    expect(models).toEqual(["gemini-3.8-flash"]);
  });

  it("does not try another model for a failure every model would share", async () => {
    const { port, models } = await portWith(async () => {
      throw new Error("API key not valid. Please pass a valid API key.");
    });

    await expect(collectProviderResponse(port.sendToProvider(request))).rejects.toThrow();
    expect(models).toEqual(["gemini-3.8-flash"]);
  });

  it("moves on from a model that stays silent past its budget, without waiting for its 503", async () => {
    const { port, models } = await portWith(async (model) => {
      // The 2026-10-05 failure: a saturated model that took 17 s to say so.
      if (model === "gemini-3.8-flash") return new Promise<never>(() => {});
      return answer(`answered by ${model}`);
    }, 20);

    const response = await collectProviderResponse(port.sendToProvider(request));

    expect(response.text).toBe("answered by gemini-3.5-flash-lite");
    expect(models).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  });

  it("gives the last model in the chain no budget of its own", async () => {
    const { port } = await portWith(async (model) => {
      if (model !== "gemini-3.5-flash-lite") throw OVERLOADED;
      await new Promise((resolve) => setTimeout(resolve, 60));
      return answer("late but answered");
    }, 20);

    const response = await collectProviderResponse(port.sendToProvider(request));

    expect(response.text).toBe("late but answered");
  });

  it("never switches models once answer text has reached the caller", async () => {
    const { port, models } = await portWith(async () =>
      (async function* () {
        yield { candidates: [{ content: { parts: [{ text: "Use useEffect and " }] } }] };
        throw OVERLOADED;
      })(),
    );

    const texts: string[] = [];
    let failed = false;
    for await (const event of port.sendToProvider(request)) {
      if (event.type === "text-delta") texts.push(event.text);
      if (event.type === "error") failed = true;
    }

    expect(texts).toEqual(["Use useEffect and "]);
    expect(failed).toBe(true);
    expect(models).toEqual(["gemini-3.8-flash"]);
  });
});

describe("createGeminiProvider — which model answered, and how it ended (ADR-0034)", () => {
  afterEach(() => clearSinks());

  async function portWith(respond: (model: string) => Promise<AsyncIterable<GeminiStreamChunk>>) {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const models: string[] = [];
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          models.push(params.model);
          return respond(params.model);
        },
      },
    };
    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: false,
    });
    return { port, models };
  }

  const request = {
    model: "gemini-3.5-flash",
    systemPrompt: "instructions",
    messages: [{ role: "user" as const, content: "How do you fetch in React?" }],
    traceId: "ask-123",
  };
  const OVERLOADED = new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}');
  const answer = (text: string) =>
    streamOf([{ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }]);
  const empty = () =>
    streamOf([{ candidates: [{ content: { parts: [] }, finishReason: "STOP" }] }]);
  const blocked = () =>
    streamOf([{ candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] }]);

  async function terminal(port: ReturnType<typeof createGeminiProvider>) {
    let last: ProviderStreamEvent | undefined;
    for await (const event of port.sendToProvider(request)) last = event;
    return last;
  }

  it("names the fallback model on done", async () => {
    const { port } = await portWith(async (model) => {
      if (model === "gemini-3.5-flash") throw OVERLOADED;
      return answer("ok");
    });

    expect(await terminal(port)).toMatchObject({
      type: "done",
      model: "gemini-3.5-flash-lite",
    });
  });

  it("moves to the next model on an empty answer", async () => {
    const { port, models } = await portWith(async (model) =>
      model === "gemini-3.5-flash" ? empty() : answer("ok"),
    );

    expect(await terminal(port)).toMatchObject({ type: "done", text: "ok" });
    expect(models).toEqual(["gemini-3.5-flash", "gemini-3.5-flash-lite"]);
  });

  it("does not retry a blocked answer on another model", async () => {
    const { port, models } = await portWith(async () => blocked());

    expect(await terminal(port)).toEqual({
      type: "error",
      message: "The provider declined to answer this request.",
      model: "gemini-3.5-flash",
    });
    expect(models).toEqual(["gemini-3.5-flash"]);
  });

  it("logs the fallback and the model that ended the run, error included, with the traceId", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "test", write: (record) => records.push(record) });
    const { port } = await portWith(async (model) => {
      if (model === "gemini-3.5-flash") throw OVERLOADED;
      throw new Error("API key not valid.");
    });

    expect(await terminal(port)).toMatchObject({ type: "error", model: "gemini-3.5-flash-lite" });
    const fallback = records.find((record) => record.event === "provider.fallback");
    const answeredBy = records.find((record) => record.event === "provider.answered_by");
    expect(fallback?.fields).toMatchObject({ traceId: "ask-123" });
    expect(answeredBy?.fields).toMatchObject({
      model: "gemini-3.5-flash-lite",
      requestedModel: "gemini-3.5-flash",
      outcome: "error",
      traceId: "ask-123",
    });
  });
});

describe("createGeminiProvider — abort reaches the network (spec D1)", () => {
  async function portWith(
    respond: (model: string) => Promise<AsyncIterable<GeminiStreamChunk>>,
    firstChunkBudgetMs?: number,
  ) {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const signals = new Map<string, AbortSignal | undefined>();
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          signals.set(params.model, params.config?.abortSignal);
          return respond(params.model);
        },
      },
    };
    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: false,
      ...(firstChunkBudgetMs !== undefined ? { firstChunkBudgetMs } : {}),
    });
    return { port, signals };
  }

  const request = {
    model: "gemini-3.5-flash",
    systemPrompt: "instructions",
    messages: [{ role: "user" as const, content: "How do you fetch in React?" }],
  };

  /** A response that never sends anything and ignores abort, like a saturated model. */
  const silent = () => new Promise<never>(() => {});

  it("aborts the signal of an attempt given up on as slow", async () => {
    const { port, signals } = await portWith(async (model) => {
      if (model === "gemini-3.5-flash") return silent();
      return streamOf([
        { candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] },
      ]);
    }, 20);

    await collectProviderResponse(port.sendToProvider(request));

    expect(signals.get("gemini-3.5-flash")?.aborted).toBe(true);
  });

  it("aborts the live attempt when its consumer stops early", async () => {
    const { port, signals } = await portWith(async () =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Use " }] } }] };
        await new Promise<never>(() => {});
      })(),
    );

    for await (const event of port.sendToProvider(request, new AbortController().signal)) {
      if (event.type === "text-delta") break;
    }

    expect(signals.get("gemini-3.5-flash")?.aborted).toBe(true);
  });

  it("stops waiting on a silent model inside its budget as soon as the caller aborts", async () => {
    const { port, signals } = await portWith(async () => silent(), 60_000);
    const controller = new AbortController();

    const events: string[] = [];
    const run = (async () => {
      for await (const event of port.sendToProvider(request, controller.signal)) {
        events.push(event.type);
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await run;

    expect(events).toEqual([]);
    expect(signals.get("gemini-3.5-flash")?.aborted).toBe(true);
    // The caller abort ended the chain; no further model was tried.
    expect([...signals.keys()]).toEqual(["gemini-3.5-flash"]);
  });

  it("never yields done after its signal aborted (ADR-0034 D2)", async () => {
    const controller = new AbortController();
    const { port } = await portWith(async () =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "partial " }] } }] };
        controller.abort();
        yield { candidates: [{ content: { parts: [{ text: "more" }] }, finishReason: "STOP" }] };
      })(),
    );

    const types: string[] = [];
    for await (const event of port.sendToProvider(request, controller.signal)) {
      types.push(event.type);
    }

    expect(types).not.toContain("done");
    expect(types).not.toContain("error");
  });
});

describe("createGeminiProvider — reasoning effort (2026-10-01)", () => {
  it("sends the requested thinking level to a Flash model and none to a Flash-Lite model", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const sent: GeminiGenerateContentParams[] = [];
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          sent.push(params);
          if (params.model === "gemini-3.8-flash") {
            throw new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}');
          }
          return streamOf([
            { candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] },
          ]);
        },
      },
    };
    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: false,
    });

    await collectProviderResponse(
      port.sendToProvider({
        model: "gemini-3.8-flash",
        systemPrompt: "instructions",
        messages: [{ role: "user", content: "hi" }],
        reasoningEffort: "low",
      }),
    );

    expect(sent.map((p) => [p.model, p.config?.thinkingConfig?.thinkingLevel])).toEqual([
      ["gemini-3.8-flash", "low"],
      ["gemini-3.5-flash-lite", undefined],
    ]);
  });
});

describe("Gemini errors reach the person only as product sentences (spec I6)", () => {
  it.each([
    new Error(
      '{"error":{"code":400,"message":"Invalid JSON payload <raw>","status":"INVALID_ARGUMENT"}}',
    ),
    new Error(
      '{"error":{"code":429,"message":"Quota exceeded. Please retry in 35.1 seconds.","status":"RESOURCE_EXHAUSTED"}}',
    ),
    new Error(
      '{"error":{"code":429,"message":"Your project has exceeded its monthly spending cap.","status":"RESOURCE_EXHAUSTED"}}',
    ),
    new Error('{"error":{"code":404,"status":"NOT_FOUND"}}'),
    new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'),
    new Error("fetch failed: getaddrinfo ENOTFOUND generativelanguage.googleapis.com"),
  ])("turns %s into a friendly sentence", async (raw) => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const port = createGeminiProvider({
      client: {
        models: {
          generateContentStream: async () => {
            throw raw;
          },
        },
      },
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: false,
    });

    const shown: string[] = [];
    for await (const event of port.sendToProvider({
      model: "gemini-3.5-flash",
      systemPrompt: "s",
      messages: [{ role: "user", content: "q" }],
    })) {
      if (event.type === "error") shown.push(event.message);
    }

    expect(shown).toHaveLength(1);
    expect(isFriendlyGeminiMessage(shown[0]!)).toBe(true);
  });
});

describe("createGeminiProvider — usage over a tool round trip (ADR-0041)", () => {
  const callChunk = (usageMetadata?: GeminiStreamChunk["usageMetadata"]): GeminiStreamChunk => ({
    candidates: [
      {
        content: {
          parts: [{ functionCall: { name: "searchProfileNotes", args: { query: "salary" } } }],
        },
        finishReason: "STOP",
      },
    ],
    ...(usageMetadata ? { usageMetadata } : {}),
  });
  const answerChunk = (usageMetadata?: GeminiStreamChunk["usageMetadata"]): GeminiStreamChunk => ({
    candidates: [{ content: { parts: [{ text: "It says $120k." }] }, finishReason: "STOP" }],
    ...(usageMetadata ? { usageMetadata } : {}),
  });

  let runs = 0;
  async function run(turns: GeminiStreamChunk[][]) {
    const profile = await createProfile(profilesRoot, { name: `Interview ${++runs}` });
    let call = 0;
    const client: GeminiSdkClient = {
      models: { generateContentStream: async () => streamOf(turns[call++] ?? []) },
    };
    const port = createGeminiProvider({
      client,
      profilesRoot,
      profileSlug: profile.slug,
      withProfileNotesTool: true,
    });
    return collectProviderResponse(
      port.sendToProvider({
        model: "gemini-3.8-flash",
        systemPrompt: "instructions",
        messages: [{ role: "user", content: "What is my salary?" }],
      }),
    );
  }

  it("sums every turn, so the first turn's prefix is not lost", async () => {
    const response = await run([
      [
        callChunk({
          promptTokenCount: 1000,
          candidatesTokenCount: 10,
          thoughtsTokenCount: 50,
          totalTokenCount: 1060,
          cachedContentTokenCount: 800,
        }),
      ],
      [
        answerChunk({
          promptTokenCount: 1100,
          candidatesTokenCount: 20,
          thoughtsTokenCount: 5,
          totalTokenCount: 1125,
          cachedContentTokenCount: 900,
        }),
      ],
    ]);

    expect(response.usage).toEqual({
      inputTokens: 2100,
      outputTokens: 85,
      totalTokens: 2185,
      cachedTokens: 1700,
      reasoningTokens: 55,
      turns: 2,
    });
  });

  it("reports nothing when no turn reported usage, rather than a zero", async () => {
    const none = await run([[callChunk()], [answerChunk()]]);
    expect(none.usage).toBeUndefined();
  });
});
