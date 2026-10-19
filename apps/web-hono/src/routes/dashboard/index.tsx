import { createFileRoute, redirect } from "@tanstack/react-router";
import type { PlanKind } from "@/lib/account";

/**
 * `/dashboard` has no page of its own: it sends a signed-in visitor to
 * `/dashboard/plan`, keeping `?plan=`. The parent layout has already sent a
 * signed-out visitor to `/login`.
 */
export const Route = createFileRoute("/dashboard/")({
  validateSearch: (search: Record<string, unknown>): { plan?: PlanKind } =>
    search.plan === "license" || search.plan === "cloud" ? { plan: search.plan } : {},
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/dashboard/plan", search, replace: true });
  },
});
