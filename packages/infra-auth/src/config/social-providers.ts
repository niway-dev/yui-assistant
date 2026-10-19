import type { BetterAuthOptions } from "better-auth";

/** Optional OAuth credentials. A provider is enabled only when all of its required vars exist. */
export type SocialProviderEnv = {
  GOOGLE_CLIENT_ID?: string | undefined;
  GOOGLE_CLIENT_SECRET?: string | undefined;
  GITHUB_CLIENT_ID?: string | undefined;
  GITHUB_CLIENT_SECRET?: string | undefined;
  APPLE_CLIENT_ID?: string | undefined;
  APPLE_CLIENT_SECRET?: string | undefined;
  APPLE_APP_BUNDLE_IDENTIFIER?: string | undefined;
};

/** Apple posts its callback from this origin, so it must be trusted when Apple is on. */
export const APPLE_ID_ORIGIN = "https://appleid.apple.com";

/**
 * Registers each social provider whose credentials are both set, so the API boots in development
 * and CI without any of them. There is no separate feature flag: the env decides (ADR-0046).
 */
export function buildSocialProviders(
  env: SocialProviderEnv,
): NonNullable<BetterAuthOptions["socialProviders"]> {
  const providers: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      // People with a work and a personal Google account choose one on every sign-in instead of
      // being signed in silently with whichever one the browser had open.
      prompt: "select_account",
      // Yui only uses the redirect flow. Closing `POST /sign-in/social` with an `idToken` removes
      // a second way into sign-in and implicit account linking that nothing here exercises.
      disableIdTokenSignIn: true,
      // Default scopes: openid, email, profile. No other Google API is called.
    };
  }
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    // ADR-0054 §3. Default scopes `read:user` and `user:email`. GitHub has no id token, so there is
    // no id-token sign-in path to close.
    providers.github = {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
    };
  }
  if (env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET) {
    providers.apple = {
      clientId: env.APPLE_CLIENT_ID,
      clientSecret: env.APPLE_CLIENT_SECRET,
      ...(env.APPLE_APP_BUNDLE_IDENTIFIER
        ? { appBundleIdentifier: env.APPLE_APP_BUNDLE_IDENTIFIER }
        : {}),
    };
  }
  return providers;
}
