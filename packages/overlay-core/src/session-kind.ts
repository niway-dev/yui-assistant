/**
 * How a session is held (ADR-0088): `call` or `solo`. Its own module, free of
 * Node imports, because the renderer reads it through `@shared/types`;
 * `session-store` imports `node:fs` and must never reach the renderer bundle.
 */
export const SESSION_KINDS = ["call", "solo"] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];
export const DEFAULT_SESSION_KIND: SessionKind = "call";

export function isSessionKind(value: unknown): value is SessionKind {
  return typeof value === "string" && (SESSION_KINDS as readonly string[]).includes(value);
}

/** The kind a settings record runs with: its `kind` when valid, else `call`. Accepts `undefined`/`null`/anything. */
export function sessionKindOf(settings: { kind?: unknown } | null | undefined): SessionKind {
  const kind = settings?.kind;
  return isSessionKind(kind) ? kind : DEFAULT_SESSION_KIND;
}
