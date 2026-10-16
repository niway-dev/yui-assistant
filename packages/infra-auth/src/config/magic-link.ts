/**
 * Magic-link delivery port.
 *
 * better-auth's magic-link plugin hands us `{ email, url }`; delivering it is an
 * infrastructure concern behind this port so an email provider (e.g. Resend) can plug
 * in without touching the auth config. Until one exists, the server uses
 * `devConsoleMagicLinkSender`, which only prints the link.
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
