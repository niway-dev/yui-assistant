import type { AuthSession } from "./types";

/**
 * Reads the API's `GET /api/auth/get-session` answer. A 200 is the truth: the session, or `null`
 * when there is none. Anything else means the check itself failed (a 5xx, a rate limit), so it
 * throws instead of reporting "signed out": a hiccup must never send a signed-in person to /login.
 */
export async function readSessionResponse(response: Response): Promise<AuthSession | null> {
  if (!response.ok) {
    throw new Error(`Session check failed with status ${response.status}`);
  }
  return (await response.json()) as AuthSession | null;
}

/**
 * The cookies Better Auth set on that answer, ready to pass on to the browser. It renews the
 * session cookie (at most daily, `updateAge`) and its 10-minute cookie cache there; dropping them
 * leaves the browser with the cookie from sign-in, which expires 30 days later however active the
 * person is. The `Domain` attribute is stripped, as the `/api/auth/*` proxy does, so each cookie
 * belongs to the web origin.
 */
export function browserSetCookies(response: Response): string[] {
  return response.headers.getSetCookie().map((cookie) => cookie.replace(/;\s*domain=[^;]*/gi, ""));
}
