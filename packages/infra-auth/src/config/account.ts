import type { BetterAuthOptions } from "better-auth";

/**
 * better-auth's `account` options for Yui.
 *
 * - `encryptOAuthTokens`: the access and refresh tokens a provider returns are encrypted with the
 *   auth secret before they are stored. Yui calls no provider API with them, but a leaked database
 *   should not hand anyone a working token. better-auth stores the `id_token` as received.
 * - Account linking keeps better-auth's defaults. A provider sign-in joins an existing user with
 *   the same email only when the provider reports that email verified **and** the local user is
 *   already verified (`requireLocalEmailVerified`, default `true` since 1.7). Every way to create a
 *   Yui account (Google, GitHub, Apple, the emailed link) proves the address, and email + password
 *   is off (ADR-0058), so no unverified claim on an address exists and no extra guard is needed.
 *   No provider is listed in `trustedProviders`: each one's verified-email flag is required.
 */
export const accountOptions = {
  encryptOAuthTokens: true,
} satisfies NonNullable<BetterAuthOptions["account"]>;
