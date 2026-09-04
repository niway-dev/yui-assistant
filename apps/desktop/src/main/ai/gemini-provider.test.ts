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
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGeminiProvider } from "./gemini-provider";
import type { GeminiSdkClient, GeminiStreamChunk } from "./gemini-sdk-types";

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

    const port = createGeminiProvider({ client, profilesRoot, profileSlug: profile.slug });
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

  it("surfaces an error event (not a thrown exception) when the SDK call fails", async () => {
    const profile = await createProfile(profilesRoot, { name: "Interview" });
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async () => {
          throw new Error("simulated failure");
        },
      },
    };

    const port = createGeminiProvider({ client, profilesRoot, profileSlug: profile.slug });
    const events = port.sendToProvider({
      model: "gemini-2.5-flash",
      systemPrompt: "instructions",
      messages: [{ role: "user", content: "hi" }],
    });

    await expect(collectProviderResponse(events)).rejects.toThrow(/simulated failure/);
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

    const port = createGeminiProvider({ client, profilesRoot, profileSlug: profile.slug });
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
});
