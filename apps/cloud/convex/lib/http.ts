/** Small JSON response helpers shared by the HTTP routes and Better Auth's handler. */

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return jsonResponse({ code, message }, status, headers);
}

export function serverNotConfigured(error: Error): Response {
  // Variable names and reasons only; the response says nothing about them.
  console.error(error.message);
  return jsonError(503, "SERVER_NOT_CONFIGURED", "This server is not configured yet.");
}

export function proxyForbidden(): Response {
  return jsonError(403, "FORBIDDEN", "Requests must come through the Yui web proxy.");
}

export function jsonNotFound(): Response {
  return jsonError(404, "NOT_FOUND", "Not found.");
}
