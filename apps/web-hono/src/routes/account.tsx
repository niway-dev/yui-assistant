import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AccountPage } from "@/components/account/account-page";
import type { AccountMode } from "@/components/account/copy";

/**
 * `/account` — sign up (default) and sign in (`?mode=signin`). A sibling of
 * the landing routes, not a child of `_app`, so it carries no template
 * Header, devtools or session fetch (ADR-0029). Server-rendered, not
 * prerendered: it is interactive and not part of the static landing set.
 */
export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): { mode?: AccountMode } =>
    search.mode === "signin" ? { mode: "signin" } : {},
  head: () => ({
    meta: [
      { title: "Your Yui account" },
      { name: "description", content: "Create a Yui account or sign in to manage your plan." },
    ],
  }),
  component: AccountRoute,
});

function AccountRoute() {
  const { mode } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <AccountPage
      mode={mode ?? "signup"}
      onModeChange={(next) =>
        void navigate({
          to: "/account",
          search: next === "signin" ? { mode: "signin" } : {},
          replace: true,
        })
      }
    />
  );
}
