import { createFileRoute } from "@tanstack/react-router";
import { AccountGate } from "@/components/dashboard/dashboard-shell";
import { PlanTab } from "@/components/dashboard/plan-tab";

/** `/dashboard/plan`. Plan selection is closed during early access (ADR-0075). */
export const Route = createFileRoute("/dashboard/plan")({
  head: () => ({ meta: [{ title: "Plan · Yui" }] }),
  component: () => <AccountGate>{(account) => <PlanTab trial={account.trial} />}</AccountGate>,
});
