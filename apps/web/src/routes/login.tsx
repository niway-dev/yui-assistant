import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { AccountPage } from "@/components/account/account-page";
import type { AccountMode } from "@/components/account/copy";
import { loadAuthSession } from "@/lib/auth/session-query";
import { safeNext } from "@/lib/auth/safe-next";

/**
 * `/login`: sign in (default) and sign up (`?mode=signup`). `?next=` is the
 * same-origin path to land on afterwards; anything else is dropped. `?error=`
 * is the code better-auth appends when it sends a failed sign-in back here; the
 * page only uses it as a lookup key for a fixed message.
 * A sibling of `_app` and `/dashboard`, so it carries no chrome and no
 * session fetch beyond the redirect check below. Server-rendered.
 */
export const Route = createFileRoute("/login")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { mode?: "signup"; next?: string; error?: string } => {
    const next = safeNext(search.next);
    const error =
      typeof search.error === "string" && search.error.length > 0 && search.error.length <= 64
        ? search.error
        : undefined;
    return {
      ...(search.mode === "signup" ? { mode: "signup" as const } : {}),
      ...(next ? { next } : {}),
      ...(error ? { error } : {}),
    };
  },
  beforeLoad: async ({ context, search }) => {
    const session = await loadAuthSession(context.queryClient);
    if (session) {
      throw redirect({ href: search.next ?? "/dashboard" });
    }
  },
  head: () => ({
    meta: [
      { title: "Sign in · Yui" },
      { name: "description", content: "Create a Yui account or sign in to manage your plan." },
    ],
  }),
  component: LoginRoute,
});

function LoginRoute() {
  const { mode, next, error } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <AccountPage
      mode={mode === "signup" ? "signup" : "signin"}
      next={next}
      callbackError={error}
      onModeChange={(target: AccountMode) =>
        void navigate({
          to: "/login",
          search: {
            ...(target === "signup" ? { mode: "signup" as const } : {}),
            ...(next ? { next } : {}),
          },
          replace: true,
        })
      }
    />
  );
}
