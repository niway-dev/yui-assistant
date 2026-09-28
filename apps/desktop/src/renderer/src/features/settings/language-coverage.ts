import type { MessageKey } from "@invisible-assistant/i18n";
import { languageCoverage, type TranscriptionOption } from "@shared/types";

/**
 * Just enough of `useTranslations()`'s result to build a phrase. Structural on
 * purpose: `ReturnType<typeof useTranslations>` picks the namespace-scoped
 * overload, which rejects the dotted keys every call site here uses.
 */
type Translate = (key: MessageKey, values?: Record<string, string>) => string;

/**
 * The three messages a surface needs to state language coverage. Home and
 * Settings word them in their own namespaces, so the keys are the caller's;
 * the *choice* of which one applies is not, and lives in `languageCoverage`.
 */
export interface CoverageKeys {
  /** A model whose card claims every language. */
  all: MessageKey;
  /** A short list, spelled out. */
  list: MessageKey;
  /** Too many tags to read — the count instead. */
  count: MessageKey;
}

/**
 * An option's language coverage as one phrase, so the same model cannot read
 * as "25 languages" on Home and a 25-tag list in Settings.
 */
export function describeCoverage(
  option: TranscriptionOption,
  t: Translate,
  keys: CoverageKeys,
): string {
  const coverage = languageCoverage(option);
  if (coverage.kind === "all") return t(keys.all);
  if (coverage.kind === "count") return t(keys.count, { count: String(coverage.count) });
  return t(keys.list, { languages: coverage.languages.join(", ") });
}
