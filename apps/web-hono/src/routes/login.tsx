import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { AccountPage } from "@/components/account/account-page";
import type { AccountMode } from "@/components/account/copy";
import { getAuthSession } from "@/lib/auth/get-auth-session";
import { safeNext } from "@/lib/auth/safe-next";

/**
 * `/login`: sign in (default) and sign up (`?mode=signup`). `?next=` is the
 * same-origin path to land on afterwards; anything else is dropped.
 * A sibling of `_app` and `/dashboard`, so it carries no chrome and no
 * session fetch beyond the redirect check below. Server-rendered.
 */
export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { mode?: "signup"; next?: string } => {
    const next = safeNext(search.next);
    return {
      ...(search.mode === "signup" ? { mode: "signup" as const } : {}),
      ...(next ? { next } : {}),
    };
  },
  beforeLoad: async ({ search }) => {
    const session = await getAuthSession();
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
  const { mode, next } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <AccountPage
      mode={mode === "signup" ? "signup" : "signin"}
      next={next}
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
