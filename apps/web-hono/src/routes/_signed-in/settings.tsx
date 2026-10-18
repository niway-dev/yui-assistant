import { createFileRoute } from "@tanstack/react-router";
import { AccountGate } from "@/components/dashboard/dashboard-shell";
import { SettingsTab } from "@/components/dashboard/settings-tab";
import { signOutAndRedirect } from "@/lib/auth/sign-out";

export const Route = createFileRoute("/_signed-in/settings")({
  head: () => ({ meta: [{ title: "Settings · Yui" }] }),
  component: () => (
    <AccountGate>
      {(account) => <SettingsTab user={account.user} onSignOut={() => void signOutAndRedirect()} />}
    </AccountGate>
  ),
});
