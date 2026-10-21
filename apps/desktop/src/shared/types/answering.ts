import { parseTierOverrides, type TierStatusOverride } from "@invisible-assistant/domain/answering";

export * from "@invisible-assistant/domain/answering";
export {
  toReasoningMode,
  selectionFromReasoningMode,
} from "@invisible-assistant/overlay-core/answering-bridge";

/**
 * Dev-only tier status override, read from `VITE_YUI_ANSWER_TIERS` (for example
 * `cloud:available,byok:disabled`). Always empty outside `bun run dev`.
 */
export const DEV_TIER_OVERRIDES: TierStatusOverride =
  import.meta.env.DEV === true ? parseTierOverrides(import.meta.env.VITE_YUI_ANSWER_TIERS) : {};
