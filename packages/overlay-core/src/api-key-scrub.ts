/**
 * Removes API key fragments from free text. Google keys are `AIza` + URL-safe
 * characters; OpenAI (`sk-…`, `sk-proj-…`) and Anthropic (`sk-ant-api03-…`,
 * ADR-0031) keys all start with `sk-`, and `-` and `_` are in the class, so
 * the `sk-` branch takes the whole key, not just its head.
 *
 * A vendor's error text can echo part of the key it rejected (OpenAI's 401
 * names the prefix and the last four characters), so the raw message is not
 * safe to keep anywhere a person or a log can read it back: the log scrubber
 * in `apps/desktop` (`observability/redact.ts`), the digest's recorded
 * `lastError` and the key Test result all run it through this first.
 */
export const API_KEY_PATTERN = /AIza[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}/g;

export const REDACTED_KEY = "[redacted]";

export function scrubApiKeys(text: string): string {
  return text.replace(API_KEY_PATTERN, REDACTED_KEY);
}
