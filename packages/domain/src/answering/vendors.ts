import type { ObjectProperties } from "../types";

/** Who runs the model behind a tier. */
export const ANSWER_VENDORS = {
  yui: "YUI",
  gemini: "GEMINI",
  openai: "OPENAI",
  anthropic: "ANTHROPIC",
  llamaCpp: "LLAMA_CPP",
} as const;
export type AnswerVendor = ObjectProperties<typeof ANSWER_VENDORS>;

export function isAnswerVendor(value: unknown): value is AnswerVendor {
  return Object.values(ANSWER_VENDORS).some((vendor) => vendor === value);
}
