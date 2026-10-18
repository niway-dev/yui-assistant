import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy URL: `/account` is now `/login` (ADR-0052). The old default was sign up. */
export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): { mode?: "signin" } =>
    search.mode === "signin" ? { mode: "signin" } : {},
  beforeLoad: ({ search }) => {
    // `/account` (no param) used to open sign up; `?mode=signin` opened sign in.
    throw redirect({
      to: "/login",
      search: search.mode === "signin" ? {} : { mode: "signup" },
      statusCode: 301,
    });
  },
});
