// The web app has no Service Binding since the Convex cutover: the proxy
// always fetches its configured backend URL through the runtime's fetch.
export function apiFetch(request: Request | string, init?: RequestInit): Promise<Response> {
  const req = request instanceof Request ? request : new Request(request, init);
  return fetch(req);
}
