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
export {
  AUTH_ERROR_URL,
  DESKTOP_CALLBACK_PATH,
  DESKTOP_CALLBACK_URL,
  DESKTOP_CLIENT_ID,
  DESKTOP_CODE_EXPIRES_IN_SECONDS,
  DESKTOP_SCHEME,
  DESKTOP_TRUSTED_ORIGIN,
  desktopSignInOptions,
} from "./config/desktop-auth";
