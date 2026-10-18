import { createFileRoute, redirect } from "@tanstack/react-router";
import type { PlanKind } from "@/lib/account";

/** Legacy URL: `/dashboard[?plan=…]` is now `/plan[?plan=…]` (ADR-0052). */
export const Route = createFileRoute("/dashboard")({
  validateSearch: (search: Record<string, unknown>): { plan?: PlanKind } =>
    search.plan === "license" || search.plan === "cloud" ? { plan: search.plan } : {},
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/plan", search, statusCode: 301 });
  },
});
