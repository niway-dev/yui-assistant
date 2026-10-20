import { createFileRoute } from "@tanstack/react-router";
import { DesktopDonePage } from "@/components/account/desktop-done-page";
import { parseDesktopQuery, validateDesktopSearch } from "@/lib/auth/desktop-auth";

/**
 * `/auth/desktop/done` (ADR-0059): where every desktop sign-in lands. It reads the one-time cookie
 * the server set, opens `yui://auth/callback#token=…` and keeps a manual fallback (Open Yui, Copy
 * code). The `_` after `desktop` in the file name keeps this a sibling of `/auth/desktop`, not a
 * child that would need an `<Outlet />`.
 *
 * `ssr: false`: it reads `document.cookie`, which only exists in the browser.
 */
export const Route = createFileRoute("/auth/desktop_/done")({
  ssr: false,
  validateSearch: validateDesktopSearch,
  head: () => ({
    meta: [{ title: "Returning to Yui" }, { name: "robots", content: "noindex" }],
  }),
  component: DesktopDoneRoute,
});

function DesktopDoneRoute() {
  const search = Route.useSearch();
  return <DesktopDonePage query={parseDesktopQuery(search)} />;
}
