/**
 * Test helper: builds the value `@better-auth/electron`'s server writes into the
 * `better-auth.yui-desktop` cookie, `base64url(JSON{ identifier, state })`, padded like the
 * plugin's own. Production code never builds it (it only reads the cookie), so it lives with the
 * tests that need to plant a cookie.
 */
export function cookieValue(identifier: string, state: string): string {
  return Buffer.from(JSON.stringify({ identifier, state }))
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}
