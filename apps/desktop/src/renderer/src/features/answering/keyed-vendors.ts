import type { MessageKey } from "@invisible-assistant/i18n";
import type { AnswerPreferences, AnswerVendor } from "@shared/types";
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

export type ByokVendor = Extract<AnswerVendor, "GEMINI" | "OPENAI" | "ANTHROPIC">;

/** What each Own key provider needs to draw its key row, keyed by registry vendor. */
export const KEYED_VENDORS: Record<
  ByokVendor,
  {
    id: KeyedProvider;
    api: ApiKeyApi;
    titleKey: MessageKey;
    hintKey: MessageKey;
    focus: AnswersFocus;
  }
> = {
  GEMINI: {
    id: "gemini",
    api: GEMINI_KEY_API,
    titleKey: "settings.geminiApiKeyTitle",
    hintKey: "settings.geminiApiKeyHint",
    focus: "geminiKey",
  },
  OPENAI: {
    id: "openai",
    api: OPENAI_KEY_API,
    titleKey: "settings.openaiApiKeyTitle",
    hintKey: "settings.openaiApiKeyHint",
    focus: "openaiKey",
  },
  ANTHROPIC: {
    id: "anthropic",
    api: ANTHROPIC_KEY_API,
    titleKey: "settings.anthropicApiKeyTitle",
    hintKey: "settings.anthropicApiKeyHint",
    focus: "anthropicKey",
  },
};

export function isByokVendor(vendor: AnswerVendor): vendor is ByokVendor {
  return vendor in KEYED_VENDORS;
}

/**
 * The vendor Own key opens on: the one already chosen, else the first with a
 * stored key, else Gemini.
 */
export function defaultByokVendor(
  answers: AnswerPreferences,
  hasKey: Partial<Record<KeyedProvider, boolean>>,
): ByokVendor {
  if (isByokVendor(answers.vendor)) return answers.vendor;
  const withKey = (Object.keys(KEYED_VENDORS) as ByokVendor[]).find(
    (vendor) => hasKey[KEYED_VENDORS[vendor].id],
  );
  return withKey ?? "GEMINI";
}
