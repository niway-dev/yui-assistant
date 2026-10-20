import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * `/dashboard` has no page of its own: it sends a signed-in visitor to
 * `/dashboard/plan`. The parent layout has already sent a signed-out visitor
 * to `/login`.
 */
export const Route = createFileRoute("/dashboard/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/plan", replace: true });
  },
});
