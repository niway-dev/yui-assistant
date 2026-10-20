import {
  APPLE_ID_ORIGIN,
  baseConfig,
  buildSocialProviders,
  desktopSignInOptions,
  emailPasswordSignInEnabled,
  getCustomSession,
  MAGIC_LINK_EXPIRES_IN_SECONDS,
  selectMagicLinkSender,
} from "@invisible-assistant/infra-auth";
import {
  createSignInLinkSender,
  EmailService,
  ResendEmailProvider,
} from "@invisible-assistant/infra-email";
import { betterAuth } from "better-auth";
import { customSession, magicLink } from "better-auth/plugins";
import { env } from "../env";

// ADR-0056: with a Resend key and sender the link is emailed; without them a local host prints it
// to the console and any other host refuses to send (the link is never logged).
const sendMagicLink = selectMagicLinkSender({
  authUrl: env.BETTER_AUTH_URL,
  emailSender:
    env.RESEND_API_KEY && env.AUTH_EMAIL_FROM
      ? createSignInLinkSender(
          new EmailService(new ResendEmailProvider(env.RESEND_API_KEY), env.AUTH_EMAIL_FROM),
          MAGIC_LINK_EXPIRES_IN_SECONDS / 60,
        )
      : undefined,
});

const socialProviders = buildSocialProviders(env);
const desktop = desktopSignInOptions();

export const auth = betterAuth({
  ...baseConfig,
  // The web origin, not this API's: the web Worker proxies /api/auth/*, so the OAuth redirect URI
  // and the state cookie must belong to the origin the browser is on. better-auth would also find
  // it in `process.env` (wrangler.jsonc sets `nodejs_compat_populate_process_env`), but passing it
  // keeps that from depending on a compatibility flag. Unset: better-auth infers it per request.
  baseURL: env.BETTER_AUTH_URL,
  // ADR-0058: off unless EMAIL_PASSWORD_AUTH=enabled on a local host (integration tests).
  emailAndPassword: {
    ...baseConfig.emailAndPassword,
    enabled: emailPasswordSignInEnabled({
      flag: env.EMAIL_PASSWORD_AUTH,
      authUrl: env.BETTER_AUTH_URL,
    }),
  },
  socialProviders,
  // `yui:/` is the Origin the desktop app's requests carry (ADR-0059).
  trustedOrigins: [
    ...env.CORS_ORIGIN,
    ...(socialProviders.apple ? [APPLE_ID_ORIGIN] : []),
    ...desktop.trustedOrigins,
  ],
  // OAuth state errors land on /login instead of Better Auth's default error page.
  onAPIError: desktop.onAPIError,
  plugins: [
    ...(baseConfig.plugins ?? []),
    // The electron plugin (code + PKCE exchange) and bearer(), which turns the desktop's
    // `Authorization: Bearer <session token>` into a session for /api/auth/* and /api/v1/*.
    ...desktop.plugins,
    magicLink({
      expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
      sendMagicLink: ({ email, url }) => sendMagicLink({ email, url }),
    }),
    customSession(getCustomSession, baseConfig),
  ],
});
