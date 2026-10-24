import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";

import { Toaster } from "@invisible-assistant/web-ui";

import Header from "@/components/header";
import { getAuthSession } from "@/lib/auth/get-auth-session";

/**
 * Pathless layout for the template's authenticated product (auth + todos):
 * the template `Header`, the session fetch that drives it, and the
 * dev-only tooling, all scoped to this subtree.
 *
 * The landing routes (`/`, `/en`, `/es`) are siblings of this route, not
 * children — they render directly under `__root.tsx`'s `<Outlet />` with no
 * Header, no devtools, and no session fetch, so the landing still renders
 * with apps/api NOT running.
 */
export const Route = createFileRoute("/_app")({
  component: AppLayout,
  beforeLoad: async () => {
    // The template example treats a failed check as signed out.
    const session = await getAuthSession().catch(() => null);
    return {
      session: session ?? null,
      isAuthenticated: !!session,
    };
  },
});

function AppLayout() {
  const context = Route.useRouteContext();
  const { isAuthenticated, session } = context;

  return (
    <>
      <div className="min-h-svh">
        <Header
          isAuthenticated={isAuthenticated}
          userName={session?.user?.name ?? ""}
          userEmail={session?.user?.email ?? ""}
        />
        <main className="pt-12">
          <Outlet />
        </main>
      </div>
      <Toaster richColors />
      <TanStackRouterDevtools position="bottom-left" />
      <ReactQueryDevtools position="bottom" buttonPosition="bottom-right" />
    </>
  );
}
