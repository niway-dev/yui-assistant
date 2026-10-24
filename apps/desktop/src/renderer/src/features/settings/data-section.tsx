import { useCallback, useEffect, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { CallAudioRetentionDays } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { useSettings } from "@renderer/app/settings-store";
import {
  SettingsCard,
  SettingsFootnote,
  SettingsRow,
  SegmentedControl,
} from "./settings-primitives";

type RetentionChoice = "30" | "90" | "forever";

const RETENTION_OPTIONS = [
  { value: "30", key: "settings.dataRetention30" },
  { value: "90", key: "settings.dataRetention90" },
  { value: "forever", key: "settings.dataRetentionForever" },
] as const satisfies ReadonlyArray<{ value: RetentionChoice; key: MessageKey }>;

/** `String(callAudioRetentionDays)` -> choice; `null` is "forever". */
const RETENTION_VALUE: Record<string, RetentionChoice> = {
  "30": "30",
  "90": "90",
  null: "forever",
};
const RETENTION_DAYS: Record<RetentionChoice, CallAudioRetentionDays> = {
  "30": 30,
  "90": 90,
  forever: null,
};

/**
 * Settings › Privacy and data. Two rows: where things are kept (text only: no
 * bridge call reveals the data folder or reports its size) and "Delete all
 * calls", built from `session.listHistory()` and `session.delete()`; plus
 * "Keep call audio for" (`callAudioRetentionDays`), which only governs saved
 * audio: transcripts are kept until deleted.
 */
export function DataSection() {
  const t = useTranslations();
  const { settings, setCallAudioRetentionDays } = useSettings();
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
          data-testid="settings-data-retention"
          title={t("settings.dataRetentionTitle")}
          description={t("settings.dataRetentionNote")}
          control={
            <SegmentedControl
              label={t("settings.dataRetentionTitle")}
              value={RETENTION_VALUE[String(settings.callAudioRetentionDays)] ?? "30"}
              options={RETENTION_OPTIONS.map(({ value, key }) => ({ value, label: t(key) }))}
              onValueChange={(next) => {
                const days = RETENTION_DAYS[next];
                if (days !== undefined) void setCallAudioRetentionDays(days);
              }}
            />
          }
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
