export const PROXY_SECRET_HEADER = "x-yui-proxy-secret";
export const CLIENT_IP_HEADER = "x-yui-client-ip";
export const CF_CONNECTING_IP_HEADER = "cf-connecting-ip";

export interface ProxyOptions {
  backendUrl: string;
  fetchFn: (request: Request) => Promise<Response>;
  forwardedHeaders?: boolean;
  /** Shared secret sent to the Convex backend as `X-Yui-Proxy-Secret`. */
  proxySecret?: string;
  logPrefix?: string;
}

/**
 * General API proxy that forwards requests to the backend.
 *
 * This ensures the browser always talks to the web Worker domain,
 * so auth cookies (set on this domain) are included automatically.
 * The backend may be a Service Binding or the Convex HTTP site; when it is
 * Convex, the Worker also authenticates itself with the shared proxy secret
 * and forwards the trusted client IP.
 */
export function createProxyHandler(options: ProxyOptions): (request: Request) => Promise<Response> {
  const {
    backendUrl,
    fetchFn,
    forwardedHeaders = false,
    proxySecret,
    logPrefix = "proxy",
  } = options;

  return async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      const targetUrl = `${backendUrl}${url.pathname}${url.search}`;
      const proxiedRequest = new Request(targetUrl, request);

      if (forwardedHeaders) {
        proxiedRequest.headers.set("x-forwarded-host", url.host);
        proxiedRequest.headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
      }

      // Only this Worker may set the trusted proxy headers: drop anything the caller sent.
      proxiedRequest.headers.delete(CLIENT_IP_HEADER);
      proxiedRequest.headers.delete(PROXY_SECRET_HEADER);
      const clientIp = request.headers.get(CF_CONNECTING_IP_HEADER);
      if (clientIp) proxiedRequest.headers.set(CLIENT_IP_HEADER, clientIp);
      if (proxySecret) proxiedRequest.headers.set(PROXY_SECRET_HEADER, proxySecret);

      const response = await fetchFn(proxiedRequest);
      const responseHeaders = new Headers(response.headers);

      const setCookies = response.headers.getSetCookie?.() ?? [];
      if (setCookies.length > 0) {
        responseHeaders.delete("set-cookie");
        for (const cookie of setCookies) {
          responseHeaders.append("set-cookie", cookie.replace(/;\s*domain=[^;]*/gi, ""));
        }
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    } catch (error) {
      console.error(`[${logPrefix}] ERROR:`, error instanceof Error ? error.message : error);
      return new Response("Internal Server Error", { status: 500 });
    }
  };
}
