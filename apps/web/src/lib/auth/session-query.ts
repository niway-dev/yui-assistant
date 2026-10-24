import type { QueryClient } from "@tanstack/react-query";
import { getAuthSession } from "./get-auth-session";
import type { AuthSession } from "./types";

/** How long a confirmed session is reused before the next route change asks the server again. */
export const SESSION_REUSE_MS = 5 * 60 * 1000;

/**
 * The session for a route guard. A confirmed session is kept in the router's query cache, so moving
 * between dashboard tabs does not cost a round trip to the API (and Neon) per click. "Signed out" is
 * never reused: the next check asks again. A failed check is retried once, then thrown, and never
 * reads as signed out. Signing out reloads the page (`signOutAndRedirect`), which empties the cache.
 */
export function loadAuthSession(queryClient: QueryClient): Promise<AuthSession | null> {
  return queryClient.fetchQuery({
    queryKey: ["auth", "session"],
    queryFn: () => getAuthSession(),
    staleTime: (query) => (query.state.data ? SESSION_REUSE_MS : 0),
    retry: 1,
  });
}
