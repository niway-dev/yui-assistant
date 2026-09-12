/**
 * The renderer half of observability (spec 2026-09-12 §3.4, ADR-0013):
 * mirrors main's `log`/`logError` signature and forwards every record over
 * `window.api.log.record`, which is `ipcRenderer.send` under the hood —
 * fire-and-forget, never awaited. Redaction happens once, in main
 * (`emitForwarded`), so this module never duplicates that logic — it only
 * shapes the payload.
 */
import type { LogFields, LogLevel, LogRecord } from "@shared/types/log";

export function log(level: LogLevel, event: string, fields?: LogFields): void {
  window.api.log.record({ level, event, ...(fields ? { fields } : {}) });
}

/** Mirrors main's `logError(fn, error, fields)` convention: `fn` names the origin, the error carries the stack. */
export function logError(fn: string, error: unknown, fields?: LogFields): void {
  const isError = error instanceof Error;
  const err: LogRecord["err"] = {
    message: isError ? error.message : String(error),
    ...(isError && error.stack ? { stack: error.stack } : {}),
    ...(isError ? { name: error.name } : {}),
  };
  window.api.log.record({
    level: "error",
    event: "error",
    fields: { ...fields, fn },
    err,
  });
}

let installed = false;

/**
 * Installs `window.onerror` and `unhandledrejection` handlers once per
 * surface, so a renderer crash that never reaches an `ErrorBoundary` (an
 * error thrown outside React's render, or a rejected promise nobody
 * awaited) still reports itself instead of vanishing silently. Idempotent:
 * a second call is a no-op, so a surface's own bootstrap can call this
 * unconditionally without risking a duplicate report per real error.
 */
export function installGlobalErrorReporting(): void {
  if (installed) return;
  installed = true;

  window.addEventListener("error", (event) => {
    logError("window.onerror", event.error ?? event.message);
  });

  window.addEventListener("unhandledrejection", (event) => {
    logError("window.unhandledrejection", event.reason);
  });
}
