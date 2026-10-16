import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { DashboardPage } from "@/components/dashboard/dashboard-page";
import { authClient } from "@/lib/auth/auth-client";
import { getAuthSession } from "@/lib/auth/get-auth-session";
import type { PlanKind } from "@/lib/account";

/**
 * The signed-in account dashboard (`/dashboard`).
 *
 * A sibling of the landing routes, not a child of the template's `_app`
 * layout (ADR-0029): it reuses only the session check, not the template's
 * Header, devtools or session-driven chrome.
 */
const SIGN_IN_HREF = "/account?mode=signin";

export const Route = createFileRoute("/dashboard")({
  validateSearch: (search: Record<string, unknown>): { plan?: PlanKind } =>
    search.plan === "license" || search.plan === "cloud" ? { plan: search.plan } : {},
  beforeLoad: async () => {
    const session = await getAuthSession();
    if (!session) {
      throw redirect({ href: SIGN_IN_HREF });
    }
  },
  head: () => ({ meta: [{ title: "Account · Yui" }, { name: "robots", content: "noindex" }] }),
  component: DashboardRoute,
});

function DashboardRoute() {
  const { plan } = Route.useSearch();
  const navigate = useNavigate();

  return (
    <DashboardPage
      planIntent={plan}
      onPlanIntentHandled={() => navigate({ to: "/dashboard", search: {}, replace: true })}
      onSignOut={async () => {
        await authClient.signOut();
        window.location.assign(SIGN_IN_HREF);
      }}
    />
  );
}
