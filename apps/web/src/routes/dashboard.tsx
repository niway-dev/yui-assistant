import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getAuthSession } from "@/lib/auth/get-auth-session";
import { signOutAndRedirect } from "@/lib/auth/sign-out";

/**
 * Layout for every signed-in page: `/dashboard/plan`, `/dashboard/macs`,
 * `/dashboard/billing`, `/dashboard/how`, `/dashboard/settings`. A session is
 * required; without one the visitor goes to `/login?next=<where they were going>`.
 *
 * `ssr: false` (ADR-0055): the dashboard is private, personalised and
 * interactive, so the server sends only the document shell and the browser
 * renders the page. The public landing routes keep server rendering and
 * prerendering. A sibling of the template's `_app` layout, not a child
 * (ADR-0029): it reuses only the session check, not the template's Header,
 * devtools or session-driven chrome.
 */
export const Route = createFileRoute("/dashboard")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const session = await getAuthSession();
    if (!session) {
      throw redirect({ to: "/login", search: { next: location.href } });
    }
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: DashboardLayout,
});

function DashboardLayout() {
  return (
    <DashboardShell onSignOut={() => void signOutAndRedirect()}>
      <Outlet />
    </DashboardShell>
  );
}
