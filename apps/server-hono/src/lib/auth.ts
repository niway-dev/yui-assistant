import {
  APPLE_ID_ORIGIN,
  baseConfig,
  buildSocialProviders,
  devConsoleMagicLinkSender,
  getCustomSession,
  MAGIC_LINK_EXPIRES_IN_SECONDS,
  type SendMagicLink,
} from "@invisible-assistant/infra-auth";
import { betterAuth } from "better-auth";
import { customSession, magicLink } from "better-auth/plugins";
import { env } from "../env";

// No email provider yet: the link is printed to the server console (dev only).
// Swap this for a real sender (e.g. Resend) before deploying — see ADR-0046.
const sendMagicLink: SendMagicLink = devConsoleMagicLinkSender;

const socialProviders = buildSocialProviders(env);

export const auth = betterAuth({
  ...baseConfig,
  socialProviders,
  trustedOrigins: [...env.CORS_ORIGIN, ...(socialProviders.apple ? [APPLE_ID_ORIGIN] : [])],
  plugins: [
    ...(baseConfig.plugins ?? []),
    magicLink({
      expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
      sendMagicLink: ({ email, url }) => sendMagicLink({ email, url }),
    }),
    customSession(getCustomSession, baseConfig),
  ],
});
