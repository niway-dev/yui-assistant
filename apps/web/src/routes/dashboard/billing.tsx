import { createFileRoute } from "@tanstack/react-router";
import { BillingTab } from "@/components/dashboard/billing-tab";
import { AccountGate } from "@/components/dashboard/dashboard-shell";

export const Route = createFileRoute("/dashboard/billing")({
  head: () => ({ meta: [{ title: "Billing · Yui" }] }),
  component: () => <AccountGate>{(account) => <BillingTab plan={account.plan} />}</AccountGate>,
});
