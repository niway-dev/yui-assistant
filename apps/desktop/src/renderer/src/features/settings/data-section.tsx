import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { SettingsCard, SettingsFootnote, SettingsRow } from "./settings-primitives";

/**
 * Settings › Privacy and data. Two rows: where things are kept (text only: no
 * bridge call reveals the data folder or reports its size) and "Delete all
 * calls", built from `session.listHistory()` and `session.delete()`. A
 * "Keep calls for" retention period is not drawn: nothing stores or applies one.
 */
export function DataSection() {
  const t = useTranslations();
  const [callIds, setCallIds] = useState<string[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const calls = await window.api.session.listHistory();
    setCallIds(calls.map((call) => call.sessionId));
  }, []);

  useEffect(() => {
    void refresh().catch(() => setCallIds(null));
    return window.api.session.onHistoryChanged(() => void refresh().catch(() => undefined));
  }, [refresh]);

  const count = callIds?.length ?? 0;

  const deleteAll = async () => {
    setConfirming(false);
    setError(null);
    try {
      await window.api.session.delete(callIds ?? []);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(t("settings.dataDeleteFailed", { message }));
    }
  };

  return (
    <>
      <SettingsCard data-testid="settings-data">
        <SettingsRow
          title={t("settings.dataStoredTitle")}
          description={t("settings.dataStoredDescription")}
        />
        <SettingsRow
          data-testid="settings-data-delete"
          title={t("settings.dataDeleteTitle")}
          description={
            callIds === null
              ? t("settings.dataDeleteUnknown")
              : count === 0
                ? t("settings.dataDeleteNone")
                : t("settings.dataDeleteDescription", { count })
          }
          control={
            <Button
              type="button"
              variant="danger"
              disabled={count === 0}
              onClick={() => setConfirming(true)}
            >
              {t("settings.dataDeleteAction")}
            </Button>
          }
        />
      </SettingsCard>
      {error && (
        <div role="alert">
          <SettingsFootnote>{error}</SettingsFootnote>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={t("history.deleteCallsTitle", { count })}
          description={t("history.deleteCallsBody")}
          confirmLabel={t("history.deleteConfirm")}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void deleteAll()}
        />
      )}
    </>
  );
}
