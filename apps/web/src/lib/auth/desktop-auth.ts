/**
 * The web half of the desktop sign-in (ADR-0059): what `/auth/desktop` accepts from the Yui app,
 * and the value it hands back.
 *
 * `DESKTOP_CLIENT_ID` and `DESKTOP_SCHEME` are copies of the constants in
 * `packages/infra-auth/src/config/desktop-auth.ts`. This app does not import `infra-auth`
 * (that would pull the database client into the browser bundle), so the two MUST match.
 */
export const DESKTOP_CLIENT_ID = "yui-desktop";
export const DESKTOP_SCHEME = "yui";
export const DESKTOP_CALLBACK_PATH = "/auth/callback";

/** Better Auth's default cookie prefix; `electronProxyClient` names its cookie `<prefix>.<clientID>`. */
export const DESKTOP_COOKIE_PREFIX = "better-auth";

/** The readable cookie the server sets once a sign-in carried the app's query. */
export const DESKTOP_COOKIE_NAME = `${DESKTOP_COOKIE_PREFIX}.${DESKTOP_CLIENT_ID}`;

/** `/auth/desktop`, the page the app opens in the browser. */
export const DESKTOP_AUTH_PATH = "/auth/desktop";

/** `/auth/desktop/done`, where every sign-in lands and hands the code to the app. */
export const DESKTOP_DONE_PATH = "/auth/desktop/done";

/** The three values the app puts on the URL (`requestAuth` in `@better-auth/electron`). */
export type DesktopQuery = {
  client_id: string;
  state: string;
  code_challenge: string;
};

// The app generates a 16-character alphanumeric state and a 43-character base64url S256 challenge.
// The plugin itself only requires them to be non-empty; the page is stricter so that a hand-typed
// or truncated link is explained instead of silently producing a code the app can never use.
const STATE_RE = /^[A-Za-z0-9_-]{8,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

/** The query when it is one the Yui app could have produced, else `null`. */
export function parseDesktopQuery(search: Record<string, unknown>): DesktopQuery | null {
  const { client_id, state, code_challenge } = search;
  if (client_id !== DESKTOP_CLIENT_ID) return null;
  if (typeof state !== "string" || !STATE_RE.test(state)) return null;
  if (typeof code_challenge !== "string" || !CHALLENGE_RE.test(code_challenge)) return null;
  return { client_id, state, code_challenge };
}

function queryString(query: DesktopQuery): string {
  return new URLSearchParams({
    client_id: query.client_id,
    state: query.state,
    code_challenge: query.code_challenge,
  }).toString();
}

/** `/auth/desktop?client_id=…`: where a failed sign-in comes back to, so a retry keeps the query. */
export function desktopAuthPath(query: DesktopQuery): string {
  return `${DESKTOP_AUTH_PATH}?${queryString(query)}`;
}

/** `/auth/desktop/done?client_id=…`: where a successful sign-in lands. */
export function desktopDonePath(query: DesktopQuery): string {
  return `${DESKTOP_DONE_PATH}?${queryString(query)}`;
}

/**
 * The envelope's contents, or `null` when `code` is not one (what the app's client does first).
 *
 * The value the Yui app accepts is the plugin's own cookie value, `base64url(JSON{ identifier,
 * state })`, not the bare 32-character `electron_authorization_code`: the 1.7.11 client decodes
 * this envelope to find the state (and with it the PKCE verifier), so a bare code fails with "Code
 * verifier not found". The page never builds it; it only reads the cookie.
 */
export function decodeDesktopCode(code: string): { identifier: string; state: string } | null {
  try {
    const base64 = decodeURIComponent(code).replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      identifier?: unknown;
      state?: unknown;
    };
    return typeof parsed.identifier === "string" && typeof parsed.state === "string"
      ? { identifier: parsed.identifier, state: parsed.state }
      : null;
  } catch {
    return null;
  }
}

/** `yui://auth/callback#token=<code>`: the link the app registers for, as `ensureElectronRedirect` builds it. */
export function desktopCallbackUrl(code: string): string {
  return `${DESKTOP_SCHEME}:/${DESKTOP_CALLBACK_PATH}#token=${code}`;
}

type DesktopSearch = Partial<DesktopQuery> & { error?: string };

/**
 * Keeps the app's three query values as plain strings (anything longer than a sane URL is
 * dropped) so the component can decide whether they are usable; `?error=` is the code
 * better-auth appends when a sign-in that started here fails, used only as a message lookup key.
 */
export function validateDesktopSearch(search: Record<string, unknown>): DesktopSearch {
  const text = (value: unknown, max: number): string | undefined =>
    typeof value === "string" && value.length > 0 && value.length <= max ? value : undefined;
  const client_id = text(search.client_id, 64);
  const state = text(search.state, 256);
  const code_challenge = text(search.code_challenge, 256);
  const error = text(search.error, 64);
  return {
    ...(client_id ? { client_id } : {}),
    ...(state ? { state } : {}),
    ...(code_challenge ? { code_challenge } : {}),
    ...(error ? { error } : {}),
  };
}
