import { createFileRoute } from "@tanstack/react-router";
import { AccountGate } from "@/components/dashboard/dashboard-shell";
import { PlanTab } from "@/components/dashboard/plan-tab";

/**
 * `/dashboard/plan`. An account without a plan picks one here; sign up asks for
 * none ("Web 3 Login.dc.html").
 */
export const Route = createFileRoute("/dashboard/plan")({
  head: () => ({ meta: [{ title: "Plan · Yui" }] }),
  component: () => <AccountGate>{(account) => <PlanTab account={account} />}</AccountGate>,
});
