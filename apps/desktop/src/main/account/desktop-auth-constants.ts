/**
 * The desktop half of the contract with the server's `desktopSignInOptions()`. These values MUST
 * match `packages/infra-auth/src/config/desktop-auth.ts` (and the web copy in
 * `apps/web-hono/src/lib/auth/desktop-auth.ts`): a different client id is refused by the server,
 * and a different scheme never reaches the app.
 *
 * The playbook (general-knowledge `auth/desktop-browser-sign-in.md`) keeps these in
 * `packages/domain`; this repository's CLAUDE.md forbids `apps/desktop` importing that package, so
 * the desktop keeps its own copy in main. Pure constants, so tests can import them without loading
 * Electron.
 */
export const DESKTOP_CLIENT_ID = "yui-desktop";
export const DESKTOP_SCHEME = "yui";
export const DESKTOP_CALLBACK_PATH = "/auth/callback";
export const DESKTOP_COOKIE_PREFIX = "better-auth";
/** The page on the web origin that starts the browser half (`apps/web-hono/src/routes/auth.desktop.tsx`). */
export const DESKTOP_SIGN_IN_PATH = "/auth/desktop";
