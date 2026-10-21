/**
 * The confidential hard-stop test, isolated at the real `apps/desktop`
 * composition level (not just the pure `overlay-core` package): proves that
 * for a confidential profile with no local reasoning available, this app's
 * own real Gemini SDK client factory and real Gemini `ProviderPort`
 * constructor are NEVER called — not merely that their result is discarded.
 * `vi.mock` replaces both modules with spies so a call is unambiguous.
 */

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import {
  BYOK_MODEL_ID_BY_VENDOR,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type ReasoningMode,
} from "@shared/types";
import { LLM_CATALOG, type ModelEntry } from "@shared/models/llm-catalog";
import { clearSinks, registerSink, setLogLevel } from "../observability/log";
import { createGeminiSdkClient } from "./gemini-sdk-client";
import { createGeminiProvider } from "./gemini-provider";
import { createAnthropicProvider } from "./anthropic-provider";
import { createLocalProvider } from "../reasoning/local-provider";
import { llamaBinaryPath, llamaModelPath } from "../transcription/runtime-locator";
import {
  computeLocalReasoningAvailable,
  localModelIdFor,
  resolveReasoningProvider,
} from "./reasoning-provider";
import type { CredentialsStore } from "./credentials-store";

function collector(): LogRecord[] {
  const records: LogRecord[] = [];
  clearSinks();
  setLogLevel("debug");
  registerSink({ name: "collector", write: (r) => records.push(r) });
  return records;
}

vi.mock("./gemini-sdk-client", () => ({
  createGeminiSdkClient: vi.fn(() => ({ models: { generateContentStream: vi.fn() } })),
}));
vi.mock("./gemini-provider", () => ({
  createGeminiProvider: vi.fn(() => ({
    sendToProvider: async function* () {
      yield { type: "done", model: "gemini-2.5-flash", text: "unused", finishReason: "stop" };
    },
  })),
}));
vi.mock("./anthropic-provider", () => ({
  createAnthropicProvider: vi.fn(() => ({
    sendToProvider: async function* () {
      yield { type: "done", model: "gemini-2.5-flash", text: "unused", finishReason: "stop" };
    },
  })),
}));
vi.mock("../reasoning/local-provider", () => ({
  createLocalProvider: vi.fn(() => ({
    sendToProvider: async function* () {
      yield { type: "done", model: "gemini-2.5-flash", text: "unused", finishReason: "stop" };
    },
  })),
}));

/** Answer preferences for a legacy mode: BYOK for a cloud one, LOCAL on the given catalog id for `local-llama`. */
function answersFor(mode: ReasoningMode, localModelId: string): AnswerPreferences {
  return { version: 1, ...selectionFromReasoningMode(mode, localModelId), localModelId };
}

function fakeCredentialsStore(
  apiKey: string | null,
  openaiApiKey: string | null = null,
  anthropicApiKey: string | null = null,
): CredentialsStore {
  return {
    getGeminiApiKey: vi.fn(async () => apiKey),
    getOpenaiApiKey: vi.fn(async () => openaiApiKey),
    getAnthropicApiKey: vi.fn(async () => anthropicApiKey),
  } as unknown as CredentialsStore;
}

beforeEach(() => {
  vi.mocked(createGeminiSdkClient).mockClear();
  vi.mocked(createGeminiProvider).mockClear();
  vi.mocked(createLocalProvider).mockClear();
  vi.mocked(createAnthropicProvider).mockClear();
});

afterEach(() => {
  clearSinks();
  setLogLevel("info");
});

describe("resolveReasoningProvider — the confidential hard stop, at the real apps/desktop composition level", () => {
  it("refuses a confidential profile and NEVER constructs the real Gemini SDK client or provider", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore("a-real-looking-but-fake-key"),
        profilesRoot: "/does/not/matter",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
  });

  it("allows a non-confidential profile and constructs the real client/provider with the stored key", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: "gemini-2.5-pro" },
      {
        credentialsStore: fakeCredentialsStore("a-real-looking-but-fake-key"),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe("gemini-2.5-pro");
    expect(createGeminiSdkClient).toHaveBeenCalledWith("a-real-looking-but-fake-key");
    expect(createGeminiProvider).toHaveBeenCalledWith(
      expect.objectContaining({ profilesRoot: "/profiles", profileSlug: "interview" }),
    );
  });

  it("when no API key is stored yet, still constructs a port (never throws) but that port immediately reports a clear error", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    // The real client/provider factories were never reached — there is
    // nothing to construct them with.
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();

    await expect(
      collectProviderResponse(
        result.port.sendToProvider({ model: "gemini-2.5-flash", systemPrompt: "x", messages: [] }),
      ),
    ).rejects.toThrow(/No Gemini API key/);
  });
});

describe("resolveReasoningProvider — routes to the local ProviderPort when the resolved mode is local-llama", () => {
  it("routes a confidential request through the managed port without constructing a cloud provider", async () => {
    const port = {
      sendToProvider: async function* () {
        yield {
          type: "done" as const,
          model: "gemini-2.5-flash",
          text: "local",
          finishReason: "stop" as const,
        };
      },
    };
    const result = await resolveReasoningProvider(
      { slug: "private", confidential: true },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", "phi-3.5-mini-instruct"),
        localReasoningAvailable: true,
        localReasoningBaseUrl: null,
        localReasoningPort: port,
      },
    );
    expect(result).toMatchObject({ ok: true, port, reasoningMode: "local-llama" });
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
    expect(createLocalProvider).not.toHaveBeenCalled();
  });
  it("returns the local port for a confidential profile once local reasoning is available and a server is running, never touching Gemini", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore("unused"),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    expect(createLocalProvider).toHaveBeenCalledWith("http://127.0.0.1:9999");
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
  });

  it("uses the profile's model override as the local model id, and the catalog's first entry otherwise", async () => {
    const overridden = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "llama-3.1-8b-instruct" },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(overridden.ok).toBe(true);
    if (!overridden.ok) throw new Error("unreachable");
    expect(overridden.modelId).toBe("llama-3.1-8b-instruct");

    const defaulted = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(defaulted.ok).toBe(true);
    if (!defaulted.ok) throw new Error("unreachable");
    // Asserts against the catalog's own first entry, not a literal id — a
    // reordering of llm-catalog.json must not break this test.
    const firstCatalogEntry = LLM_CATALOG.models[0];
    if (!firstCatalogEntry) throw new Error("test setup: LLM_CATALOG has no entries");
    expect(defaulted.modelId).toBe(firstCatalogEntry.id);
  });

  // C1 (final-review.md): before the selection reached this function
  // through `answers`, `resolveLocalModelId`'s only fallback was the catalog's first
  // entry, with no way to see what a person had actually selected in
  // Settings — so selecting and downloading the catalog's *second* entry
  // would report `localReasoningAvailable: true` about that entry while
  // every profile with no override still ran the first. This proves the fix
  // directly, at the seam where the two used to diverge: no profile
  // override, a *non-default* selection, and the resolved modelId follows
  // the selection rather than the catalog's own ordering.
  it("uses the selected entry (the LOCAL selection in `answers`) as the fallback when the profile carries no override — not the catalog's first entry", async () => {
    const firstCatalogEntry = LLM_CATALOG.models[0];
    const secondCatalogEntry = LLM_CATALOG.models[1];
    if (!firstCatalogEntry || !secondCatalogEntry) {
      throw new Error(
        "test setup: LLM_CATALOG needs at least two entries for this test to mean anything",
      );
    }

    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("local-llama", secondCatalogEntry.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.modelId).toBe(secondCatalogEntry.id);
    expect(result.modelId).not.toBe(firstCatalogEntry.id);
  });

  it("falls back to the catalog default, rather than reporting a cloud model id, when the profile's override is not a local catalog entry", async () => {
    // D12's model: field is shared across both reasoning modes — a profile
    // can carry a perfectly ordinary Gemini override while confidential
    // (D13) forces it into local-llama mode. Reporting "gemini-2.5-pro" as
    // the id of a run that actually executed a local GGUF would be a false
    // claim about what answered.
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "gemini-2.5-pro" },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    const firstCatalogEntry = LLM_CATALOG.models[0];
    if (!firstCatalogEntry) throw new Error("test setup: LLM_CATALOG has no entries");
    expect(result.modelId).toBe(firstCatalogEntry.id);
    expect(result.modelId).not.toBe("gemini-2.5-pro");
  });

  // The silent half of `resolveLocalModelId`'s fallback (its own doc
  // comment): a mismatched override still resolves successfully — this is
  // the one place a person (today: whoever reads the app's structured logs)
  // can learn the substitution happened, without changing what actually ran.
  // It is an ordinary, expected substitution, not a failure — so it logs at
  // `warn`, with only structural fields, never a synthesised `Error`.
  it("logs a warning, naming the profile and the model actually run, whenever the override falls back", async () => {
    const records = collector();
    const firstCatalogEntry = LLM_CATALOG.models[0];
    if (!firstCatalogEntry) throw new Error("test setup: LLM_CATALOG has no entries");
    await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "gemini-2.5-pro" },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", firstCatalogEntry.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: "warn",
      event: "provider.model_override",
      fields: { profileSlug: "interview", model: firstCatalogEntry.id },
    });
    expect(records[0]!.err).toBeUndefined();
  });

  it("never logs when the profile carries no override, or one that names a real local catalog entry", async () => {
    const records = collector();
    await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "llama-3.1-8b-instruct" },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(records).toHaveLength(0);
  });

  // ADR-0015 "Model precedence": profile `model:` override (D12) beats the
  // session's own Home choice, which beats the Settings default. The caller
  // passes the session's `answers` or the Settings ones, so the last two layers
  // meet in `localModelIdFor`; the first is `resolveLocalModelId`, exercised
  // through `resolveReasoningProvider`'s own `modelId` since it is not exported.
  describe("model precedence — profile override > session choice > Settings default", () => {
    it("localModelIdFor: the stored localModelId, whatever the tier", () => {
      expect(localModelIdFor(answersFor("local-llama", "qwen3.5-2b-instruct"))).toBe(
        "qwen3.5-2b-instruct",
      );
      expect(localModelIdFor(answersFor("gemini", "qwen3.5-2b-instruct"))).toBe(
        "qwen3.5-2b-instruct",
      );
    });

    it("a confidential profile of a BYOK user answers on the stored localModelId, not the catalog default", async () => {
      const stored = "qwen3.5-2b-instruct";
      expect(stored).not.toBe(LLM_CATALOG.models[0]!.id);
      const result = await resolveReasoningProvider(
        { slug: "interview", confidential: true, model: null },
        {
          credentialsStore: fakeCredentialsStore("gemini-key"),
          profilesRoot: "/profiles",
          answers: answersFor("gemini", stored),
          localReasoningAvailable: true,
          localReasoningBaseUrl: "http://127.0.0.1:9999",
        },
      );
      expect(result).toMatchObject({ ok: true, reasoningMode: "local-llama", modelId: stored });
      expect(createGeminiProvider).not.toHaveBeenCalled();
    });

    it("a profile's local model: override wins over the session's own choice", async () => {
      const result = await resolveReasoningProvider(
        { slug: "interview", confidential: true, model: "qwen3.5-9b-instruct" },
        {
          credentialsStore: fakeCredentialsStore(null),
          profilesRoot: "/profiles",
          answers: answersFor("local-llama", "qwen3.5-2b-instruct"),
          localReasoningAvailable: true,
          localReasoningBaseUrl: "http://127.0.0.1:9999",
          // `answers` stands in for the session's own choice.
        },
      );
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("unreachable");
      expect(result.modelId).toBe("qwen3.5-9b-instruct");
    });

    it("with no profile override, the session's own choice is used — not the catalog default", async () => {
      const result = await resolveReasoningProvider(
        { slug: "interview", confidential: true, model: null },
        {
          credentialsStore: fakeCredentialsStore(null),
          profilesRoot: "/profiles",
          answers: answersFor("local-llama", "qwen3.5-2b-instruct"),
          localReasoningAvailable: true,
          localReasoningBaseUrl: "http://127.0.0.1:9999",
        },
      );
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("unreachable");
      expect(result.modelId).toBe("qwen3.5-2b-instruct");
      expect(result.modelId).not.toBe(LLM_CATALOG.models[0]!.id);
    });

    it("a non-catalog profile override (e.g. a Gemini id) falls back to the session's own choice, not the catalog default", async () => {
      const result = await resolveReasoningProvider(
        { slug: "interview", confidential: true, model: "gemini-2.5-pro" },
        {
          credentialsStore: fakeCredentialsStore(null),
          profilesRoot: "/profiles",
          answers: answersFor("local-llama", "qwen3.5-9b-instruct"),
          localReasoningAvailable: true,
          localReasoningBaseUrl: "http://127.0.0.1:9999",
          // The session's choice, deliberately NOT the catalog's first
          // entry — otherwise this could not distinguish "falls back to the
          // session's choice" from "falls back to the catalog default".
        },
      );
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("unreachable");
      expect(result.modelId).toBe("qwen3.5-9b-instruct");
      expect(result.modelId).not.toBe(LLM_CATALOG.models[0]!.id);
    });
  });

  it("routes a non-confidential profile to local reasoning too, when the global preference resolves to local-llama", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore("unused"),
        profilesRoot: "/profiles",
        answers: answersFor("local-llama", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(createLocalProvider).toHaveBeenCalledTimes(1);
  });

  it("refuses with a 'server not running' reason, and never constructs the local port, when no server is running yet", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        // Explicitly null: local reasoning is "available" in the sense of
        // the catalog/binary, but nothing is actually listening yet.
        localReasoningBaseUrl: null,
      },
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/server/i);
    expect(result.reason).not.toMatch(/confidential/i);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });

  it("refuses with a 'no model ready' reason — distinct from the privacy refusal AND from the no-server-running one — when local reasoning is not available at all", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: false,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    // localReasoningAvailable: false here means confidential-policy.ts's own
    // gate refuses first (before buildLocalPort is ever reached) — the
    // "not available" wording in this file's buildLocalPort closure is
    // exercised instead by the non-confidential case below, where the
    // privacy gate does not intervene.
    expect(result.reason).toMatch(/confidential/i);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });

  it("distinguishes 'no model downloaded' from 'server not running' with two different reasons, for a non-confidential profile the privacy gate never touches", async () => {
    const noModel = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("local-llama", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: false,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );
    expect(noModel.ok).toBe(false);
    if (noModel.ok) throw new Error("unreachable");

    const noServer = await resolveReasoningProvider(
      { slug: "interview", confidential: false },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("local-llama", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: null,
      },
    );
    expect(noServer.ok).toBe(false);
    if (noServer.ok) throw new Error("unreachable");

    // Pinned verbatim (N3, task-5-rereview.md): this string is user-facing
    // — it is what a person sees when they pick local reasoning and none is
    // ready — and it must stay honest about there being no download route
    // in this build (I3), not drift back toward "download one in Settings"
    // silently.
    expect(noModel.reason).toBe(
      "The selected local model or llama-server is missing. Run bun run setup:local from the repository root.",
    );
    expect(noModel.reason).not.toBe(noServer.reason);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });
});

// A fake catalog entry, distinct from anything in the real, shipped
// llm-catalog.json (every real entry is `verified: false` as of this task —
// see llm-catalog.ts's own doc comment) — the only way to exercise
// `computeLocalReasoningAvailable`'s "verified" branch at all.
const VERIFIED_TEST_ENTRY: ModelEntry = {
  id: "fake-test-model",
  file: "fake-test-model.gguf",
  languages: ["en"],
  runtime: "b10865",
  license: "MIT",
  accepts: ["text"],
  verified: true,
  bytes: 4096,
  sha256: "a".repeat(64),
};

const UNVERIFIED_TEST_ENTRY: ModelEntry = {
  id: "fake-test-model",
  file: "fake-test-model.gguf",
  languages: ["en"],
  runtime: "b10865",
  license: "MIT",
  accepts: ["text"],
  verified: false,
};

describe("computeLocalReasoningAvailable — availability from a real catalog entry, a real weight file, and a real binary on disk", () => {
  let userData: string;

  beforeEach(async () => {
    userData = await mkdtemp(join(tmpdir(), "reasoning-provider-"));
  });
  afterEach(async () => {
    await rm(userData, { recursive: true, force: true });
  });

  it("reports false against the shipped catalog when no artifacts are installed", () => {
    expect(computeLocalReasoningAvailable(userData)).toBe(false);
  });

  it("reports false for an unverified entry, even with its weight file and the runtime binary both present on disk", async () => {
    await mkdir(dirname(llamaModelPath(userData, UNVERIFIED_TEST_ENTRY.file)), { recursive: true });
    await writeFile(llamaModelPath(userData, UNVERIFIED_TEST_ENTRY.file), "");
    await mkdir(dirname(llamaBinaryPath(userData)), { recursive: true });
    await writeFile(llamaBinaryPath(userData), "");

    expect(computeLocalReasoningAvailable(userData, UNVERIFIED_TEST_ENTRY)).toBe(false);
  });

  it("reports false for a verified entry whose weight file is not on disk yet, even with the runtime binary present", async () => {
    await mkdir(dirname(llamaBinaryPath(userData)), { recursive: true });
    await writeFile(llamaBinaryPath(userData), "");

    expect(computeLocalReasoningAvailable(userData, VERIFIED_TEST_ENTRY)).toBe(false);
  });

  it("reports false for a verified entry that is on disk when the runtime binary is missing", async () => {
    await mkdir(dirname(llamaModelPath(userData, VERIFIED_TEST_ENTRY.file)), { recursive: true });
    await writeFile(llamaModelPath(userData, VERIFIED_TEST_ENTRY.file), "");

    expect(computeLocalReasoningAvailable(userData, VERIFIED_TEST_ENTRY)).toBe(false);
  });

  it("reports true only once the entry is verified, its weight file is on disk, and the runtime binary is present", async () => {
    await mkdir(dirname(llamaModelPath(userData, VERIFIED_TEST_ENTRY.file)), { recursive: true });
    await writeFile(llamaModelPath(userData, VERIFIED_TEST_ENTRY.file), "");
    await mkdir(dirname(llamaBinaryPath(userData)), { recursive: true });
    await writeFile(llamaBinaryPath(userData), "");

    expect(computeLocalReasoningAvailable(userData, VERIFIED_TEST_ENTRY)).toBe(true);
  });
});

describe("resolveReasoningProvider — a confidential profile gated by real, computed availability", () => {
  let userData: string;

  beforeEach(async () => {
    userData = await mkdtemp(join(tmpdir(), "reasoning-provider-"));
  });
  afterEach(async () => {
    await rm(userData, { recursive: true, force: true });
  });

  it("allows a confidential profile once computeLocalReasoningAvailable reports true for a genuinely available local model", async () => {
    await mkdir(dirname(llamaModelPath(userData, VERIFIED_TEST_ENTRY.file)), { recursive: true });
    await writeFile(llamaModelPath(userData, VERIFIED_TEST_ENTRY.file), "");
    await mkdir(dirname(llamaBinaryPath(userData)), { recursive: true });
    await writeFile(llamaBinaryPath(userData), "");

    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        // A real-looking key, not `null` — so that if a routing bug ever
        // let this reach `buildGeminiPort` too, the assertions below would
        // actually observe a real `createGeminiSdkClient` call rather than
        // the missing-credential path silently absorbing it either way.
        credentialsStore: fakeCredentialsStore("a-real-looking-but-fake-key"),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: computeLocalReasoningAvailable(userData, VERIFIED_TEST_ENTRY),
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.reasoningMode).toBe("local-llama");
    // The case the flag's correctness actually turns on: proves that a
    // genuinely-available local model still never reaches the real Gemini
    // factories, not merely that it reaches the local one.
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
  });

  it("refuses a confidential profile with confidential-policy.ts's exact, unchanged wording when computeLocalReasoningAvailable reports false", async () => {
    // A fresh temp userData with nothing written to it — genuinely nothing
    // on disk, so this reports false honestly, the same as a real machine
    // with no local model downloaded yet.
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore(null),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: computeLocalReasoningAvailable(userData),
        localReasoningBaseUrl: null,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    // The exact wording confidential-policy.ts owns — proves this refusal
    // still carries the real privacy-gate string, unparaphrased, rather than
    // merely matching a loose /confidential/i pattern.
    expect(result.reason).toBe(
      "This profile is marked confidential and no local reasoning model is available in this build yet, " +
        "so no cloud provider will be used for it. Nothing about this conversation was sent anywhere.",
    );
  });
});

describe("resolveReasoningProvider — openai mode (ADR-0030)", () => {
  it("builds an OpenAI port on gpt-6.1-sol when the openai mode is chosen and a key is stored", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: null },
      {
        credentialsStore: fakeCredentialsStore(null, "sk-test-openai-key-123456"),
        profilesRoot: "/profiles",
        answers: answersFor("openai", "qwen"),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );

    expect(result).toMatchObject({ ok: true, modelId: "gpt-6.1-sol", reasoningMode: "openai" });
  });

  it("answers with a clear error, not a crash, when no OpenAI key is stored", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: null },
      {
        credentialsStore: fakeCredentialsStore(null, null),
        profilesRoot: "/profiles",
        answers: answersFor("openai", "qwen"),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );
    if (!result.ok) throw new Error("expected a port");

    const events: unknown[] = [];
    for await (const event of result.port.sendToProvider({
      model: "gpt-6-sol",
      systemPrompt: "s",
      messages: [{ role: "user", content: "hi" }],
    }))
      events.push(event);

    expect(events).toEqual([
      {
        type: "error",
        message: "No OpenAI API key is configured yet — add one in Settings before asking.",
      },
    ]);
  });
});

describe("resolveReasoningProvider — anthropic mode (ADR-0031)", () => {
  const ANTHROPIC_KEY = "sk-ant-api03-test-anthropic-key-123456";

  it("builds an Anthropic port on claude-sonnet-5-5 with the stored key when the anthropic mode is chosen", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: null, notesTool: true },
      {
        credentialsStore: fakeCredentialsStore(null, null, ANTHROPIC_KEY),
        profilesRoot: "/profiles",
        answers: answersFor("anthropic", "qwen"),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );

    expect(result).toMatchObject({
      ok: true,
      modelId: "claude-sonnet-5-5",
      reasoningMode: "anthropic",
    });
    expect(createAnthropicProvider).toHaveBeenCalledWith({
      apiKey: ANTHROPIC_KEY,
      profilesRoot: "/profiles",
      profileSlug: "interview",
      withProfileNotesTool: true,
    });
    expect(createGeminiProvider).not.toHaveBeenCalled();
  });

  it("answers with a clear error, not a crash, when no Anthropic key is stored", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: null },
      {
        credentialsStore: fakeCredentialsStore(null, null, null),
        profilesRoot: "/profiles",
        answers: answersFor("anthropic", "qwen"),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );
    if (!result.ok) throw new Error("expected a port");

    const events: unknown[] = [];
    for await (const event of result.port.sendToProvider({
      model: "claude-sonnet-5-5",
      systemPrompt: "s",
      messages: [{ role: "user", content: "hi" }],
    }))
      events.push(event);

    expect(events).toEqual([
      {
        type: "error",
        message: "No Anthropic API key is configured yet — add one in Settings before asking.",
      },
    ]);
    expect(createAnthropicProvider).not.toHaveBeenCalled();
  });

  it("refuses a confidential profile with anthropic chosen and NEVER constructs the Anthropic client", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: "claude-opus-5-5" },
      {
        credentialsStore: fakeCredentialsStore(null, null, ANTHROPIC_KEY),
        profilesRoot: "/profiles",
        answers: answersFor("anthropic", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: false,
        localReasoningBaseUrl: null,
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toMatch(/confidential/i);
    expect(createAnthropicProvider).not.toHaveBeenCalled();
  });

  it("keeps a confidential profile on this Mac with anthropic chosen, never touching Anthropic", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore(null, null, ANTHROPIC_KEY),
        profilesRoot: "/profiles",
        answers: answersFor("anthropic", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(result).toMatchObject({ ok: true, reasoningMode: "local-llama" });
    expect(createLocalProvider).toHaveBeenCalledWith("http://127.0.0.1:9999");
    expect(createAnthropicProvider).not.toHaveBeenCalled();
  });
});

describe("resolveReasoningProvider — the answering tree decides what answers (ADR-0069)", () => {
  const cloudYui: AnswerPreferences = {
    version: 1,
    tier: "CLOUD",
    vendor: "YUI",
    modelId: "yui-cloud",
    localModelId: LLM_CATALOG.models[0]!.id,
  };

  it("a stored CLOUD/YUI choice resolves to the local port with the default model", async () => {
    const credentialsStore = fakeCredentialsStore("gemini-key", "sk-openai", "sk-ant-key");
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: null },
      {
        credentialsStore,
        profilesRoot: "/profiles",
        answers: cloudYui,
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:9999",
      },
    );

    expect(result).toMatchObject({
      ok: true,
      reasoningMode: "local-llama",
      modelId: LLM_CATALOG.models[0]!.id,
    });
    expect(createLocalProvider).toHaveBeenCalledTimes(1);
    expect(createGeminiProvider).not.toHaveBeenCalled();
    expect(createAnthropicProvider).not.toHaveBeenCalled();
  });

  it("BYOK/ANTHROPIC resolves to the Anthropic port with claude-sonnet-5-5", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: false, model: null },
      {
        credentialsStore: fakeCredentialsStore(null, null, "sk-ant-key"),
        profilesRoot: "/profiles",
        answers: {
          version: 1,
          tier: "BYOK",
          vendor: "ANTHROPIC",
          modelId: "claude-sonnet-5-5",
          localModelId: LLM_CATALOG.models[0]!.id,
        },
        localReasoningAvailable: true,
        localReasoningBaseUrl: null,
      },
    );

    expect(result).toMatchObject({
      ok: true,
      reasoningMode: "anthropic",
      modelId: "claude-sonnet-5-5",
    });
    expect(createAnthropicProvider).toHaveBeenCalledTimes(1);
    expect(createLocalProvider).not.toHaveBeenCalled();
  });

  it("a confidential profile with BYOK preferences builds the local port and never a vendor port", async () => {
    const result = await resolveReasoningProvider(
      { slug: "interview", confidential: true, model: null },
      {
        credentialsStore: fakeCredentialsStore("gemini-key", "sk-openai", "sk-ant-key"),
        profilesRoot: "/profiles",
        answers: answersFor("gemini", LLM_CATALOG.models[0]!.id),
        localReasoningAvailable: true,
        localReasoningBaseUrl: "http://127.0.0.1:1",
      },
    );

    expect(result).toMatchObject({ ok: true, reasoningMode: "local-llama" });
    expect(createLocalProvider).toHaveBeenCalledTimes(1);
    expect(createGeminiSdkClient).not.toHaveBeenCalled();
    expect(createGeminiProvider).not.toHaveBeenCalled();
    expect(createAnthropicProvider).not.toHaveBeenCalled();
  });
});

describe("resolveReasoningProvider — effort per request kind comes from the answering registry", () => {
  const deps = (answers: AnswerPreferences) => ({
    credentialsStore: fakeCredentialsStore("key"),
    profilesRoot: "/profiles",
    answers,
    localReasoningAvailable: true,
    localReasoningBaseUrl: "http://127.0.0.1:9999",
  });
  const byok = (): AnswerPreferences => ({
    version: 1,
    tier: "BYOK",
    vendor: "GEMINI",
    modelId: BYOK_MODEL_ID_BY_VENDOR.GEMINI,
    localModelId: LLM_CATALOG.models[0]!.id,
  });

  it("a live Ask on BYOK/GEMINI is low, Explain high, recap and digest medium, key test low", async () => {
    const result = await resolveReasoningProvider({ slug: "p", confidential: false }, deps(byok()));
    if (!result.ok) throw new Error("unreachable");
    expect(result.effortFor?.("shortAnswer")).toBe("low");
    expect(result.effortFor?.("explanation")).toBe("high");
    expect(result.effortFor?.("recap")).toBe("medium");
    expect(result.effortFor?.("digest")).toBe("medium");
    expect(result.effortFor?.("keyTest")).toBe("low");
  });

  it("a local model has no effort for any kind", async () => {
    const result = await resolveReasoningProvider(
      { slug: "p", confidential: false },
      deps(answersFor("local-llama", LLM_CATALOG.models[0]!.id)),
    );
    if (!result.ok) throw new Error("unreachable");
    for (const kind of ["shortAnswer", "explanation", "recap", "digest", "keyTest"] as const) {
      expect(result.effortFor?.(kind)).toBeUndefined();
    }
  });

  it("a confidential profile kept on this Mac has no effort even when a BYOK model is chosen", async () => {
    const result = await resolveReasoningProvider({ slug: "p", confidential: true }, deps(byok()));
    if (!result.ok) throw new Error("unreachable");
    expect(result.effortFor?.("explanation")).toBeUndefined();
  });

  it("a stored options.explanation.effort of medium is honoured when the model lists it", async () => {
    const result = await resolveReasoningProvider(
      { slug: "p", confidential: false },
      deps({ ...byok(), options: { explanation: { effort: "medium" } } }),
    );
    if (!result.ok) throw new Error("unreachable");
    expect(result.effortFor?.("explanation")).toBe("medium");
    expect(result.effortFor?.("shortAnswer")).toBe("low");
  });
});
