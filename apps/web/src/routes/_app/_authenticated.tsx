import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_authenticated")({
  beforeLoad: async (ctx) => {
    const { isAuthenticated } = ctx.context;

    if (!isAuthenticated) {
      // The template's own email + password pages are gone (ADR-0058); Yui's /login signs in.
      throw redirect({ to: "/login", search: { next: ctx.location.pathname } });
    }
  },
});
