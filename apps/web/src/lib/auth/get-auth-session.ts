import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, getResponseHeaders } from "@tanstack/react-start/server";
import {
  CF_CONNECTING_IP_HEADER,
  CLIENT_IP_HEADER,
  PROXY_SECRET_HEADER,
} from "@invisible-assistant/infra-cloudflare";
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
    const requestHeaders = getRequestHeaders();
    const cookie = requestHeaders.get("cookie") ?? "";

    if (!cookie) return null;

    const headers = new Headers({ cookie, [PROXY_SECRET_HEADER]: env.PROXY_SECRET });
    const clientIp = requestHeaders.get(CF_CONNECTING_IP_HEADER);
    if (clientIp) headers.set(CLIENT_IP_HEADER, clientIp);

    const response = await apiFetch(`${env.VITE_SERVER_URL}/api/auth/get-session`, {
      headers,
    });

    const responseHeaders = getResponseHeaders();
    for (const setCookie of browserSetCookies(response)) {
      responseHeaders.append("set-cookie", setCookie);
    }

    return readSessionResponse(response);
  },
);
