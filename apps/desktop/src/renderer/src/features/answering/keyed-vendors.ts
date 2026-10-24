import type { MessageKey } from "@invisible-assistant/i18n";
import { isByokVendor, type AnswerPreferences, type ByokVendor } from "@shared/types";
import {
  ANTHROPIC_KEY_API,
  GEMINI_KEY_API,
  OPENAI_KEY_API,
} from "@renderer/features/settings/api-key-apis";
import type { ApiKeyApi } from "@renderer/features/settings/api-key-row";

/** A cloud reasoning provider whose key is kept on this device. */
export type KeyedProvider = "gemini" | "openai" | "anthropic";

/** A row inside Settings › Answers another screen can land on. */
export type AnswersFocus = "geminiKey" | "openaiKey" | "anthropicKey" | "localModel";

export { isByokVendor, type ByokVendor };

/** What each Own key provider needs to draw its key row, keyed by registry vendor. */
export const KEYED_VENDORS: Record<
  ByokVendor,
  {
    id: KeyedProvider;
    api: ApiKeyApi;
    titleKey: MessageKey;
    hintKey: MessageKey;
    /** What the provider's keys start with today; named in the paste field and checked advisorily. */
    keyPrefix: string;
    focus: AnswersFocus;
  }
> = {
  GEMINI: {
    id: "gemini",
    api: GEMINI_KEY_API,
    titleKey: "settings.geminiApiKeyTitle",
    hintKey: "settings.geminiApiKeyHint",
    keyPrefix: "AIza",
    focus: "geminiKey",
  },
  OPENAI: {
    id: "openai",
    api: OPENAI_KEY_API,
    titleKey: "settings.openaiApiKeyTitle",
    hintKey: "settings.openaiApiKeyHint",
    keyPrefix: "sk-",
    focus: "openaiKey",
  },
  ANTHROPIC: {
    id: "anthropic",
    api: ANTHROPIC_KEY_API,
    titleKey: "settings.anthropicApiKeyTitle",
    hintKey: "settings.anthropicApiKeyHint",
    keyPrefix: "sk-ant-",
    focus: "anthropicKey",
  },
};

/**
 * The Own key vendor the preferences speak about: the chosen one while answers
 * run on it, else the one Own key last ran on. Undefined until Own key was
 * ever chosen.
 */
export function rememberedByokVendor(answers: AnswerPreferences): ByokVendor | undefined {
  return isByokVendor(answers.vendor) ? answers.vendor : answers.byokVendor;
}

/**
 * The vendor Own key opens on: the one chosen or last used, else the first
 * with a stored key, else Gemini.
 */
export function defaultByokVendor(
  answers: AnswerPreferences,
  hasKey: Partial<Record<KeyedProvider, boolean>>,
): ByokVendor {
  const remembered = rememberedByokVendor(answers);
  if (remembered !== undefined) return remembered;
  const withKey = (Object.keys(KEYED_VENDORS) as ByokVendor[]).find(
    (vendor) => hasKey[KEYED_VENDORS[vendor].id],
  );
  return withKey ?? "GEMINI";
}
