import { baseConfig, SESSION_EXPIRES_IN_SECONDS } from "./config/base-config";
import { getCustomSession } from "./config/functions";

export { baseConfig, getCustomSession, SESSION_EXPIRES_IN_SECONDS };
export {
  devConsoleMagicLinkSender,
  MAGIC_LINK_EXPIRES_IN_SECONDS,
  type MagicLinkMessage,
  type SendMagicLink,
} from "./config/magic-link";
export {
  APPLE_ID_ORIGIN,
  buildSocialProviders,
  type SocialProviderEnv,
} from "./config/social-providers";
