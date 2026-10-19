import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  CircleHelp,
  Download,
  Laptop,
  LogOut,
  Receipt,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import { useAccount, type Account } from "@/lib/account";
import { initialsOf } from "@/lib/account/plan";
import { YuiMascot } from "@/components/landing/yui-mascot";

type NavTo =
  | "/dashboard/plan"
  | "/dashboard/macs"
  | "/dashboard/billing"
  | "/dashboard/how"
  | "/dashboard/settings";

const NAV: ReadonlyArray<{ to: NavTo; label: string; icon: LucideIcon }> = [
  { to: "/dashboard/plan", label: "Plan", icon: BadgeCheck },
  { to: "/dashboard/macs", label: "Macs", icon: Laptop },
  { to: "/dashboard/billing", label: "Billing", icon: Receipt },
  { to: "/dashboard/how", label: "How it works", icon: CircleHelp },
  { to: "/dashboard/settings", label: "Settings", icon: Settings },
];

export interface DashboardShellProps {
  children: ReactNode;
  onSignOut: () => void;
}

/**
 * The frame around every signed-in page (the `/dashboard` layout route):
 * header (logo, "Account", Download, email + initials) and the side nav. Each
 * nav item is a real link, so the URL is the tab state and the back button
 * works. Rendered inside the same visual frame as the public site
 * (`y-site`) but without its navigation.
 */
export function DashboardShell({ children, onSignOut }: DashboardShellProps) {
  const account = useAccount();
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
            {NAV.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className="yd-nav-item">
                <Icon size={15} aria-hidden="true" />
                {label}
              </Link>
            ))}
            <span className="yd-nav-rule" aria-hidden="true" />
            <button type="button" className="yd-nav-item yd-nav-signout" onClick={onSignOut}>
              <LogOut size={15} aria-hidden="true" />
              Sign out
            </button>
          </nav>

          <main id="main-content" className="yd-main">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

/**
 * Loads the account once and renders `children` with it, or the loading and
 * error states every account-backed page shares.
 */
export function AccountGate({ children }: { children: (account: Account) => ReactNode }) {
  const account = useAccount();

  if (account.isPending) return <p className="yd-empty">Loading your account…</p>;
  if (account.isError || !account.data) {
    return (
      <p role="alert" className="yd-empty">
        Couldn’t load your account.{" "}
        <button type="button" className="yd-link" onClick={() => account.refetch()}>
          Try again
        </button>
      </p>
    );
  }
  return <>{children(account.data)}</>;
}
