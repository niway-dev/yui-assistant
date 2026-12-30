import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { SyncStatusDto } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import {
  SettingsCard,
  SettingsFootnote,
  SettingsRow,
  StatusPill,
  Switch,
} from "./settings-primitives";
import styles from "./cloud-sync-settings.module.css";

/**
 * Settings › Cloud Sync (ADR-0096). Off by default; an explicit opt-in for
 * profiles, checklists, notes and scripts. Never claims end-to-end
 * encryption: traffic is HTTPS and Convex stores copies encrypted at rest,
 * and confidential profiles and API keys stay on this Mac.
 */
export function CloudSyncSettings() {
  const t = useTranslations();
  const [status, setStatus] = useState<SyncStatusDto | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busyConflict, setBusyConflict] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.api.sync
      .getStatus()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch(() => undefined);
    const unsubscribe = window.api.sync.onChanged((next) => {
      if (live) setStatus(next);
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);

  if (status === null) return null;

  const toggle = async (enabled: boolean) => {
    const next = await window.api.sync.setEnabled(enabled);
    setStatus(next);
  };

  const syncNow = async () => {
    setStatus(await window.api.sync.syncNow());
  };

  const resolve = async (id: string, choice: "local" | "remote") => {
    setBusyConflict(id);
    try {
      setStatus(await window.api.sync.resolveConflict(id, choice));
    } finally {
      setBusyConflict(null);
    }
  };

  const deleteRemote = async () => {
    setConfirmingDelete(false);
    setStatus(await window.api.sync.deleteRemote());
  };

  const statusText = !status.available
    ? t("cloudSync.unavailableStatus")
    : status.syncing
      ? t("cloudSync.syncingStatus")
      : !status.enabled
        ? t("cloudSync.offStatus")
        : status.lastSyncedAt !== null
          ? t("cloudSync.syncedStatus", {
              time: new Date(status.lastSyncedAt).toLocaleString(),
            })
          : t("cloudSync.idleStatus");

  return (
    <>
      <div className={styles.stack} data-testid="cloud-sync-settings">
        <SettingsCard>
          <SettingsRow
            title={t("cloudSync.title")}
            description={t("cloudSync.description")}
            control={
              <Switch
                checked={status.enabled}
                disabled={!status.available}
                label={t("cloudSync.toggleLabel")}
                onCheckedChange={(next) => void toggle(next)}
              />
            }
          />
          <SettingsRow
            data-testid="cloud-sync-status"
            title={
              <span className={styles.statusLine}>
                {statusText}
                {status.available && (
                  <StatusPill tone={status.enabled ? "accent" : "neutral"}>
                    {status.enabled ? t("cloudSync.statusOn") : t("cloudSync.statusOff")}
                  </StatusPill>
                )}
              </span>
            }
            description={t("cloudSync.notice")}
            control={
              <Button
                type="button"
                variant="secondary"
                disabled={!status.available || !status.enabled || status.syncing}
                onClick={() => void syncNow()}
              >
                {t("cloudSync.syncNow")}
              </Button>
            }
          />
          {status.lastError !== null && (
            <div className={styles.error} role="alert" data-testid="cloud-sync-error">
              {status.lastError}
            </div>
          )}
        </SettingsCard>

        <SettingsFootnote>{t("cloudSync.noticeFootnote")}</SettingsFootnote>

        {status.conflicts.length > 0 && (
          <SettingsCard data-testid="cloud-sync-conflicts">
            <div className={styles.conflicts}>
              <h2 className={styles.conflictsTitle}>{t("cloudSync.conflictsTitle")}</h2>
              <p className={styles.conflictsHint}>{t("cloudSync.conflictsHint")}</p>
              {status.conflicts.map((conflict) => (
                <div
                  key={conflict.id}
                  className={styles.conflict}
                  data-testid="cloud-sync-conflict"
                >
                  <div className={styles.conflictPath}>{conflict.path}</div>
                  <div className={styles.previews}>
                    <div className={styles.preview}>
                      <div className={styles.previewLabel}>{t("cloudSync.conflictLocalLabel")}</div>
                      <pre>
                        {conflict.localPreview ??
                          (conflict.remoteDeleted
                            ? t("cloudSync.conflictLocalMissing")
                            : t("cloudSync.conflictLocalMissing"))}
                      </pre>
                    </div>
                    <div className={styles.preview}>
                      <div className={styles.previewLabel}>
                        {t("cloudSync.conflictRemoteLabel")}
                      </div>
                      <pre>
                        {conflict.remoteDeleted
                          ? t("cloudSync.conflictRemoteDeleted")
                          : (conflict.remotePreview ?? t("cloudSync.conflictRemoteMissing"))}
                      </pre>
                    </div>
                  </div>
                  <div className={styles.conflictActions}>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busyConflict === conflict.id || status.syncing}
                      onClick={() => void resolve(conflict.id, "local")}
                    >
                      {t("cloudSync.keepLocal")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busyConflict === conflict.id || status.syncing}
                      onClick={() => void resolve(conflict.id, "remote")}
                    >
                      {t("cloudSync.useRemote")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </SettingsCard>
        )}

        <div className={styles.remoteActions}>
          <Button
            type="button"
            variant="danger"
            disabled={!status.available}
            onClick={() => setConfirmingDelete(true)}
          >
            {t("cloudSync.deleteRemote")}
          </Button>
        </div>
      </div>

      {confirmingDelete && (
        <ConfirmDialog
          title={t("cloudSync.deleteRemoteTitle")}
          description={t("cloudSync.deleteRemoteBody")}
          confirmLabel={t("cloudSync.deleteRemoteConfirm")}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => void deleteRemote()}
        />
      )}
    </>
  );
}
