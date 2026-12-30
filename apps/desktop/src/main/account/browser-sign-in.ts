export type SignInFailureKind =
  /** The value is not a code, or the server refused it (4xx): expired, already used, or a wrong value. */
  | "invalid-code"
  /** This run holds no PKCE verifier for the code's state: the sign-in was not started by this app run. */
  | "not-started-here"
  /** The server could not be reached. */
  | "offline"
  | "unknown";

export type ExchangeResult =
  | {
      ok: true;
      token: string;
      /** `id` is Better Auth's `user.id` when the plugin returned it; main keeps it out of `AccountUser`. */
      user: { email: string; name: string | null; id?: string };
    }
  | { ok: false; kind: SignInFailureKind };

/** The two steps of the browser sign-in. The account adapter depends on this, never on the plugin. */
export interface BrowserSignIn {
  /** Makes a PKCE verifier and a state, keeps them, and opens the web sign-in page in the default browser. */
  begin(): Promise<void>;
  /**
   * Exchanges the value the browser page shows (or the deep link carries) for this Mac's own
   * session. Never throws: every failure is a `kind`. The PKCE verifier is dropped by the first
   * attempt that reaches the plugin, even a failed one, so a failed code is never retried.
   */
  exchange(code: string): Promise<ExchangeResult>;
}

/** The slice of `@better-auth/electron`'s client this wrapper uses; a fake stands in for it in tests. */
export interface PluginClient {
  requestAuth(): Promise<unknown>;
  authenticate(input: {
    token: string;
    fetchOptions?: { onSuccess?: (context: { response: Response }) => unknown };
  }): Promise<{
    data: { token?: string; user?: { id?: string; email?: string; name?: string | null } } | null;
    error: { status?: number } | null;
  }>;
}

/**
 * Wraps the plugin client. The plugin keeps its own cookie jar in `storage`; this wrapper clears it
 * after every exchange, so the only persistent copy of a session is the account adapter's
 * `SessionStore`. The session token returned is the SIGNED one from `set-auth-token` (the server runs
 * `bearer({ requireSignature: true })`, so the raw token in the response body is not accepted).
 */
export function createBrowserSignIn(client: PluginClient, jar: { clear(): void }): BrowserSignIn {
  return {
    async begin() {
      await client.requestAuth();
    },
    async exchange(code) {
      // Anything that is not `{ identifier, state }` can never be exchanged: say so without a request.
      if (decodeCode(code) === null) return { ok: false, kind: "invalid-code" };
      const captured: { token: string | null } = { token: null };
      try {
        const result = await client.authenticate({
          token: code,
          fetchOptions: {
            onSuccess: (context) => {
              captured.token = signedTokenFrom(context.response.headers);
            },
          },
        });
        if (result.error !== null) return { ok: false, kind: kindForStatus(result.error.status) };
        const email = result.data?.user?.email;
        if (typeof email !== "string" || captured.token === null)
          return { ok: false, kind: "unknown" };
        const name = result.data?.user?.name;
        const id = result.data?.user?.id;
        return {
          ok: true,
          token: captured.token,
          user: {
            email,
            name: typeof name === "string" && name.length > 0 ? name : null,
            ...(typeof id === "string" && id.length > 0 ? { id } : {}),
          },
        };
      } catch (error) {
        return { ok: false, kind: kindForThrown(error) };
      } finally {
        jar.clear();
      }
    },
  };
}

/** `base64url(JSON{ identifier, state })`, which is what the browser page shows and the deep link carries. */
function decodeCode(code: string): { identifier: string; state: string } | null {
  try {
    const text = Buffer.from(decodeURIComponent(code), "base64url").toString("utf8");
    const parsed = JSON.parse(text) as { identifier?: unknown; state?: unknown };
    return typeof parsed.identifier === "string" &&
      typeof parsed.state === "string" &&
      parsed.identifier.length > 0 &&
      parsed.state.length > 0
      ? { identifier: parsed.identifier, state: parsed.state }
      : null;
  } catch {
    return null;
  }
}

/** The signed session token: `set-auth-token`, else the session cookie's value. */
function signedTokenFrom(headers: Headers): string | null {
  const header = headers.get("set-auth-token");
  if (header) return header;
  const cookie = headers.get("set-cookie");
  const match = cookie?.match(/(?:^|[,;\s])(?:__Secure-)?[\w-]*\.session_token=([^;,\s]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function kindForStatus(status: number | undefined): SignInFailureKind {
  return status !== undefined && status >= 400 && status < 500 ? "invalid-code" : "unknown";
}

function kindForThrown(error: unknown): SignInFailureKind {
  if (error instanceof TypeError) return "offline";
  if (error instanceof Error && /verifier not found/i.test(error.message)) {
    return "not-started-here";
  }
  return "unknown";
}
