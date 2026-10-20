import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { UpdateStatus } from "@shared/types";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import settingsStyles from "@renderer/features/settings/settings.module.css";
import { useUpdateStatus } from "./use-update-status";

/** Only the variants that follow a completed check carry a timestamp. */
function checkedAtOf(status: UpdateStatus): number | null {
  if (status.state === "up-to-date" || status.state === "available" || status.state === "error") {
    return status.checkedAt;
  }
  return null;
}

/**
 * Settings › General › Updates (ADR-0061, Kaipu's section): the installed
 * version, what the updater is doing, and a button to look now. There is no
 * switch to turn updates off — they stay automatic. Restart is disabled while
 * a session runs, because installing ends the call.
 */
export function UpdatesSection() {
  const t = useTranslations();
  const status = useUpdateStatus();
  const { currentSession } = useSession();
  const [version, setVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void window.api.app.getVersion().then(setVersion);
  }, []);

  const lastChecked = (at: number): string => {
    const minutes = Math.floor(Math.max(0, Date.now() - at) / 60_000);
    if (minutes < 1) return t("updates.checkedJustNow");
    if (minutes < 60) return t("updates.checkedMinutesAgo", { minutes });
    return t("updates.checkedHoursAgo", { hours: Math.floor(minutes / 60) });
  };

  const message = (): string => {
    switch (status.state) {
      case "idle":
        // An unpackaged build never leaves `idle`: the updater is inert there.
        return import.meta.env.DEV ? t("updates.devDisabled") : t("updates.statusIdle");
      case "checking":
        return t("updates.statusChecking");
      case "up-to-date":
        return t("updates.statusUpToDate");
      case "available":
        return t("updates.statusAvailable", { version: status.version });
      case "downloading":
        return t("updates.statusDownloading", {
          version: status.version,
          percent: status.percent,
        });
      case "ready":
        return currentSession
          ? t("updates.statusReadyDuringSession", { version: status.version })
          : t("updates.statusReady", { version: status.version });
      case "error":
        return t("updates.statusError", { reason: status.message });
    }
  };

  const check = (): void => {
    setBusy(true);
    void window.api.updates.check().finally(() => setBusy(false));
  };

  const checkedAt = checkedAtOf(status);
  const canCheck =
    status.state === "idle" || status.state === "up-to-date" || status.state === "error";

  return (
    <Card title={t("updates.title")} description={t("updates.description")}>
      <div className={settingsStyles.row} data-testid="updates-row">
        <div>
          <div className={settingsStyles.label}>{t("updates.version")}</div>
          {version !== null && (
            <p className={settingsStyles.hint}>
              {checkedAt === null ? version : `${version} · ${lastChecked(checkedAt)}`}
            </p>
          )}
          <p className={settingsStyles.hint} role="status">
            {message()}
          </p>
        </div>
        {status.state === "ready" ? (
          <Button
            variant="secondary"
            disabled={currentSession !== null}
            onClick={() => void window.api.updates.install()}
          >
            {t("updates.restart")}
          </Button>
        ) : canCheck ? (
          <Button variant="secondary" disabled={busy} onClick={check}>
            {status.state === "error" ? t("updates.tryAgain") : t("updates.check")}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
