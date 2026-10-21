import type { ObjectProperties } from "../types";

/** Where an answer is computed. Drawn in this order: CLOUD, LOCAL, BYOK. */
export const ANSWER_TIERS = { cloud: "CLOUD", local: "LOCAL", byok: "BYOK" } as const;
export type AnswerTier = ObjectProperties<typeof ANSWER_TIERS>;

export function isAnswerTier(value: unknown): value is AnswerTier {
  return Object.values(ANSWER_TIERS).some((tier) => tier === value);
}
