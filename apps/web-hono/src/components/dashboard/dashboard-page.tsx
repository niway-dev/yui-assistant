import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  CircleHelp,
  Download,
  Laptop,
  LogOut,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import { useAccount, useSelectPlan, type PlanKind } from "@/lib/account";
import { initialsOf } from "@/lib/account/plan";
import { YuiMascot } from "@/components/landing/yui-mascot";
import { BillingTab } from "./billing-tab";
import { HowTab } from "./how-tab";
import { MacsTab } from "./macs-tab";
import { PlanTab } from "./plan-tab";

type TabKey = "plan" | "macs" | "billing" | "how";

const TABS: ReadonlyArray<{ key: TabKey; label: string; icon: LucideIcon }> = [
  { key: "plan", label: "Plan", icon: BadgeCheck },
  { key: "macs", label: "Macs", icon: Laptop },
  { key: "billing", label: "Billing", icon: Receipt },
  { key: "how", label: "How it works", icon: CircleHelp },
];

export interface DashboardPageProps {
  /** `?plan=` from the URL: a plan chosen on the landing before signing in. */
  planIntent?: PlanKind;
  /** Called once the intent was applied or ignored, so the caller can strip the param. */
  onPlanIntentHandled?: () => void;
  onSignOut: () => void;
}

/**
 * The signed-in account screen. Rendered inside the same visual frame as the
 * public site (`y-site`) but without its navigation: ADR-0029 keeps this
 * route free of the template's chrome and of the landing's nav.
 */
export function DashboardPage({ planIntent, onPlanIntentHandled, onSignOut }: DashboardPageProps) {
  const [tab, setTab] = useState<TabKey>("plan");
  const account = useAccount();
  const selectPlan = useSelectPlan();
  const intentHandled = useRef(false);

  // Apply `?plan=` exactly once, and only when the account has no plan yet.
  useEffect(() => {
    if (intentHandled.current || !planIntent || !account.data) return;
    intentHandled.current = true;
    if (account.data.plan === null) {
      selectPlan.mutate({ kind: planIntent }, { onSettled: () => onPlanIntentHandled?.() });
    } else {
      onPlanIntentHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planIntent, account.data]);

  const user = account.data?.user;

  return (
    <div className="y-site yd-page">
      <div className="y-backdrop" aria-hidden="true" />
      <div className="y-glow" aria-hidden="true" />
      <div className="y-dots" aria-hidden="true" />
      <div className="y-container">
        <header className="yd-header">
          <a href="/" className="yd-brand">
            <YuiMascot size={22} />
            Yui
          </a>
          <span className="yd-crumb" aria-hidden="true">
            /
          </span>
          <span className="yd-crumb-current">Account</span>
          <span className="yd-spacer" />
          {DOWNLOAD_URL !== null ? (
            <a href={DOWNLOAD_URL} className="yd-chip yd-chip--link">
              <Download size={14} aria-hidden="true" />
              Download
            </a>
          ) : null}
          {user ? (
            <div className="yd-chip yd-chip--user">
              <span className="yd-chip-email">{user.email}</span>
              <span className="yd-avatar" aria-hidden="true">
                {initialsOf(user)}
              </span>
            </div>
          ) : null}
        </header>

        <div className="yd-layout">
          <nav className="yd-nav" aria-label="Account">
            {TABS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                className="yd-nav-item"
                aria-current={tab === key ? "page" : undefined}
                onClick={() => setTab(key)}
              >
                <Icon size={15} aria-hidden="true" />
                {label}
              </button>
            ))}
            <span className="yd-nav-rule" aria-hidden="true" />
            <button type="button" className="yd-nav-item yd-nav-signout" onClick={onSignOut}>
              <LogOut size={15} aria-hidden="true" />
              Sign out
            </button>
          </nav>

          <main id="main-content" className="yd-main">
            {account.isPending ? (
              <p className="yd-empty">Loading your account…</p>
            ) : account.isError || !account.data ? (
              <p role="alert" className="yd-empty">
                Couldn’t load your account.{" "}
                <button type="button" className="yd-link" onClick={() => account.refetch()}>
                  Try again
                </button>
              </p>
            ) : tab === "plan" ? (
              <PlanTab account={account.data} />
            ) : tab === "macs" ? (
              <MacsTab seats={account.data.seats} />
            ) : tab === "billing" ? (
              <BillingTab plan={account.data.plan} />
            ) : (
              <HowTab />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
