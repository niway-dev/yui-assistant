/**
 * Magic-link delivery, preserving ADR-0056: with Resend configured the link is emailed; without
 * it a local host prints the link to the console and any other host refuses to send, so the link
 * is never logged on a deployed host.
 */
import {
  createSignInLinkSender,
  EmailService,
  ResendEmailProvider,
} from "@invisible-assistant/infra-email";

export type MagicLinkMessage = { email: string; url: string };

export type SendMagicLink = (message: MagicLinkMessage) => Promise<void>;

/** "No password" links are valid for 15 minutes. */
export const MAGIC_LINK_EXPIRES_IN_SECONDS = 15 * 60;

/** DEV ONLY: prints the sign-in link to the server console instead of emailing it. */
export const devConsoleMagicLinkSender: SendMagicLink = async ({ email, url }) => {
  console.info(`[auth] DEV magic link for ${email} (no email provider configured): ${url}`);
};

/**
 * Sender used when no email provider is configured on a deployed host. It refuses to send, so
 * sign-in returns an error instead of writing a working sign-in link to the logs. The link is
 * deliberately not part of the error.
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

export function selectMagicLinkSender(options: {
  emailSender: SendMagicLink | undefined;
  authUrl: string | undefined;
}): SendMagicLink {
  if (options.emailSender) return options.emailSender;
  if (isLocalAuthUrl(options.authUrl)) return devConsoleMagicLinkSender;
  return missingEmailProviderMagicLinkSender;
}

export function createMagicLinkSender(env: {
  betterAuthUrl: string;
  email: { apiKey: string; from: string } | null;
}): SendMagicLink {
  const emailSender = env.email
    ? createSignInLinkSender(
        new EmailService(new ResendEmailProvider(env.email.apiKey), env.email.from),
        MAGIC_LINK_EXPIRES_IN_SECONDS / 60,
      )
    : undefined;
  return selectMagicLinkSender({ emailSender, authUrl: env.betterAuthUrl });
}
