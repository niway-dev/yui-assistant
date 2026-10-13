import { Check, Mic, Monitor, type LucideIcon } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { PermissionKind } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { PERMISSION_STATUS_LABEL_KEY } from "./permission-status-label";
import {
  requiredPermissionsGranted,
  type PermissionStatuses,
  usePermissionStatuses,
} from "./use-permission-statuses";
import styles from "./setup-wizard.module.css";

const ROWS: readonly {
  kind: PermissionKind;
  icon: LucideIcon;
  title: MessageKey;
  why: MessageKey;
}[] = [
  { kind: "microphone", icon: Mic, title: "onboarding.micTitle", why: "onboarding.micWhy" },
  {
    kind: "screen",
    icon: Monitor,
    title: "onboarding.screenTitle",
    why: "onboarding.screenWhy",
  },
];

/** Both rows are required; there is no optional permission in this app. */
export function PermissionsStep({
  permissions,
}: {
  permissions: ReturnType<typeof usePermissionStatuses>;
}) {
  const t = useTranslations();
  const { statuses, requesting, request } = permissions;
  const allGranted = requiredPermissionsGranted(statuses);

  return (
    <>
      <div className={styles.panel}>
        {ROWS.map(({ kind, icon: Icon, title, why }) => {
          const status = statuses[kind];
          return (
            <div key={kind} className={styles.permRow} data-testid={`setup-permission-${kind}`}>
              <span className={styles.permIcon} data-granted={status === "granted"}>
                <Icon size={17} aria-hidden="true" />
              </span>
              <div className={styles.grow}>
                <div className={styles.permHead}>
                  <span className={styles.itemTitle}>{t(title)}</span>
                  <span className={styles.required}>{t("onboarding.required")}</span>
                </div>
                <p className={styles.itemNote}>{t(why)}</p>
                <PermissionStatusLine status={status} />
              </div>
              {status === "granted" ? (
                <span className={styles.allowed}>
                  <Check size={14} aria-hidden="true" />
                  {t("onboarding.allowed")}
                </span>
              ) : (
                status !== undefined && (
                  <div className={styles.permActions}>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={requesting !== null}
                      onClick={() => void request(kind)}
                    >
                      {t("onboarding.allow")}
                    </Button>
                    {/* After a "no", macOS does not prompt again: System Settings is the only way. */}
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void window.api.permissions.openSystemSettings(kind)}
                    >
                      {t("onboarding.openSettings")}
                    </Button>
                  </div>
                )
              )}
            </div>
          );
        })}
      </div>
      {!allGranted && <p className={styles.warn}>{t("onboarding.permissionsBlocked")}</p>}
      {statuses.screen === "granted" && (
        <p className={styles.note}>{t("onboarding.permissionsRestart")}</p>
      )}
    </>
  );
}

function PermissionStatusLine({ status }: { status: PermissionStatuses[PermissionKind] }) {
  const t = useTranslations();
  if (status === "granted") return null;
  return (
    <p className={styles.status} data-status={status ?? "checking"}>
      {status ? t(PERMISSION_STATUS_LABEL_KEY[status]) : t("onboarding.checkingStatus")}
    </p>
  );
}
