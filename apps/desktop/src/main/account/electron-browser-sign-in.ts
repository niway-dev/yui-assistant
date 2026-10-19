import { electronClient } from "@better-auth/electron/client";
import { createAuthClient } from "better-auth/client";
import { createBrowserSignIn, type BrowserSignIn, type PluginClient } from "./browser-sign-in";
import {
  DESKTOP_CALLBACK_PATH,
  DESKTOP_CLIENT_ID,
  DESKTOP_COOKIE_PREFIX,
  DESKTOP_SCHEME,
  DESKTOP_SIGN_IN_PATH,
} from "./desktop-auth-constants";

/**
 * The real client: `@better-auth/electron`'s `electronClient()` on a Better Auth client pointed at the
 * web origin (which proxies `/api/auth/*`, ADR-0055). The plugin's `setupMain` and `setupRenderer`
 * are deliberately never used: `setupMain` would take the single-instance lock a second time,
 * register its own `second-instance` and `open-url` handlers, rewrite CSP and expose IPC bridges, and
 * `setupRenderer` would hand the renderer the token. The app keeps its own lock, its own deep-link
 * router and its own typed IPC.
 */
export function createElectronBrowserSignIn(webOrigin: string): BrowserSignIn {
  const memory = new Map<string, unknown>();
  // The plugin reads its storage synchronously, so this is a plain map (a Promise would read as empty).
  const storage = {
    getItem: (name) => memory.get(name) ?? null,
    setItem: (name, value) => {
      memory.set(name, value);
    },
  };
  const client = createAuthClient({
    baseURL: webOrigin,
    plugins: [
      electronClient({
        signInURL: `${webOrigin}${DESKTOP_SIGN_IN_PATH}`,
        clientID: DESKTOP_CLIENT_ID,
        protocol: { scheme: DESKTOP_SCHEME },
        callbackPath: DESKTOP_CALLBACK_PATH,
        cookiePrefix: DESKTOP_COOKIE_PREFIX,
        storage,
        userImageProxy: { enabled: false },
        disableCache: true,
      }),
    ],
  });
  return createBrowserSignIn(client as unknown as PluginClient, { clear: () => memory.clear() });
}
