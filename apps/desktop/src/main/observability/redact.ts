/**
 * The mechanical backstop behind the "logs carry structure, never content"
 * rule (ADR-0013). The convention is that call sites pass counts; this runs
 * anyway, before any sink sees a record, because a convention that depends on
 * every future call site is not a guarantee.
 *
 * Redaction is an ALLOWLIST, not a denylist. A denylist of content-ish key
 * names can never be complete — `detail`, `summary`, `message`, `response`
 * all leaked past the previous denylist. Here a string survives verbatim only
 * under a name in `SAFE_STRING_KEYS`; every other string becomes its length.
 */
import { basename } from "node:path";
import type { LogFields } from "@shared/types/log";

export const MAX_FIELD_CHARS = 200;
export const MAX_MESSAGE_CHARS = 300;
export const MAX_STACK_CHARS = 4_000;

/** Google API keys are `AIza` + 35 URL-safe characters. */
// Google (`AIza…`), OpenAI (`sk-…`, including `sk-proj-…`) and Anthropic
// (`sk-ant-api03-…`, ADR-0031) API keys. A provider error can echo part of the
// key it rejected, so the provider's raw message is not safe to log without
// this. Anthropic's keys need no pattern of their own: `-` and `_` are in the
// class, so the `sk-` branch takes the whole key, not just its prefix.
const API_KEY = /AIza[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}/g;

/**
 * The structural vocabulary this app logs. A string value is kept verbatim
 * only under one of these keys; every other string becomes its length. The
 * default is deny, so a field nobody thought about is logged as a harmless
 * count rather than as text — and a new structural field that is missing from
 * this list shows up as `<key>Chars`, which is visible and one line to fix,
 * instead of leaking silently.
 *
 * `reason` is for short, static, developer-authored strings only (e.g. "no
 * local model is ready to run yet") — never a model's own words. It is the
 * one entry here a future call site could plausibly misuse to smuggle
 * model-generated text into a log; do not pass an LLM response, or any part
 * of one, under this key.
 */
export const SAFE_STRING_KEYS: ReadonlySet<string> = new Set([
  "action",
  // Which transcription engine a run started with (ADR-0017) — one of a
  // closed set of mode strings, never free text.
  "engine",
  // `mic` or `system`, and a transcript gap's or health state's closed-set
  // name (spec 2026-10-13 transcription reliability): never free text.
  "channel",
  // A transcription health state (ADR-0035): one of a closed set.
  "state",
  "mode",
  "profileSlug",
  "reasoningMode",
  "model",
  "snapshotModel",
  "finishReason",
  "phase",
  "kind",
  "cause",
  "reason",
  "decision",
  "toolName",
  "displayId",
  "fn",
  "event",
  "appVersion",
  "platform",
  "arch",
  "electron",
  "origin",
  "surface",
  "file",
  "level",
  "sessionId",
  "askId",
  // Random hex ids like `askId`, so an explain record can be tied to the
  // answer it explains.
  "explanationId",
  "parentAskId",
  // The model a fallback moved to and the one originally requested
  // (`provider.fallback`, `provider.answered_by`): catalog ids, never text.
  "nextModel",
  "requestedModel",
  "recapId",
  "imageRef",
  // The run a provider record belongs to (`ProviderRequest.traceId`): an
  // `askId`/`explanationId`/`recapId`, never content (ADR-0034 D4).
  "traceId",
  // How a run that fell back ended (`provider.answered_by`): `done` or `error`.
  "outcome",
  // What `settings.answers.migrated` converted, e.g. `reasoningMode:gemini`:
  // a field name and a value cut to 40 characters by the domain migration.
  "migratedFrom",
]);

function redactPath(value: string, homeDir: string): string {
  return value.startsWith(homeDir) ? basename(value) : value;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scrub(value: string, homeDir: string): string {
  const withoutKeys = value.replace(API_KEY, "[redacted]");
  return withoutKeys.replace(new RegExp(`${escapeRegExp(homeDir)}[^\\s"']*`, "g"), (match) =>
    basename(match),
  );
}

/**
 * Free-text scrubbing for `err.message` / `err.stack`, the one place text
 * survives on purpose — an error with no text is not debuggable. `maxChars`
 * bounds it: default `MAX_FIELD_CHARS` for callers that don't specify one.
 */
export function redactMessage(
  message: string,
  homeDir: string,
  maxChars: number = MAX_FIELD_CHARS,
): string {
  const scrubbed = scrub(message, homeDir);
  if (scrubbed.length <= maxChars) return scrubbed;
  return `${scrubbed.slice(0, maxChars)}…`;
}

export function redactFields(
  fields: LogFields | undefined,
  homeDir: string,
): LogFields | undefined {
  if (!fields) return undefined;
  const out: LogFields = {};
  for (const [key, rawValue] of Object.entries(fields)) {
    const value = rawValue as unknown;

    // 1. Primitives that are never text pass through untouched.
    if (
      value === undefined ||
      value === null ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      out[key] = value;
      continue;
    }

    // 2. Anything smuggled through a cast that isn't a primitive at all —
    // an object or array must never reach a sink.
    if (typeof value !== "string") {
      out[key] = `[${typeof value}]`;
      continue;
    }

    // 3. An allowlisted key keeps its text, scrubbed and capped.
    if (SAFE_STRING_KEYS.has(key)) {
      let next = redactPath(value.replace(API_KEY, "[redacted]"), homeDir);
      if (next.length > MAX_FIELD_CHARS) {
        next = `${next.slice(0, MAX_FIELD_CHARS)}…`;
        out[`${key}_truncated`] = true;
      }
      out[key] = next;
      continue;
    }

    // 4. Everything else: the text is dropped, its length survives as
    // `<key>Chars`. This applies even to a key that already ends in `Chars`
    // — if a numeric value under that exact key name was also passed
    // (unlikely, but a colliding write order is possible), the number wins
    // and the string is ignored rather than overwriting it.
    const lengthKey = `${key}Chars`;
    if (!(lengthKey in out) || typeof out[lengthKey] !== "number") {
      out[lengthKey] = value.length;
    }
  }
  return out;
}
