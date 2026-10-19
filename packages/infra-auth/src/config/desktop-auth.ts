import { electron } from "@better-auth/electron";
import type { BetterAuthOptions } from "better-auth";
import { bearer } from "better-auth/plugins";

/**
 * Desktop sign-in through the browser (ADR-0059, ADR-0051).
 *
 * These constants are the server half of a contract with the desktop app. The desktop app keeps
 * its own copy, because it cannot import `infra-*` packages (ADR-0001), so the two MUST match:
 * a different client id is refused by the server, and a different scheme never reaches the app.
 * Changing a value here means changing it in `apps/desktop` in the same release.
 */

/** Identifies the Yui desktop app to the plugin (`client_id` on `/auth/desktop`). */
export const DESKTOP_CLIENT_ID = "yui-desktop";

/** The custom URL scheme macOS routes to the Yui app. */
export const DESKTOP_SCHEME = "yui";

/** Where the browser sends the single-use code (`<scheme>://auth/callback#token=...`). */
export const DESKTOP_CALLBACK_PATH = "/auth/callback";
export const DESKTOP_CALLBACK_URL = `${DESKTOP_SCHEME}:/${DESKTOP_CALLBACK_PATH}`;

/**
 * The `Origin` the desktop's requests carry. `@better-auth/electron` sends `<scheme>:/` (a bare
 * scheme with one slash), not `<scheme>://`, so this exact string must be a trusted origin.
 */
export const DESKTOP_TRUSTED_ORIGIN = `${DESKTOP_SCHEME}:/`;

/** How long the single-use code lives. The plugin's own default; pinned here so a bump is visible. */
export const DESKTOP_CODE_EXPIRES_IN_SECONDS = 300;

/**
 * Where Better Auth sends an OAuth error that has no `errorCallbackURL` of its own (a bad or
 * reused `state`, a missing code). `/login` shows a generic message for codes it does not know.
 */
export const AUTH_ERROR_URL = "/login";

/**
 * The server options the desktop flow needs, spread into the `betterAuth()` call by the API and
 * by the flow test, so the test exercises exactly what production registers.
 *
 * - `electron()` issues the single-use code and exchanges it for a new session.
 * - `bearer({ requireSignature: true })` lets the desktop call the API with
 *   `Authorization: Bearer <signed session token>` (the exchange's `set-auth-token` header); the
 *   electron plugin on its own only reads cookies, and an unsigned token is refused.
 */
export function desktopSignInOptions(): {
  plugins: NonNullable<BetterAuthOptions["plugins"]>;
  trustedOrigins: string[];
  onAPIError: NonNullable<BetterAuthOptions["onAPIError"]>;
} {
  return {
    plugins: [
      electron({
        clientID: DESKTOP_CLIENT_ID,
        codeExpiresIn: DESKTOP_CODE_EXPIRES_IN_SECONDS,
      }),
      // Signed tokens only: the exchange's `set-auth-token` header is the signed form, and a bare
      // session token (a database id leaked from a log, say) is refused instead of accepted.
      bearer({ requireSignature: true }),
    ],
    trustedOrigins: [DESKTOP_TRUSTED_ORIGIN],
    onAPIError: { errorURL: AUTH_ERROR_URL },
  };
}
