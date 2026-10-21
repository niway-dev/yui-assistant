import {
  allowedChoices,
  ENTITLEMENT_UNRESTRICTED,
  parseTierOverrides,
  type AnswerPreferences,
  type AnsweringTree,
  type TierStatusOverride,
} from "@invisible-assistant/domain/answering";
import { DEFAULT_LLM_MODEL_ID } from "../models/llm-catalog";

export * from "@invisible-assistant/domain/answering";
export {
  toReasoningMode,
  selectionFromReasoningMode,
} from "@invisible-assistant/overlay-core/answering-bridge";

/**
 * Dev-only tier status override, read from `VITE_YUI_ANSWER_TIERS` (for example
 * `cloud:available,byok:disabled`). Always empty outside `bun run dev`. Read on
 * each call rather than once at import, so a test can stub the variable.
 */
export function devTierOverrides(): TierStatusOverride {
  return import.meta.env.DEV === true
    ? parseTierOverrides(import.meta.env.VITE_YUI_ANSWER_TIERS)
    : {};
}

/** `devTierOverrides()` as read when this module loaded. */
export const DEV_TIER_OVERRIDES: TierStatusOverride = devTierOverrides();

/**
 * The one way main and the renderer build the answering tree, so neither can
 * judge a selection against a different set of rules.
 */
export function answeringTreeFor(preferences: AnswerPreferences): AnsweringTree {
  return allowedChoices(preferences, ENTITLEMENT_UNRESTRICTED, devTierOverrides(), {
    defaultLocalModelId: DEFAULT_LLM_MODEL_ID,
  });
}
