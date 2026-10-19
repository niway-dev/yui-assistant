/**
 * Magic-link delivery port.
 *
 * better-auth's magic-link plugin hands us `{ email, url }`; delivering it is an
 * infrastructure concern behind this port so an email provider (Resend, see ADR-0056) plugs
 * in without touching the auth config. `selectMagicLinkSender` picks the sender per
 * environment; `devConsoleMagicLinkSender` only prints the link and is local-only.
 */
export type MagicLinkMessage = { email: string; url: string };

export type SendMagicLink = (message: MagicLinkMessage) => Promise<void>;

/** "No password" links are valid for 15 minutes. */
export const MAGIC_LINK_EXPIRES_IN_SECONDS = 15 * 60;

/**
 * DEV ONLY — prints the sign-in link to the server console instead of emailing it.
 * Anyone who can read the Worker's logs can sign in as that user, so this must be
 * replaced by a real email sender before the site is deployed. See ADR-0046.
 */
export const devConsoleMagicLinkSender: SendMagicLink = async ({ email, url }) => {
  console.info(`[auth] DEV magic link for ${email} (no email provider configured): ${url}`);
};

/**
 * Sender used when no email provider is configured on a deployed host. It refuses to send, so
 * sign-in returns an error instead of writing a working sign-in link to the Worker logs. The link
 * is deliberately not part of the error.
 */
export const missingEmailProviderMagicLinkSender: SendMagicLink = async () => {
  throw new Error(
    "Cannot send the sign-in email: RESEND_API_KEY and AUTH_EMAIL_FROM are not both set, and " +
      "BETTER_AUTH_URL is not a local address. The sign-in link was not logged.",
  );
};

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True when the auth URL is unset or points at this machine; false for anything else. */
export function isLocalAuthUrl(authUrl: string | undefined): boolean {
  if (!authUrl) return true;
  try {
    return LOCAL_HOSTNAMES.has(new URL(authUrl).hostname);
  } catch {
    // An unparseable URL is not provably local, so treat it as deployed.
    return false;
  }
}

/**
 * Picks the magic-link sender for this environment.
 *
 * - A real email sender (built by the caller when the provider is configured) always wins.
 * - Without one, local development keeps printing the link to the console.
 * - Without one on any other host, sending fails and the link is never logged.
 */
export function selectMagicLinkSender(options: {
  /** The real email sender, or undefined when the provider is not configured. */
  emailSender: SendMagicLink | undefined;
  /** `BETTER_AUTH_URL`: the origin the sign-in links point at. */
  authUrl: string | undefined;
}): SendMagicLink {
  if (options.emailSender) return options.emailSender;
  if (isLocalAuthUrl(options.authUrl)) return devConsoleMagicLinkSender;
  return missingEmailProviderMagicLinkSender;
}
