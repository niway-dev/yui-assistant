import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { DesktopAuthPage } from "@/components/account/desktop-auth-page";
import { parseDesktopQuery, validateDesktopSearch } from "@/lib/auth/desktop-auth";

/**
 * `/auth/desktop` (ADR-0059): the page the Yui app opens in the browser to sign in. A sibling of
 * `/login` and `/dashboard`, outside `_app`, so no chrome and no server session fetch. Every
 * success ends on `/auth/desktop/done` (`auth.desktop_.done.tsx`).
 *
 * `ssr: false`: it reads the browser's cookies and `document.cookie` and is private to the
 * visitor, so the server sends only the document shell, as it does for `/dashboard`.
 */
export const Route = createFileRoute("/auth/desktop")({
  ssr: false,
  validateSearch: validateDesktopSearch,
  head: () => ({
    meta: [{ title: "Sign in to Yui for Mac" }, { name: "robots", content: "noindex" }],
  }),
  component: DesktopAuthRoute,
});

function DesktopAuthRoute() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  return (
    <DesktopAuthPage
      query={parseDesktopQuery(search)}
      callbackError={search.error}
      // No `router.invalidate()` first: it would re-run the session check and flash "Continue as".
      onAuthorized={() => void navigate({ to: "/auth/desktop/done", search })}
    />
  );
}
