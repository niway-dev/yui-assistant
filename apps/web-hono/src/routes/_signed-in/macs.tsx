import { createFileRoute } from "@tanstack/react-router";
import { AccountGate } from "@/components/dashboard/dashboard-shell";
import { MacsTab } from "@/components/dashboard/macs-tab";

export const Route = createFileRoute("/_signed-in/macs")({
  head: () => ({ meta: [{ title: "Macs · Yui" }] }),
  component: () => <AccountGate>{(account) => <MacsTab seats={account.seats} />}</AccountGate>,
});
