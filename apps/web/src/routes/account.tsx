import { createFileRoute, redirect } from "@tanstack/react-router";
import { safeNext } from "@/lib/auth/safe-next";

/**
 * `/account` is the old sign-up / sign-in URL, kept so links already out there
 * keep working. It redirects to `/login` (ADR-0055). The old page defaulted to
 * sign up and used `?mode=signin` for sign in; `/login` defaults to sign in and
 * uses `?mode=signup`, so the mode is translated and `next` is carried over.
 */
export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): { mode?: "signin"; next?: string } => {
    const next = safeNext(search.next);
    return {
      ...(search.mode === "signin" ? { mode: "signin" as const } : {}),
      ...(next ? { next } : {}),
    };
  },
  beforeLoad: ({ search }) => {
    const { mode, ...rest } = search;
    throw redirect({
      to: "/login",
      search: { ...(mode === "signin" ? {} : { mode: "signup" as const }), ...rest },
      statusCode: 301,
    });
  },
});
