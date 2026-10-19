import { isLocalAuthUrl } from "./magic-link";

/** The only value of `EMAIL_PASSWORD_AUTH` that turns email + password sign-in on. */
export const EMAIL_PASSWORD_AUTH_ENABLED = "enabled";

/**
 * Whether better-auth's email + password sign-in is on (ADR-0058).
 *
 * Yui signs people in with Google, Apple or an emailed link. Email + password stays in the
 * config only because the server's integration tests create users with it. It is off unless
 * `EMAIL_PASSWORD_AUTH=enabled`, and that value is refused on any host that is not local: an
 * open sign-up endpoint that verifies no email would let anyone register someone else's address
 * and keep a password into that account once its owner signs in with Google.
 *
 * Throws instead of returning false on a deployed host, so a misconfigured Worker fails at
 * startup rather than quietly running with a setting someone asked for.
 */
export function emailPasswordSignInEnabled(options: {
  /** `EMAIL_PASSWORD_AUTH`. */
  flag: string | undefined;
  /** `BETTER_AUTH_URL`: the origin sign-in links point at. */
  authUrl: string | undefined;
}): boolean {
  if (options.flag !== EMAIL_PASSWORD_AUTH_ENABLED) return false;
  if (!isLocalAuthUrl(options.authUrl)) {
    throw new Error(
      "EMAIL_PASSWORD_AUTH=enabled is refused because BETTER_AUTH_URL is not a local address. " +
        "Email + password sign-in is for local integration tests only (ADR-0058).",
    );
  }
  return true;
}
