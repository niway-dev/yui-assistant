import { baseConfig, SESSION_EXPIRES_IN_SECONDS } from "./config/base-config";
import { getCustomSession } from "./config/functions";

export { baseConfig, getCustomSession, SESSION_EXPIRES_IN_SECONDS };
export {
  devConsoleMagicLinkSender,
  isLocalAuthUrl,
  MAGIC_LINK_EXPIRES_IN_SECONDS,
  missingEmailProviderMagicLinkSender,
  selectMagicLinkSender,
  type MagicLinkMessage,
  type SendMagicLink,
} from "./config/magic-link";
export { EMAIL_PASSWORD_AUTH_ENABLED, emailPasswordSignInEnabled } from "./config/email-password";
export { accountOptions } from "./config/account";
export {
  APPLE_ID_ORIGIN,
  buildSocialProviders,
  type SocialProviderEnv,
} from "./config/social-providers";
