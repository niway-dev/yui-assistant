import { electronProxyClient } from "@better-auth/electron/proxy";
import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import {
  DESKTOP_CALLBACK_PATH,
  DESKTOP_CLIENT_ID,
  DESKTOP_COOKIE_PREFIX,
  DESKTOP_SCHEME,
} from "./desktop-auth";

export const authClient = createAuthClient({
  plugins: [
    convexClient(),
    magicLinkClient(),
    // Used by `/auth/desktop*` only (ADR-0059): hands a signed-in browser's authorization to the
    // Yui app. The code travels in the `<cookiePrefix>.<clientID>` cookie. `clientID` and the
    // scheme must match the server's electron plugin.
    electronProxyClient({
      protocol: { scheme: DESKTOP_SCHEME },
      clientID: DESKTOP_CLIENT_ID,
      cookiePrefix: DESKTOP_COOKIE_PREFIX,
      callbackPath: DESKTOP_CALLBACK_PATH,
    }),
  ],
  fetchOptions: {
    credentials: "include",
  },
});
