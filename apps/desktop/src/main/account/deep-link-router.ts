import { DESKTOP_CALLBACK_PATH, DESKTOP_SCHEME } from "./desktop-auth-constants";

/**
 * The code in `yui:/auth/callback#token=<value>` or `yui://auth/callback#token=<value>`
 * (the second parses `auth` as the host), or `null` for anything else: another path of the
 * scheme (`yui://billing/refresh` is reserved for billing and deliberately inert), a missing or
 * empty token, the token in the query, a different scheme, or text that is not a URL.
 * The value is handed on untouched: the sign-in client decodes it.
 */
export function parseAuthCallback(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${DESKTOP_SCHEME}:`) return null;
  const path = url.hostname ? `/${url.hostname}${url.pathname}` : url.pathname;
  if (path !== DESKTOP_CALLBACK_PATH) return null;
  if (!url.hash.startsWith("#token=")) return null;
  const value = url.hash.slice("#token=".length);
  return value.length > 0 ? value : null;
}

/**
 * The first `yui:` link among a launch's arguments, skipping flags and the executable
 * (Windows and Linux deliver the link as an argument, a cold start included).
 */
export function findDeepLink(argv: readonly string[]): string | null {
  return argv.find((arg) => arg.startsWith(`${DESKTOP_SCHEME}:`)) ?? null;
}

export interface DeepLinkHandlers {
  /** A `yui://auth/callback` link arrived carrying `code`: bring the app forward and exchange it. */
  onSignInCode(code: string): void;
  /** Any other `yui:` link: inert on purpose. Receives nothing, because the link may carry a code. */
  onIgnored?(): void;
}

export interface DeepLinkRouter {
  /** Offers a link (macOS `open-url`, including a cold start by link, which fires before `ready`). */
  receive(url: string): void;
  /** Offers the link in a launch's arguments, if any (Windows/Linux cold start, `second-instance`). */
  receiveArgv(argv: readonly string[]): void;
  /** The app is ready: dispatches every link queued so far, in order, and everything after at once. */
  start(): void;
}

/**
 * Pure and string-testable. Links that arrive before the app is ready are queued, then dispatched on
 * `start()`. It never logs and never exposes a URL: a callback URL carries a sign-in code.
 */
export function createDeepLinkRouter(handlers: DeepLinkHandlers): DeepLinkRouter {
  const queue: string[] = [];
  let started = false;

  const dispatch = (url: string): void => {
    const code = parseAuthCallback(url);
    if (code !== null) handlers.onSignInCode(code);
    else handlers.onIgnored?.();
  };

  const router: DeepLinkRouter = {
    receive(url) {
      if (!url.startsWith(`${DESKTOP_SCHEME}:`)) return;
      if (started) dispatch(url);
      else queue.push(url);
    },
    receiveArgv(argv) {
      const link = findDeepLink(argv);
      if (link !== null) router.receive(link);
    },
    start() {
      started = true;
      for (const url of queue.splice(0)) dispatch(url);
    },
  };
  return router;
}
