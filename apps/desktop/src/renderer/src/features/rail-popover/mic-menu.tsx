import { useTranslations } from "@invisible-assistant/i18n";
import { Settings2, Volume2 } from "lucide-react";
import { LevelBars } from "@renderer/features/capture/level-bars";
import { inferMicMeta, type MicMeta } from "@shared/rail-popover";
import type { RailPopoverMicContent } from "@shared/types";
import { Listbox } from "@renderer/ui/listbox";
import styles from "./rail-popover.module.css";

const META_KEY = {
  builtIn: "railPopover.micMetaBuiltIn",
  bluetooth: "railPopover.micMetaBluetooth",
  continuity: "railPopover.micMetaContinuity",
  usb: "railPopover.micMetaUsb",
} as const satisfies Record<MicMeta, string>;

/**
 * The microphone menu: the inputs the OS lists as radio rows, the selected one
 * tinted with its live level; a device capture is pinned to but the OS no longer
 * lists, greyed and not selectable; the fixed CALL line (system audio is not a
 * choice); and, on macOS, a way into Sound settings.
 */
export function MicMenu({ content }: { content: RailPopoverMicContent }) {
  const t = useTranslations();

  return (
    <>
      <div className={styles.header}>
        <span className={styles.headerTitle}>{t("railPopover.micHeader")}</span>
        <span className={styles.headerSubtitle}>{t("railPopover.micSubtitle")}</span>
      </div>
      <Listbox label={t("railPopover.micHeader")}>
        {content.devices.map((device, index) => {
          const selected = device.id === content.selectedId;
          const kind = inferMicMeta(device.label);
          return (
            <div
              key={device.id}
              role="option"
              aria-selected={selected}
              tabIndex={-1}
              className={styles.option}
              data-kind="mic"
              data-selected={selected || undefined}
              onClick={() => void window.api.railPopover.select({ menu: "mic", id: device.id })}
            >
              <span className={styles.radio} aria-hidden="true" />
              <span className={styles.optionText}>
                <span className={styles.optionName}>
                  {device.label || t("widget.sourceUnnamedMic", { number: index + 1 })}
                </span>
                {kind && <span className={styles.optionMeta}>{t(META_KEY[kind])}</span>}
              </span>
              {selected && content.live && (
                <LevelBars count={5} level={content.level} live label={t("railPopover.micLevel")} />
              )}
            </div>
          );
        })}
        {content.unavailable && (
          <div
            role="option"
            aria-selected={false}
            aria-disabled="true"
            className={styles.option}
            data-kind="mic"
            data-unavailable
          >
            <span className={styles.radio} aria-hidden="true" />
            <span className={styles.optionText}>
              <span className={styles.optionName}>{t("railPopover.micSaved")}</span>
            </span>
            <span className={styles.pill}>{t("railPopover.micUnavailable")}</span>
          </div>
        )}
      </Listbox>
      <div className={styles.divider} />
      <div className={styles.infoRow}>
        <span className={styles.infoTile}>
          <Volume2 size={14} aria-hidden="true" />
        </span>
        <span className={styles.optionText}>
          <span className={styles.infoTitle}>{t("railPopover.callTitle")}</span>
          <span className={styles.optionMeta}>{t("railPopover.callBody")}</span>
        </span>
      </div>
      {content.soundSettings && (
        <>
          <div className={styles.divider} />
          <button
            type="button"
            className={styles.action}
            onClick={() => void window.api.railPopover.openSoundSettings()}
          >
            <Settings2 size={14} aria-hidden="true" />
            {t("railPopover.soundSettings")}
          </button>
        </>
      )}
    </>
  );
}
