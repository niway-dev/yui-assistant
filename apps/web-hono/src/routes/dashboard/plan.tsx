import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AccountGate } from "@/components/dashboard/dashboard-shell";
import { PlanTab } from "@/components/dashboard/plan-tab";
import { PlanIntent } from "@/components/dashboard/plan-intent";
import type { PlanKind } from "@/lib/account";

/**
 * `/dashboard/plan`. `?plan=license|cloud` is a plan chosen before signing in
 * (the sign-up form); it is applied once, only when the account has no plan
 * yet, and then stripped from the URL.
 */
export const Route = createFileRoute("/dashboard/plan")({
  validateSearch: (search: Record<string, unknown>): { plan?: PlanKind } =>
    search.plan === "license" || search.plan === "cloud" ? { plan: search.plan } : {},
  head: () => ({ meta: [{ title: "Plan · Yui" }] }),
  component: PlanRoute,
});

function PlanRoute() {
  const { plan } = Route.useSearch();
  const navigate = useNavigate();

  return (
    <>
      <PlanIntent
        intent={plan}
        onHandled={() => void navigate({ to: "/dashboard/plan", search: {}, replace: true })}
      />
      <AccountGate>{(account) => <PlanTab account={account} />}</AccountGate>
    </>
  );
}
