import { useEffect, useState } from "react";
import { type MessageKey, useTranslations } from "@invisible-assistant/i18n";
import { History, House, ScrollText, Settings, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { PermissionStatus, Platform } from "@shared/types";
import { usePlatform } from "@renderer/app/platform-context";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./base.module.css";
import type { BasePage } from "./base-app";

/** Nav label per page — `Record<BasePage, MessageKey>` so a new `BasePage` fails to compile until it gets one. Iterated below in this declaration order. */
const NAV_LABEL_KEY: Record<BasePage, MessageKey> = {
  home: "nav.home",
  profiles: "nav.profiles",
  scripts: "nav.scripts",
  history: "nav.history",
  settings: "settings.title",
};

/**
 * The icon each destination carries, named by the design doc's own sidebar
 * table (§1): house, zap, history, settings. A second
 * `Record<BasePage, …>` for the same reason as the labels — a new page does
 * not compile until it has one.
 */
const NAV_ICON: Record<BasePage, LucideIcon> = {
  home: House,
  profiles: Zap,
  // The same scroll the panel's Script tab carries, so the two read as one thing.
  scripts: ScrollText,
  history: History,
  settings: Settings,
};

const PAGES = Object.keys(NAV_LABEL_KEY) as BasePage[];

export interface SidebarProps {
  page: BasePage;
  onNavigate: (page: BasePage) => void;
  counts: { profiles: number; scripts: number; history: number };
}

/**
 * The base app's left column: brand, nav (with badge counts on Profiles,
 * Scripts and History), and a footer summarizing permissions and the app version — the
 * first thing the owner sees change, replacing the old tabbed header
 * (`docs/execution-plan.md` two-surface session flow, Task 8).
 *
 * Reads `permissions.check()`/`app.getVersion()` itself, once on mount —
 * the footer is this component's own concern, not something `BaseApp`
 * threads through as props.
 */
/**
 * The platform's own name, not the token the app passes around internally.
 * `usePlatform()` answers "mac"; a person reading a footer expects "macOS".
 */
const PLATFORM_LABEL_KEY: Record<Platform, MessageKey> = {
  mac: "base.platformMac",
  windows: "base.platformWindows",
  linux: "base.platformLinux",
};

export function Sidebar({ page, onNavigate, counts }: SidebarProps) {
  const t = useTranslations();
  const platform = usePlatform();
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus | null>(null);
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    void window.api.permissions.check().then(setPermissionStatus);
    void window.api.app.getVersion().then(setVersion);
  }, []);

  const permissionsGranted =
    permissionStatus?.microphone === "granted" && permissionStatus?.screen === "granted";

  return (
    <nav className={styles.sidebar} aria-label={t("common.appName")}>
      <div className={styles.brand}>
        <YuiFace size={20} state="idle" />
        <span className={styles.brandText}>
          <span className={styles.brandName}>{t("common.appName")}</span>
          <span className={styles.brandTagline}>{t("common.appTagline")}</span>
        </span>
      </div>
      <ul className={styles.navList}>
        {PAGES.map((candidate) => {
          const count =
            candidate === "profiles" || candidate === "scripts" || candidate === "history"
              ? counts[candidate]
              : undefined;
          const active = candidate === page;
          const Icon = NAV_ICON[candidate];
          return (
            <li key={candidate}>
              <button
                type="button"
                className={[styles.navItem, active && styles.navItemActive]
                  .filter(Boolean)
                  .join(" ")}
                aria-current={active ? "page" : undefined}
                onClick={() => onNavigate(candidate)}
              >
                <Icon className={styles.navIcon} aria-hidden="true" />
                <span className={styles.navLabel}>{t(NAV_LABEL_KEY[candidate])}</span>
                {count !== undefined && <span className={styles.badge}>{count}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className={styles.footer}>
        {permissionStatus && (
          <p className={styles.footerLine}>
            <span
              className={[styles.permissionDot, permissionsGranted && styles.permissionDotGranted]
                .filter(Boolean)
                .join(" ")}
              aria-hidden="true"
            />
            <span>
              {t(permissionsGranted ? "base.permissionsGranted" : "base.permissionsMissing")}
            </span>
          </p>
        )}
        {version && (
          <p className={`${styles.footerLine} ${styles.versionLine}`}>
            {t("base.versionLine", { version, platform: t(PLATFORM_LABEL_KEY[platform]) })}
          </p>
        )}
      </div>
    </nav>
  );
}
