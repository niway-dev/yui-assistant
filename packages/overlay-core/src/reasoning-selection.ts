/**
 * The two independent axes (D14, carried per the spec's own decision-
 * inheritance table): `transcription: 'local-parakeet' | 'gemini-live'` and
 * `reasoning: 'gemini' | 'local-llama'` are two separate preferences, not one
 * combined mode. Plus D12's per-profile model override within whichever
 * concrete cloud model the reasoning axis resolves to.
 *
 * Local Parakeet transcription runs for real
 * (`apps/desktop/src/main/transcription/transcription-service.ts`). Local
 * llama reasoning's engine exists too (Phase 11 Tasks 2-4 —
 * `apps/desktop/src/main/reasoning/llama-process.ts`,
 * `.../local-provider.ts`, `apps/desktop/src/main/ai/reasoning-provider.ts`'s
 * `computeLocalReasoningAvailable`), but reports unavailable in every real
 * build today because no `llm-catalog.json` entry is verified yet (Task 7)
 * — this module itself adds only the *preference/selection shape* and the
 * resolution logic, pure and testable, independent of whether either engine
 * can actually run right now.
 */

/**
 * `local-parakeet` is the only local engine (ADR-0025). ADR-0017 had two and
 * kept Whisper because the Parakeet v2 checkpoint heard English only; v3 covers
 * 25 languages (ADR-0022) and measured better than Whisper in both languages
 * tested, at a third of the latency, so the second engine stopped paying for
 * itself. `gemini-live` remains on this axis and is still unimplemented.
 */
export const TRANSCRIPTION_MODES = ["local-parakeet", "gemini-live"] as const;
export type TranscriptionMode = (typeof TRANSCRIPTION_MODES)[number];

/**
 * A transcription mode this app used to offer, still present in settings and
 * session records written before ADR-0025.
 *
 * It is not in `TRANSCRIPTION_MODES`, on purpose: no new value may be it, and
 * `isTranscriptionMode` must reject it so nothing resolves an engine for it.
 * It exists only so `migrateTranscriptionMode` can recognise a stored value
 * rather than treat it as corrupt — the difference between "this session used
 * the engine we removed" and "this file is garbage".
 */
export const RETIRED_TRANSCRIPTION_MODES = ["local-whisper"] as const;
export type RetiredTranscriptionMode = (typeof RETIRED_TRANSCRIPTION_MODES)[number];

export function isRetiredTranscriptionMode(value: unknown): value is RetiredTranscriptionMode {
  return (
    typeof value === "string" && (RETIRED_TRANSCRIPTION_MODES as readonly string[]).includes(value)
  );
}

/**
 * What a stored transcription mode means now.
 *
 * A machine that chose Whisper before ADR-0025 has `local-whisper` in
 * `settings.json` and in every session record it wrote. Without this, the app
 * reads a mode no engine implements and `transcriptionEngineFor` throws on
 * launch — the stored value has to mean *something*, and the only local engine
 * left is the honest answer.
 *
 * Deliberately **not** silent about which: it returns the mapping so a caller
 * can log or surface it. A session's *history* still shows what it was recorded
 * with; this is only about what to run next.
 */
export function migrateTranscriptionMode(value: unknown): {
  mode: TranscriptionMode;
  migratedFrom: RetiredTranscriptionMode | null;
} {
  if (isRetiredTranscriptionMode(value)) {
    return { mode: "local-parakeet", migratedFrom: value };
  }
  return {
    mode: isTranscriptionMode(value) ? value : DEFAULT_TRANSCRIPTION_MODE,
    migratedFrom: null,
  };
}

export const REASONING_MODES = ["gemini", "openai", "anthropic", "local-llama"] as const;
export type ReasoningMode = (typeof REASONING_MODES)[number];

export function isTranscriptionMode(value: unknown): value is TranscriptionMode {
  return typeof value === "string" && (TRANSCRIPTION_MODES as readonly string[]).includes(value);
}

export function isReasoningMode(value: unknown): value is ReasoningMode {
  return typeof value === "string" && (REASONING_MODES as readonly string[]).includes(value);
}

export const DEFAULT_TRANSCRIPTION_MODE: TranscriptionMode = "local-parakeet";

/**
 * D14's documented default combination was "transcribe locally, reason in the
 * cloud". The reasoning half changed on 2026-09-24 (ADR-0018): a fresh
 * install has no Gemini API key — there is nowhere for one to come from —
 * so defaulting to `gemini` meant the app shipped pointing at a provider it
 * could not reach, and every unattended job that resolves against the stored
 * default failed with "No Gemini API key is configured yet" until somebody
 * noticed (the post-session digest did exactly that, for every session ever
 * recorded, until ADR-0019).
 *
 * `local-llama` can also be unavailable, on a machine where `setup:local`
 * has not run — but it fails with an instruction that machine can act on
 * ("Run bun run setup:local"), and it is what the repository's own setup
 * installs. A default should name the thing the product is set up to do.
 *
 * `gemini` remains a first-class choice; it is simply no longer what someone
 * who has chosen nothing gets. Since 2026-10-21 the desktop app closes every
 * cloud mode until the hosted cloud model ships (ADR-0068,
 * `CLOUD_ANSWERS_AVAILABLE` in `apps/desktop/src/shared/types/ai.ts`); this
 * package still models all four, because stored sessions carry them.
 */
export const DEFAULT_REASONING_MODE: ReasoningMode = "local-llama";

/**
 * Used whenever a profile does not override `model` (D12).
 *
 * D9's shipped choice was `gemini-2.5-flash`. Google retired it for new API
 * consumers on 2026-09-25: every call — an Ask, a recap, and the Settings
 * "Test" button alike — came back `404 NOT_FOUND`, "This model
 * models/gemini-2.5-flash is no longer available to new users. Please update
 * your code to use models/gemini-3.8-flash".
 *
 * `gemini-3.8-flash` was the named successor, and it did not hold at first:
 * every recorded call to it on 2026-09-28 and 2026-09-29 returned
 * `503 UNAVAILABLE`, "high demand". The default moved to `gemini-3.5-flash`
 * (ADR-0026). That id is now an alias: Google routes it to `gemini-3.6-flash`,
 * which the fallback chain also listed, so one backend was tried twice. The
 * default is `gemini-3.8-flash` again, one of the two models Google recommends
 * for new projects, with the 6 s live budget and Flash-Lite behind it
 * covering a repeat of the saturation (ADR-0039).
 *
 * It is a Gemini 3 model, so the thinking knob is `thinkingConfig.thinkingLevel`
 * (`low`, `medium` and `high`; `minimal` is rejected), not 2.5's
 * `thinkingConfig.thinkingBudget`. See `verify-gemini-key.ts`.
 *
 * Decision record: `docs/adr/0039-gemini-default-returns-to-gemini-3-8-flash.md`
 * (amends ADR-0026).
 */
export const DEFAULT_GEMINI_MODEL_ID = "gemini-3.8-flash";

/**
 * Tried after the requested model, one attempt each, when it fails because it
 * is retired, overloaded or rate-limited, before any answer text has
 * streamed. A live call cannot wait out a provider spike: on 2026-09-30 a real
 * interview lost every Ask, first to a retired model (`404`) and then to a
 * `503` "high demand" on the default itself. A separate model has separate
 * capacity, so it usually answers.
 *
 * Flash-Lite is the only fallback: on 2026-10-01 it was the one model that
 * answered when both Flash models were saturated. `gemini-3.6-flash` is gone
 * from the chain because `gemini-3.5-flash` routed to it, and a third entry
 * would also stretch the timing invariant from two models to three. No Pro
 * model: it is slower than a live answer can afford. An id Google does not
 * serve simply fails with `404` and the chain moves on. Decision record:
 * ADR-0039 (amends ADR-0026's 2026-09-30 amendment).
 */
export const GEMINI_FALLBACK_MODEL_IDS: readonly string[] = ["gemini-3.5-flash-lite"];

/**
 * The models one Gemini request tries: the requested one, then every fallback
 * that is not the requested one, without repeats.
 */
export function geminiModelChain(requested: string): string[] {
  return [requested, ...GEMINI_FALLBACK_MODEL_IDS.filter((id) => id !== requested)];
}

export interface TranscriptionPreferences {
  transcriptionMode: TranscriptionMode;
}

/** The transcription axis has no per-profile override anywhere in the spec (D12 is reasoning-model-specific) — it is purely the global preference. */
export function resolveTranscriptionMode(preferences: TranscriptionPreferences): TranscriptionMode {
  return preferences.transcriptionMode;
}

export interface ReasoningPreferences {
  reasoningMode: ReasoningMode;
}

export interface ReasoningModeProfileInput {
  confidential: boolean;
}

/**
 * D13/D14: "A `confidential: true` profile... forces `reasoning: 'local-llama'`"
 * — regardless of the global preference. This is a *selection* concern
 * (which axis value applies), independent of `confidential-policy.ts`'s
 * separate job (whether the resolved axis is actually allowed to run right
 * now). Both exist because D13's privacy guarantee and D14's mode-forcing
 * are the same product rule stated twice, from two angles — this function
 * captures the "which mode" half, `confidential-policy.ts` the "is it safe
 * to actually construct a cloud adapter" half.
 */
export function resolveReasoningMode(
  preferences: ReasoningPreferences,
  profile: ReasoningModeProfileInput,
): ReasoningMode {
  return profile.confidential ? "local-llama" : preferences.reasoningMode;
}

/**
 * Used whenever the `openai` mode is chosen and a profile does not override
 * the model with a `gpt-*` id. GPT-6.1 Sol, moved up from GPT-6 Sol (the
 * owner's 2026-10-05 choice for a conversational assistant) on 2026-10-13: the
 * same $2 / $10 per million input / output tokens, cheaper cache reads, and
 * the successor OpenAI's own GPT-6 Sol page points to. It accepts every effort
 * this app sends (`low`, `medium`, `high`). Decision record: ADR-0030, decision
 * 2 amended by the thinking-models spec's owner answers.
 */
export const DEFAULT_OPENAI_MODEL_ID = "gpt-6.1-sol";

/**
 * Tried after the requested OpenAI model, under the same rules as
 * {@link GEMINI_FALLBACK_MODEL_IDS}. GPT-6 Luna is the faster, cheaper sibling
 * of Sol ($0.10 / $0.50), so it answers when Sol is saturated or slow.
 */
export const OPENAI_FALLBACK_MODEL_IDS: readonly string[] = ["gpt-6-luna"];

export function openaiModelChain(requested: string): string[] {
  return [requested, ...OPENAI_FALLBACK_MODEL_IDS.filter((id) => id !== requested)];
}

/**
 * A profile's `model:` is shared by every mode (D12), so it may name a model
 * of another provider. Only a `gpt-*` id is taken as an OpenAI override;
 * anything else falls back to the default rather than reaching OpenAI as a
 * model it cannot serve.
 */
export function resolveOpenaiModelId(profileModelOverride: string | null | undefined): string {
  const trimmed = profileModelOverride?.trim();
  return trimmed && /^gpt-/i.test(trimmed) ? trimmed : DEFAULT_OPENAI_MODEL_ID;
}

/**
 * Used whenever the `anthropic` mode is chosen and a profile does not override
 * the model with a `claude-*` id. Claude Sonnet 5.5, Anthropic's everyday
 * model, at $2 / $10 per million input / output tokens; added because the
 * owner holds Anthropic API credits already paid for (2026-10-13). Decision
 * record: ADR-0031.
 */
export const DEFAULT_ANTHROPIC_MODEL_ID = "claude-sonnet-5-5";

/**
 * Tried after the requested Anthropic model, under the same rules as
 * {@link GEMINI_FALLBACK_MODEL_IDS}. Claude Haiku 5.5 is the faster, cheaper
 * sibling of Sonnet ($0.10 / $0.50 for prompts up to 100K tokens), so it
 * answers when Sonnet is overloaded or slow.
 */
export const ANTHROPIC_FALLBACK_MODEL_IDS: readonly string[] = ["claude-haiku-5-5"];

export function anthropicModelChain(requested: string): string[] {
  return [requested, ...ANTHROPIC_FALLBACK_MODEL_IDS.filter((id) => id !== requested)];
}

/**
 * Same rule as {@link resolveOpenaiModelId}: only a `claude-*` id is taken as
 * an Anthropic override; anything else falls back to the default rather than
 * reaching Anthropic as a model it cannot serve.
 */
export function resolveAnthropicModelId(profileModelOverride: string | null | undefined): string {
  const trimmed = profileModelOverride?.trim();
  return trimmed && /^claude-/i.test(trimmed) ? trimmed : DEFAULT_ANTHROPIC_MODEL_ID;
}

/**
 * D12: "Model selectable per profile" — an override wins over the shipped
 * default whenever it is a `gemini-*` id. A profile's `model:` is shared by
 * every mode, so it may name another provider's model; a `gpt-*` id would cost
 * a `404` hop before the chain moved on. Same prefix rule as
 * {@link resolveOpenaiModelId} and {@link resolveAnthropicModelId} (ADR-0039).
 */
export function resolveGeminiModelId(profileModelOverride: string | null | undefined): string {
  const trimmed = profileModelOverride?.trim();
  return trimmed && /^gemini-/i.test(trimmed) ? trimmed : DEFAULT_GEMINI_MODEL_ID;
}
