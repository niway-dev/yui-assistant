/**
 * Accepts a post-sign-in destination only when it is a same-origin path.
 *
 * Rejects absolute URLs (`https://evil.test`), protocol-relative URLs
 * (`//evil.test`), backslash variants some browsers treat as slashes
 * (`/\evil.test`), and anything containing control characters. Returns
 * `undefined` for anything unsafe so the caller falls back to its default.
 */
export function safeNext(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return undefined;
  if (!value.startsWith("/")) return undefined;
  if (value.startsWith("//") || value.startsWith("/\\")) return undefined;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return undefined;
  return value;
}
