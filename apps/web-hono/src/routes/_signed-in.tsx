import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getAuthSession } from "@/lib/auth/get-auth-session";
import { signOutAndRedirect } from "@/lib/auth/sign-out";

/**
 * Pathless layout for every signed-in page: `/plan`, `/macs`, `/billing`,
 * `/how`, `/settings`. A session is required; without one the visitor goes to
 * `/login?next=<where they were going>`.
 *
 * A sibling of the template's `_app` layout, not a child (ADR-0029, kept by
 * ADR-0052): it reuses only the session check, not the template's Header,
 * devtools or session-driven chrome. `/activate` (a later phase) will live
 * under this layout too.
 */
export const Route = createFileRoute("/_signed-in")({
  beforeLoad: async ({ location }) => {
    const session = await getAuthSession();
    if (!session) {
      throw redirect({ to: "/login", search: { next: location.href } });
    }
  },
  component: DashboardLayout,
});

function DashboardLayout() {
  return (
    <DashboardShell onSignOut={() => void signOutAndRedirect()}>
      <Outlet />
    </DashboardShell>
  );
}
