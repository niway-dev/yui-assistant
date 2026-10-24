import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, getResponseHeaders } from "@tanstack/react-start/server";
import { env } from "@/env/server";
import { apiFetch } from "@/lib/api-fetch";
import { browserSetCookies, readSessionResponse } from "./session-response";
import type { AuthSession } from "./types";

/**
 * The current session, or `null` when there is none. Throws when the check fails, so callers can
 * tell "signed out" from "could not ask" (see `readSessionResponse`).
 */
export const getAuthSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<AuthSession | null> => {
    const cookie = getRequestHeaders().get("cookie") ?? "";

    if (!cookie) return null;

    const response = await apiFetch(`${env.VITE_SERVER_URL}/api/auth/get-session`, {
      headers: { cookie },
    });

    const responseHeaders = getResponseHeaders();
    for (const setCookie of browserSetCookies(response)) {
      responseHeaders.append("set-cookie", setCookie);
    }

    return readSessionResponse(response);
  },
);
