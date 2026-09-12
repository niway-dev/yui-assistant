/**
 * The mechanical backstop behind the "logs carry structure, never content"
 * rule (ADR-0013). The convention is that call sites pass counts; this runs
 * anyway, before any sink sees a record, because a convention that depends on
 * every future call site is not a guarantee.
 */
import { basename } from "node:path";
import type { LogFields } from "@shared/types/log";

export const MAX_FIELD_CHARS = 200;

/** A key whose value is prose rather than structure. Its text is replaced by its length. */
const CONTENT_KEY = /question|answer|text|transcript|prompt|instruction|content|note|body|caption/i;
/** Google API keys are `AIza` + 35 URL-safe characters. */
const API_KEY = /AIza[0-9A-Za-z_-]{10,}/g;

function redactPath(value: string, homeDir: string): string {
  return value.startsWith(homeDir) ? basename(value) : value;
}

export function redactMessage(message: string, homeDir: string): string {
  const withoutKeys = message.replace(API_KEY, "[redacted]");
  return withoutKeys.replace(new RegExp(`${escapeRegExp(homeDir)}[^\\s"']*`, "g"), (match) =>
    basename(match),
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactFields(
  fields: LogFields | undefined,
  homeDir: string,
): LogFields | undefined {
  if (!fields) return undefined;
  const out: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === "string" && CONTENT_KEY.test(key) && !key.endsWith("Chars")) {
      out[`${key}Chars`] = value.length;
      continue;
    }
    if (typeof value !== "string") {
      out[key] = value;
      continue;
    }
    let next = redactPath(value.replace(API_KEY, "[redacted]"), homeDir);
    if (next.length > MAX_FIELD_CHARS) {
      next = `${next.slice(0, MAX_FIELD_CHARS)}…`;
      out[`${key}_truncated`] = true;
    }
    out[key] = next;
  }
  return out;
}
